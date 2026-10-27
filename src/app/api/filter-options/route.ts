import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readSheetIds } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface FilterOption {
  name: string;
  count: number;
}

export interface FilterOptions {
  cities: FilterOption[];
  statuses: FilterOption[];
}

/** Columns offered as filters. Each has a (sheetId, field) index. */
type FilterField = "city" | "status";

/**
 * Every value of a column in the selected sheets, with its row count.
 *
 * Postgres does the grouping, so only the distinct values come back, a few
 * hundred at most, rather than one per row. Those are then merged ignoring
 * case, so "Delhi", "DELHI" and "delhi" are one entry, shown with whichever
 * spelling the most rows use.
 */
async function optionsFor(
  field: FilterField,
  sheetIds: string[],
): Promise<FilterOption[]> {
  const groups = await prisma.row.groupBy({
    by: [field],
    where: {
      ...(sheetIds.length > 0 ? { sheetId: { in: sheetIds } } : {}),
      [field]: { not: null },
    },
    _count: { _all: true },
  });

  const merged = new Map<string, FilterOption & { top: number }>();
  for (const group of groups) {
    const value = group[field];
    if (!value) continue;
    const count = group._count._all;
    const key = value.toLowerCase();
    const entry = merged.get(key);
    if (!entry) {
      merged.set(key, { name: value, count, top: count });
      continue;
    }
    entry.count += count;
    if (count > entry.top) {
      entry.name = value;
      entry.top = count;
    }
  }

  return [...merged.values()]
    .map(({ name, count }) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The city and status pickers, both scoped to the selected sheets. */
export async function GET(request: Request) {
  const sheetIds = readSheetIds(new URL(request.url).searchParams);

  const [cities, statuses] = await Promise.all([
    optionsFor("city", sheetIds),
    optionsFor("status", sheetIds),
  ]);

  return NextResponse.json({ cities, statuses } satisfies FilterOptions);
}
