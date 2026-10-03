import { prisma } from "@/lib/prisma";
import { syncSheet } from "@/lib/sync";
import {
  listTabs,
  SheetFetchError,
  sheetViewUrl,
  TabSkipError,
  type AddedTab,
  type AddSheetResponse,
  type SkippedTab,
  type Tab,
} from "@/lib/sheets";

/**
 * Adding every tab of a spreadsheet. Shared by POST /api/sheets, when a link is
 * pasted, and scripts/backfill-tabs.ts, which runs it over every spreadsheet
 * already registered.
 */

/**
 * Tabs pulled at once. Google export is the slow part and parallelises well,
 * the same reasoning and limit as Sync all.
 */
const TAB_CONCURRENCY = 3;

export interface TabPlan {
  fileId: string;
  /** Spreadsheet title, when the tab list carries one. */
  title: string | null;
  /** Every tab found, or just the fallback tab when the list was unreadable. */
  tabs: Tab[];
  /** True when the tab list could be read. */
  listed: boolean;
  /** Tabs of this spreadsheet already registered. */
  registered: number;
  /** Tabs not registered yet. */
  newTabs: Tab[];
}

/**
 * Work out which tabs of a spreadsheet are not registered yet. Reads Google
 * and the database, writes nothing.
 *
 * `fallbackGid` is the tab to use when the tab list cannot be read: the one in
 * a pasted link. Without it, an unreadable list means no new tabs.
 */
export async function planTabs(
  fileId: string,
  fallbackGid?: string,
): Promise<TabPlan> {
  const listed = await listTabs(fileId);

  const tabs: Tab[] =
    listed.tabs.length > 0
      ? listed.tabs
      : fallbackGid !== undefined
        ? [{ gid: fallbackGid, name: "" }]
        : [];

  const registered = await prisma.sheet.findMany({
    where: { fileId },
    select: { gid: true },
  });
  const registeredGids = new Set(registered.map((s) => s.gid));

  return {
    fileId,
    title: listed.title,
    tabs,
    listed: listed.tabs.length > 0,
    registered: registered.length,
    newTabs: tabs.filter((tab) => !registeredGids.has(tab.gid)),
  };
}

/** Register and pull every new tab in a plan, three at a time. */
export async function addTabs(plan: TabPlan): Promise<AddSheetResponse> {
  const outcomes = await mapWithConcurrency(plan.newTabs, TAB_CONCURRENCY, (tab) =>
    addTab(plan.fileId, tab, plan.title),
  );

  const response: AddSheetResponse = {
    spreadsheet: plan.title ?? "that sheet",
    added: [],
    skipped: [],
    failed: [],
    alreadyAdded: plan.tabs.length - plan.newTabs.length,
  };
  for (const outcome of outcomes) {
    if (outcome.kind === "added") response.added.push(outcome.tab);
    else if (outcome.kind === "already") response.alreadyAdded += 1;
    else response[outcome.kind].push(outcome.tab);
  }
  return response;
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
    // Someone else added the same tab a moment ago and won the unique index.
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
