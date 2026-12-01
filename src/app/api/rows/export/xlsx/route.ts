import { PassThrough, Readable } from "node:stream";
import { ZipArchive } from "archiver";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildWhere, readFilters, readSheetIds } from "@/lib/search";
import { planFiles, writeWorkbook } from "@/lib/export-xlsx";
import { loadColumns } from "@/lib/column-schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Rajkot - Shiv Air Conditioner.xlsx", with an ASCII fallback for old clients. */
function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  // encodeURIComponent leaves ' ( ) * alone, and a bare ' ends the value.
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * The tab per sheet export. One spreadsheet downloads as its .xlsx, two or
 * more as a .zip with one .xlsx each.
 *
 * Everything streams: rows go into a workbook as they are read, and the
 * workbook goes to the browser as it is written, so memory stays flat and the
 * download starts straight away. 50k rows takes a few seconds, far inside the
 * time limit.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const where = buildWhere(q, readSheetIds(searchParams), readFilters(searchParams));

  // Tabs left with no rows after filtering are skipped, so picking one city
  // does not hand back dozens of empty tabs.
  const counts = await prisma.row.groupBy({
    by: ["sheetId"],
    where,
    _count: { _all: true },
  });
  const sheetIds = counts.filter((c) => c._count._all > 0).map((c) => c.sheetId);
  if (sheetIds.length === 0) {
    return NextResponse.json({ error: "Nothing to export." }, { status: 404 });
  }

  const [files, columns] = await Promise.all([planFiles(sheetIds), loadColumns()]);
  const stamp = new Date().toISOString().slice(0, 10);
  const single = files.length === 1;

  const out = new PassThrough();
  let archive: ZipArchive | null = null;

  void (async () => {
    if (single) {
      await writeWorkbook(out, files[0], where, request.signal, columns);
      return;
    }

    // The workbooks are already compressed, so the zip only stores them.
    archive = new ZipArchive({ store: true });
    archive.on("error", (error) => out.destroy(error));
    archive.pipe(out);

    for (const file of files) {
      const entry = new PassThrough();
      archive.append(entry, { name: file.fileName });
      await writeWorkbook(entry, file, where, request.signal, columns);
    }
    await archive.finalize();
  })().catch((error: unknown) => {
    // Headers are already sent, so the only signal left is a broken download.
    // Stop the zip too, or it waits forever on the half written entry.
    archive?.abort();
    out.destroy(error instanceof Error ? error : new Error("Export failed."));
  });

  return new Response(Readable.toWeb(out) as ReadableStream, {
    headers: {
      "content-type": single
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/zip",
      "content-disposition": attachment(
        single ? files[0].fileName : `installations-${stamp}.zip`,
      ),
      "cache-control": "no-store",
    },
  });
}
