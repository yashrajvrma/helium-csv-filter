import { SEARCHABLE_FIELDS } from "@/lib/columns";
import { mobileDigits } from "@/lib/csv";
import type { Prisma } from "@/generated/prisma/client";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/**
 * One case insensitive "contains" clause per searchable column.
 *
 * Mobiles are stored as bare digits, so a number typed with its formatting
 * ("+91 98765 43210", "098765 43210") would never match on the raw text. When
 * the term reduces to a run of digits, that reduced form gets its own clause.
 */
export function buildSearchOr(q: string): Prisma.RowWhereInput[] {
  const clauses = SEARCHABLE_FIELDS.map((field) => ({
    [field]: { contains: q, mode: "insensitive" },
  })) as Prisma.RowWhereInput[];

  const digits = mobileDigits(q);
  if (digits.length >= 6 && digits !== q) {
    clauses.push({ mobile: { contains: digits } });
  }

  return clauses;
}

/**
 * Sheet ids arrive as a repeated or comma separated param. No ids means search
 * every registered sheet.
 */
export function readSheetIds(params: URLSearchParams): string[] {
  return params
    .getAll("sheetId")
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

export function buildWhere(q: string, sheetIds: string[]): Prisma.RowWhereInput {
  const where: Prisma.RowWhereInput = {};
  if (sheetIds.length > 0) where.sheetId = { in: sheetIds };
  if (q) where.OR = buildSearchOr(q);
  return where;
}
