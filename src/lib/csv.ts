import Papa from "papaparse";
import {
  COLUMN_BY_KEY,
  COLUMNS,
  type FieldKey,
  normalizeHeader,
  resolveHeader,
} from "./columns";

/** Canonical date format for every date column in the sheet. */
export const DATE_FORMAT = "DD-MM-YYYY";

/** Values that spreadsheets leave behind but that mean "empty". */
const BLANK_VALUES = new Set([
  "",
  "-",
  "--",
  "na",
  "n/a",
  "nil",
  "null",
  "#value!",
  "#n/a",
  "#ref!",
  "#name?",
  "#div/0!",
]);

export interface ParsedRow {
  kitNo: string;
  orderNo: string | null;
  customerName: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  zone: string | null;
  acUnits: number | null;
  deliveryDate: Date | null;
  batch: string | null;
  source: string | null;
  status: string | null;
  callAssignDate: Date | null;
  installDate: Date | null;
  technicianName: string | null;
  servicePartner: string | null;
  indoorSerialNo: string | null;
  outdoorSerialNo: string | null;
  photosUrl: string | null;
  remarks: string | null;
  billingStatus: string | null;
  sourceSheet: string | null;
}

export interface ParseResult {
  rows: ParsedRow[];
  /** Headers we recognised, as canonical field keys. */
  matchedHeaders: FieldKey[];
  /** Headers in the file we did not recognise, ignored on import. */
  unknownHeaders: string[];
  /** Rows skipped because they had no kit number. */
  skippedNoKit: number;
  /** Rows dropped because the same kit appeared earlier in this same file. */
  duplicateInFile: number;
  totalDataRows: number;
}

function clean(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (BLANK_VALUES.has(text.toLowerCase())) return null;
  return text;
}

/**
 * Parse a date cell. The canonical sheet format is DD-MM-YYYY; DD/MM/YYYY and
 * YYYY-MM-DD are also accepted so older exports still import. Anything else
 * (free text such as "3rd Party") becomes null rather than failing the row.
 */
export function parseSheetDate(value: unknown): Date | null {
  const text = clean(value);
  if (!text) return null;

  let year: number, month: number, day: number;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(text);

  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
    if (year < 100) year += 2000;
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function parseInt10(value: unknown): number | null {
  const text = clean(value);
  if (!text) return null;
  const match = /-?\d+/.exec(text.replace(/,/g, ""));
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Digits only, with an Indian country code or leading zero stripped, so
 * "+91 98765 43210", "098765 43210" and "9876543210" all reduce to the same
 * value. Used both when importing a sheet and when searching, so a number
 * pasted with its formatting still finds the row it was stored under.
 */
export function mobileDigits(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) digits = digits.slice(2);
  return digits.replace(/^0+/, "");
}

function parseMobile(value: unknown): string | null {
  const text = clean(value);
  if (!text) return null;
  return mobileDigits(text) || text;
}

function looksLikeMobile(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 13;
}

/**
 * Map each column index to a field. Headers are matched by name; a column with
 * a blank header whose values look like phone numbers is treated as Mobile,
 * which is how the Mumbai sheet stores it.
 */
function buildHeaderMap(
  headers: string[],
  sampleRows: string[][],
): { map: Map<number, FieldKey>; unknown: string[] } {
  const map = new Map<number, FieldKey>();
  const unknown: string[] = [];
  const taken = new Set<FieldKey>();

  headers.forEach((header, index) => {
    const key = resolveHeader(header);
    if (key && !taken.has(key)) {
      map.set(index, key);
      taken.add(key);
    } else if (normalizeHeader(header) !== "") {
      unknown.push(header.trim());
    }
  });

  if (!taken.has("mobile")) {
    for (let index = 0; index < headers.length; index++) {
      if (map.has(index) || normalizeHeader(headers[index]) !== "") continue;
      const samples = sampleRows
        .map((row) => (row[index] ?? "").trim())
        .filter(Boolean);
      if (
        samples.length > 0 &&
        samples.every(looksLikeMobile)
      ) {
        map.set(index, "mobile");
        taken.add("mobile");
        break;
      }
    }
  }

  return { map, unknown };
}

export function parseInstallationCsv(
  text: string,
  sourceSheet: string | null,
): ParseResult {
  const parsed = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
  });

  const table = parsed.data.filter(Array.isArray);
  if (table.length === 0) {
    return {
      rows: [],
      matchedHeaders: [],
      unknownHeaders: [],
      skippedNoKit: 0,
      duplicateInFile: 0,
      totalDataRows: 0,
    };
  }

  const headers = table[0].map((h) => String(h ?? ""));
  const dataRows = table.slice(1);
  const { map, unknown } = buildHeaderMap(headers, dataRows.slice(0, 25));

  const rows: ParsedRow[] = [];
  const seen = new Set<string>();
  let skippedNoKit = 0;
  let duplicateInFile = 0;

  for (const raw of dataRows) {
    const values = {} as Record<FieldKey, string | null>;
    for (const col of COLUMNS) values[col.key] = null;
    for (const [index, key] of map) values[key] = clean(raw[index]);

    const kitNo = values.kitNo;
    if (!kitNo) {
      skippedNoKit++;
      continue;
    }
    if (seen.has(kitNo)) {
      duplicateInFile++;
      continue;
    }
    seen.add(kitNo);

    rows.push({
      kitNo,
      orderNo: values.orderNo,
      customerName: values.customerName,
      mobile: parseMobile(values.mobile),
      email: values.email,
      address: values.address,
      city: values.city,
      state: values.state,
      pincode: values.pincode,
      zone: values.zone,
      acUnits: parseInt10(values.acUnits),
      deliveryDate: parseSheetDate(values.deliveryDate),
      batch: values.batch,
      source: values.source,
      status: values.status,
      callAssignDate: parseSheetDate(values.callAssignDate),
      installDate: parseSheetDate(values.installDate),
      technicianName: values.technicianName,
      servicePartner: values.servicePartner,
      indoorSerialNo: values.indoorSerialNo,
      outdoorSerialNo: values.outdoorSerialNo,
      photosUrl: values.photosUrl,
      remarks: values.remarks,
      billingStatus: values.billingStatus,
      sourceSheet,
    });
  }

  return {
    rows,
    matchedHeaders: [...new Set(map.values())],
    unknownHeaders: unknown,
    skippedNoKit,
    duplicateInFile,
    totalDataRows: dataRows.length,
  };
}

export { COLUMN_BY_KEY };
