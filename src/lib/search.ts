import { SEARCHABLE_FIELDS } from "@/lib/columns";
import { mobileDigits } from "@/lib/csv";
import type { Prisma } from "@/generated/prisma/client";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** 
 * One case insensitive "contains" clause per searchable built-in column, plus
 * one over the values of every added column.
 *ß
 * Mobiles are stored as bare digits, so a number typed with its formatting
 * ("+91 98765 43210", "098765 43210") would never match on the raw text. When
 * the term reduces to a run of digits, that reduced form gets its own clause.
 */
export function buildSearchOr(q: string): Prisma.RowWhereInput[] {
  const clauses = SEARCHABLE_FIELDS.map((field) => ({
    [field]: { contains: q, mode: "insensitive" },
  })) as Prisma.RowWhereInput[];

  // Columns added from the Columns page, all in one joined text field.
  clauses.push({ extraSearch: { contains: q, mode: "insensitive" } });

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

/** Days as YYYY-MM-DD, both ends inclusive. null leaves that end open. */
export interface DayRange {
  from: string | null;
  to: string | null;
}

/** The city, status and date pickers. null means every value. */
export interface Filters {
  city: string | null;
  status: string | null;
  delivery: DayRange;
  install: DayRange;
}

export const NO_FILTERS: Filters = {
  city: null,
  status: null,
  delivery: { from: null, to: null },
  install: { from: null, to: null },
};

/** A YYYY-MM-DD param, or null when missing or not a real day. */
function readDay(params: URLSearchParams, key: string): string | null {
  const value = (params.get(key) ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(new Date(value + "T00:00:00Z").getTime()) ? null : value;
}

export function readFilters(params: URLSearchParams): Filters {
  return {
    city: (params.get("city") ?? "").trim() || null,
    status: (params.get("status") ?? "").trim() || null,
    delivery: {
      from: readDay(params, "deliveryFrom"),
      to: readDay(params, "deliveryTo"),
    },
    install: {
      from: readDay(params, "installFrom"),
      to: readDay(params, "installTo"),
    },
  };
}

/**
 * Dates are stored as plain days, which Prisma hands over as UTC midnight, so
 * a day compares as UTC midnight too and both ends stay inclusive.
 */
function dayFilter(range: DayRange): Prisma.DateTimeNullableFilter | null {
  if (!range.from && !range.to) return null;
  return {
    ...(range.from ? { gte: new Date(range.from + "T00:00:00Z") } : {}),
    ...(range.to ? { lte: new Date(range.to + "T00:00:00Z") } : {}),
  };
}

/**
 * Picked values match ignoring case, because the pickers merge "Delhi" and
 * "DELHI" into one entry. Values are trimmed on import, so spacing needs no
 * help.
 */
export function buildWhere(
  q: string,
  sheetIds: string[],
  filters: Filters = NO_FILTERS,
): Prisma.RowWhereInput {
  const where: Prisma.RowWhereInput = {};
  if (sheetIds.length > 0) where.sheetId = { in: sheetIds };
  if (filters.city) where.city = { equals: filters.city, mode: "insensitive" };
  if (filters.status) {
    where.status = { equals: filters.status, mode: "insensitive" };
  }
  const delivery = dayFilter(filters.delivery);
  if (delivery) where.deliveryDate = delivery;
  const install = dayFilter(filters.install);
  if (install) where.installDate = install;
  if (q) where.OR = buildSearchOr(q);
  return where;
}
