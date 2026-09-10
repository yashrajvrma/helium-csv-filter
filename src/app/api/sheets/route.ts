import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncSheet } from "@/lib/sync";
import {
  fetchSheetCsv,
  parseSheetUrl,
  SheetFetchError,
  sheetViewUrl,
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

/** Register a pasted link, then pull it for the first time. */
export async function POST(request: Request) {
  let body: { url?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  try {
    const ref = parseSheetUrl(body.url ?? "");

    const existing = await prisma.sheet.findUnique({
      where: { fileId_gid: { fileId: ref.fileId, gid: ref.gid } },
    });
    if (existing) {
      return NextResponse.json(
        { error: `That tab is already added as "${existing.name}".` },
        { status: 409 },
      );
    }

    // Fetch once up front so a bad link fails before anything is stored, and
    // so the name can come from Google's own download filename, which is
    // "{Spreadsheet} - {Tab}". The sync that follows refreshes it again.
    const { title } = await fetchSheetCsv(ref);

    const sheet = await prisma.sheet.create({
      data: {
        name: title || "Untitled sheet",
        url: sheetViewUrl(ref),
        fileId: ref.fileId,
        gid: ref.gid,
      },
    });

    try {
      const result = await syncSheet(sheet.id);
      return NextResponse.json({
        sheet: { id: sheet.id, name: result.name },
        result,
      });
    } catch (error) {
      // A sheet that never synced once has nothing worth keeping, and leaving
      // it behind would put a permanently broken entry in the picker. A later
      // refresh failing is different: that sheet keeps its rows and its place.
      await prisma.sheet.delete({ where: { id: sheet.id } });
      throw error;
    }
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
