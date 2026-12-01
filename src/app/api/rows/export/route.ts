import { prisma } from "@/lib/prisma";
import { cellValue } from "@/lib/columns";
import { loadColumns } from "@/lib/column-schema";
import { buildWhere, readFilters, readSheetIds } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Rows per database round trip while streaming. */
const BATCH = 2000;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";

  if (value instanceof Date) {
    const dd = String(value.getUTCDate()).padStart(2, "0");
    const mm = String(value.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}-${mm}-${value.getUTCFullYear()}`;
  }

  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/**
 * Streams the current search as CSV, in batches, so exporting 10k rows never
 * holds the whole result set in memory.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const sheetIds = readSheetIds(searchParams);
  const where = buildWhere(q, sheetIds, readFilters(searchParams));

  const encoder = new TextEncoder();
  // Same columns as the results table, added ones after the built-ins, Sheet
  // last, as on screen.
  const columns = await loadColumns();
  const header =
    [...columns.map((c) => c.label), "Sheet"].map(csvCell).join(",") + "\r\n";

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode("﻿" + header));

      let cursor: number | undefined;
      try {
        for (;;) {
          const batch = await prisma.row.findMany({
            where,
            orderBy: { id: "asc" },
            take: BATCH,
            ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
            include: { sheet: { select: { name: true } } },
          });
          if (batch.length === 0) break;

          const chunk = batch
            .map((row) =>
              [
                ...columns.map((c) => csvCell(cellValue(row, c))),
                csvCell(row.sheet.name),
              ].join(","),
            )
            .join("\r\n");

          controller.enqueue(encoder.encode(chunk + "\r\n"));
          cursor = batch[batch.length - 1].id;
          if (batch.length < BATCH) break;
        }
      } catch {
        controller.enqueue(encoder.encode("\r\n# export failed partway\r\n"));
      }

      controller.close();
    },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(stream, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="installations-${stamp}.csv"`,
      "cache-control": "no-store",
    },
  });
}
