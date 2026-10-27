import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildWhere,
  readFilters,
  readSheetIds,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const q = (searchParams.get("q") ?? "").trim();
  const sheetIds = readSheetIds(searchParams);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE),
  );

  const where = buildWhere(q, sheetIds, readFilters(searchParams));

  const [total, rows] = await Promise.all([
    prisma.row.count({ where }),
    prisma.row.findMany({
      where,
      orderBy: [{ sheetId: "asc" }, { rowIndex: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { sheet: { select: { name: true, url: true } } },
    }),
  ]);

  return NextResponse.json({
    // The url is for the table's link to the source tab. Exports leave it out.
    rows: rows.map(({ sheet, ...row }) => ({
      ...row,
      sheetName: sheet.name,
      sheetUrl: sheet.url,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  });
}
