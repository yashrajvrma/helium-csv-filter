/**
 * Canonical column definitions for the installation sheets.
 *
 * `label` is the exact header we want the CSV to use going forward.
 * `aliases` are the older header spellings found in the master / Jaipur /
 * Mumbai sheets, kept so existing exports still import cleanly.
 *
 * Header matching is case and punctuation insensitive: "Kit No.", "kit no",
 * and "KIT_NO" all resolve to the same field.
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

export type ColumnType = "string" | "int" | "date";

export interface ColumnDef {
  key: FieldKey;
  label: string;
  aliases: string[];
  type: ColumnType;
}

export const COLUMNS: ColumnDef[] = [
  { key: "kitNo", label: "Kit No.", type: "string", aliases: ["KIT", "Kit ID", "kit id", "Kit Number", "Kit"] },
  { key: "orderNo", label: "Order No.", type: "string", aliases: ["order no.", "Reference No.", "Ref No", "Order ID", "Order / Reference No.", "CaseID"] },
  { key: "customerName", label: "Customer Name", type: "string", aliases: ["Consignee Name", "Customer", "Name", "FirstName"] },
  { key: "mobile", label: "Mobile", type: "string", aliases: ["Mobile No", "Mobile Number", "Phone", "Phone No", "Contact", "Contact No", "MobilePhone"] },
  { key: "email", label: "Email", type: "string", aliases: ["Email Id", "Email ID", "Mail", "Email Address"] },
  { key: "address", label: "Address", type: "string", aliases: ["Delivery Address", "Customer Address"] },
  { key: "city", label: "City", type: "string", aliases: ["Destination City"] },
  { key: "state", label: "State", type: "string", aliases: ["Destination State"] },
  { key: "pincode", label: "Pincode", type: "string", aliases: ["PIN", "Pin Code", "Postal Code", "Zip"] },
  { key: "zone", label: "Zone", type: "string", aliases: ["Region"] },
  { key: "acUnits", label: "AC Units", type: "int", aliases: ["Ac Units", "No of Units", "Units", "Qty", "Quantity"] },
  { key: "deliveryDate", label: "Delivery Date", type: "date", aliases: ["Actual Date of Delivery", "Date of Delivery", "Delivered Date"] },
  { key: "batch", label: "Batch", type: "string", aliases: [] },
  { key: "source", label: "Source", type: "string", aliases: ["Channel"] },
  { key: "status", label: "Status", type: "string", aliases: ["Installation Status"] },
  { key: "callAssignDate", label: "Call Assign Date", type: "date", aliases: ["Call Assigned Date", "Partner Acknowledgement", "Partner Acknowledgment", "Partner Acknowledged On"] },
  { key: "installDate", label: "Installation Date", type: "date", aliases: ["Actual Visit Date", "close date", "Close Date", "Closed Date", "Install Date"] },
  { key: "technicianName", label: "Technician Name", type: "string", aliases: ["Technician", "Engineer Name"] },
  { key: "servicePartner", label: "Service Partner", type: "string", aliases: ["Partner"] },
  { key: "indoorSerialNo", label: "Indoor Unit Serial No.", type: "string", aliases: ["Indoor Unit Serial Number", "IDU Serial Number", "IDU Serial No"] },
  { key: "outdoorSerialNo", label: "Outdoor Unit Serial No.", type: "string", aliases: ["Outdoor Unit Serial Number", "ODU Serial Number", "ODU Serial No"] },
  { key: "photosUrl", label: "Installation Photos", type: "string", aliases: ["Installation Serial Number & Photos", "Photos", "Photo Link"] },
  { key: "remarks", label: "Remarks", type: "string", aliases: ["Remark", "Comments", "Note", "Notes"] },
  { key: "billingStatus", label: "Billing Status", type: "string", aliases: [] },
];

/** Columns shown in the results table, in the same order as the sheet. */
export const TABLE_COLUMNS: FieldKey[] = COLUMNS.map((c) => c.key);

/** Text columns the search box matches against. */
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

export const LABELS = Object.fromEntries(
  COLUMNS.map((c) => [c.key, c.label]),
) as Record<FieldKey, string>;

/** Strip case, spaces and punctuation so header spellings collapse together. */
export function normalizeHeader(header: string): string {
  return header
    .replace(/﻿/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const HEADER_LOOKUP = new Map<string, FieldKey>();
for (const col of COLUMNS) {
  for (const name of [col.label, col.key, ...col.aliases]) {
    HEADER_LOOKUP.set(normalizeHeader(name), col.key);
  }
}

export function resolveHeader(header: string): FieldKey | null {
  return HEADER_LOOKUP.get(normalizeHeader(header)) ?? null;
}

export const COLUMN_BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]));
