/**
 * Column definitions for the installation sheets.
 *
 * Which header maps to which column lives in the database (`columns` and
 * `column_headers`), edited from the Columns page, so a new header spelling
 * from a client needs no deploy. See src/lib/column-schema.ts for loading it.
 *
 * What stays in code is the 24 built-in columns: each one is a typed field on
 * Row, with its own parsing (dates, digits only mobiles), filters and search.
 * Columns added from the Columns page store their values in Row.extra.
 *
 * Safe to import from client components: nothing here touches the database.
 */

export type FieldKey =
  | "kitNo"
  | "orderNo"
  | "customerName"
  | "mobile"
  | "email"
  | "address"
  | "city"
  | "state"
  | "pincode"
  | "zone"
  | "acUnits"
  | "deliveryDate"
  | "batch"
  | "source"
  | "status"
  | "callAssignDate"
  | "installDate"
  | "technicianName"
  | "servicePartner"
  | "indoorSerialNo"
  | "outdoorSerialNo"
  | "photosUrl"
  | "remarks"
  | "billingStatus";

export type ColumnType = "TEXT" | "NUMBER" | "DATE";

export const COLUMN_TYPES: ColumnType[] = ["TEXT", "NUMBER", "DATE"];

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
};

/** A column as the table, exports and parser see it. */
export interface ColumnInfo {
  id: string;
  key: string;
  label: string;
  type: ColumnType;
  builtIn: boolean;
  position: number;
}

/**
 * The 24 built-in columns with their default labels, in sheet order. The
 * migration seeds the `columns` table from this list. Code uses it for each
 * built-in's type, and as the column list to fall back on while the real one
 * loads.
 */
export const BUILT_IN_COLUMNS: { key: FieldKey; label: string; type: ColumnType }[] = [
  { key: "kitNo", label: "Kit No.", type: "TEXT" },
  { key: "orderNo", label: "Order No.", type: "TEXT" },
  { key: "customerName", label: "Customer Name", type: "TEXT" },
  { key: "mobile", label: "Mobile", type: "TEXT" },
  { key: "email", label: "Email", type: "TEXT" },
  { key: "address", label: "Address", type: "TEXT" },
  { key: "city", label: "City", type: "TEXT" },
  { key: "state", label: "State", type: "TEXT" },
  { key: "pincode", label: "Pincode", type: "TEXT" },
  { key: "zone", label: "Zone", type: "TEXT" },
  { key: "acUnits", label: "AC Units", type: "NUMBER" },
  { key: "deliveryDate", label: "Delivery Date", type: "DATE" },
  { key: "batch", label: "Batch", type: "TEXT" },
  { key: "source", label: "Source", type: "TEXT" },
  { key: "status", label: "Status", type: "TEXT" },
  { key: "callAssignDate", label: "Call Assign Date", type: "DATE" },
  { key: "installDate", label: "Installation Date", type: "DATE" },
  { key: "technicianName", label: "Technician Name", type: "TEXT" },
  { key: "servicePartner", label: "Service Partner", type: "TEXT" },
  { key: "indoorSerialNo", label: "Indoor Unit Serial No.", type: "TEXT" },
  { key: "outdoorSerialNo", label: "Outdoor Unit Serial No.", type: "TEXT" },
  { key: "photosUrl", label: "Installation Photos", type: "TEXT" },
  { key: "remarks", label: "Remarks", type: "TEXT" },
  { key: "billingStatus", label: "Billing Status", type: "TEXT" },
];

export const BUILT_IN_KEYS = new Set<string>(BUILT_IN_COLUMNS.map((c) => c.key));

/** The built-ins as ColumnInfo, for use before the real list has loaded. */
export const DEFAULT_COLUMNS: ColumnInfo[] = BUILT_IN_COLUMNS.map((c, i) => ({
  id: "col_" + c.key,
  key: c.key,
  label: c.label,
  type: c.type,
  builtIn: true,
  position: i + 1,
}));

/**
 * Built-in text columns the search box matches against. Text and number
 * values of added columns are searched too, through Row.extraSearch.
 */
export const SEARCHABLE_FIELDS: FieldKey[] = [
  "kitNo",
  "orderNo",
  "customerName",
  "mobile",
  "email",
  "address",
  "city",
  "state",
  "pincode",
  "status",
  "technicianName",
  "servicePartner",
  "indoorSerialNo",
  "outdoorSerialNo",
  "remarks",
];

/** Strip case, spaces and punctuation so header spellings collapse together. */
export function normalizeHeader(header: string): string {
  return header
    .replace(/﻿/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * The value of one column in a stored row, for exports. Built-ins read their
 * typed field. Added columns read Row.extra, where a date is a YYYY-MM-DD
 * string, turned back into a UTC midnight Date like the built-in dates.
 */
export function cellValue(
  row: Record<string, unknown> & { extra?: unknown },
  column: ColumnInfo,
): string | number | Date | null {
  if (column.builtIn) {
    return (row[column.key] as string | number | Date | null | undefined) ?? null;
  }
  const extra = (row.extra ?? {}) as Record<string, unknown>;
  const value = extra[column.key];
  if (value === null || value === undefined) return null;
  if (column.type === "DATE" && typeof value === "string") {
    const date = new Date(value + "T00:00:00Z");
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value as string | number;
}
