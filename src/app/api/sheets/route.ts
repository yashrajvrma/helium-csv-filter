import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncSheet } from "@/lib/sync";
import {
  listTabs,
  parseSheetUrl,
  SheetFetchError,
  sheetViewUrl,
  TabSkipError,
  type AddedTab,
  type AddSheetResponse,
  type SkippedTab,
  type Tab,
} from "@/lib/sheets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  const sheets = await prisma.sheet.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      url: true,
      rowCount: true,
      syncStatus: true,
      syncError: true,
      lastSyncedAt: true,
      skippedNoKit: true,
      duplicates: true,
    },
  });
  return NextResponse.json({ sheets });
}

/**
 * Tabs pulled at once. Google export is the slow part and parallelises well,
 * the same reasoning and limit as Sync all.
 */
const TAB_CONCURRENCY = 3;

/**
 * Register every tab of a pasted link and pull each one for the first time.
 *
 * Runs inside the request for now. A spreadsheet with several very large tabs
 * could outgrow maxDuration, at which point this moves to Inngest like Sync all.
 */
export async function POST(request: Request) {
  let body: { url?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  try {
    const ref = parseSheetUrl(body.url ?? "");
    const listed = await listTabs(ref.fileId);

    // If the tab list could not be read, fall back to the one tab in the
    // link, which is how adding worked before every tab was pulled.
    const tabs: Tab[] =
      listed.tabs.length > 0 ? listed.tabs : [{ gid: ref.gid, name: "" }];
    const spreadsheet = listed.title ?? "that sheet";

    const registered = await prisma.sheet.findMany({
      where: { fileId: ref.fileId },
      select: { gid: true },
    });
    const registeredGids = new Set(registered.map((s) => s.gid));
    const newTabs = tabs.filter((tab) => !registeredGids.has(tab.gid));

    if (newTabs.length === 0) {
      return NextResponse.json(
        {
          error:
            registered.length === 1
              ? "That tab is already added."
              : `All ${registered.length} tabs from ${spreadsheet} are already added.`,
        },
        { status: 409 },
      );
    }

    const outcomes = await mapWithConcurrency(newTabs, TAB_CONCURRENCY, (tab) =>
      addTab(ref.fileId, tab, listed.title),
    );

    const response: AddSheetResponse = {
      spreadsheet,
      added: [],
      skipped: [],
      failed: [],
      alreadyAdded: tabs.length - newTabs.length,
    };
    for (const outcome of outcomes) {
      if (outcome.kind === "added") response.added.push(outcome.tab);
      else if (outcome.kind === "already") response.alreadyAdded += 1;
      else response[outcome.kind].push(outcome.tab);
    }

    // One tab and it did not make it: answer with that tab's own error, the
    // same as adding a single tab always has.
    const only = response.skipped[0] ?? response.failed[0];
    if (response.added.length === 0 && newTabs.length === 1 && only) {
      return NextResponse.json({ error: only.reason }, { status: 400 });
    }

    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof SheetFetchError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Could not add that sheet." },
      { status: 500 },
    );
  }
}

type TabOutcome =
  | { kind: "added"; tab: AddedTab }
  | { kind: "already" }
  | { kind: "skipped" | "failed"; tab: SkippedTab };

/** Register one tab and pull it. Never throws, so one bad tab cannot sink the rest. */
async function addTab(
  fileId: string,
  tab: Tab,
  spreadsheet: string | null,
): Promise<TabOutcome> {
  const ref = { fileId, gid: tab.gid };

  // Google's own download name format. The first sync replaces it with the
  // name from the CSV download anyway, so this only shows while it pulls.
  const provisional =
    [spreadsheet, tab.name].filter(Boolean).join(" - ") || "Untitled sheet";

  let sheetId: string;
  try {
    const sheet = await prisma.sheet.create({
      data: {
        name: provisional,
        url: sheetViewUrl(ref),
        fileId,
        gid: tab.gid,
      },
    });
    sheetId = sheet.id;
  } catch {
    // Someone else added the same link a moment ago and won the unique index.
    return { kind: "already" };
  }

  try {
    const result = await syncSheet(sheetId);
    return {
      kind: "added",
      tab: { id: sheetId, name: result.name, rowCount: result.rowCount },
    };
  } catch (error) {
    // A tab that never synced once has nothing worth keeping, and leaving it
    // behind would put a permanently broken entry in the picker. A later
    // refresh failing is different: that sheet keeps its rows and its place.
    await prisma.sheet.delete({ where: { id: sheetId } }).catch(() => {});

    const reason =
      error instanceof SheetFetchError ? error.message : "The pull failed.";
    return {
      kind: error instanceof TabSkipError ? "skipped" : "failed",
      tab: { name: tab.name || provisional, reason },
    };
  }
}

/** Promise.all, but with at most `limit` running at once. Keeps input order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
