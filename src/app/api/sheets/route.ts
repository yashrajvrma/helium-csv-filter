import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { addTabs, planTabs } from "@/lib/add-tabs";
import { parseSheetUrl, SheetFetchError } from "@/lib/sheets";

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

    // If the tab list cannot be read, fall back to the one tab in the link,
    // which is how adding worked before every tab was pulled.
    const plan = await planTabs(ref.fileId, ref.gid);

    if (plan.newTabs.length === 0) {
      return NextResponse.json(
        {
          error:
            plan.registered === 1
              ? "That tab is already added."
              : `All ${plan.registered} tabs from ${plan.title ?? "that sheet"} are already added.`,
        },
        { status: 409 },
      );
    }

    const response = await addTabs(plan);

    // One tab and it did not make it: answer with that tab's own error, the
    // same as adding a single tab always has.
    const only = response.skipped[0] ?? response.failed[0];
    if (response.added.length === 0 && plan.newTabs.length === 1 && only) {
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
