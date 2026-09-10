/**
 * Fetching a public Google Sheet as CSV.
 *
 * No API key, no service account, no Google client library. A spreadsheet
 * shared as "Anyone with the link -> Viewer" exposes every tab at a plain
 * export URL, and that is all this needs.
 *
 * The catch: when a sheet is not shared publicly Google does not return an
 * error status you can rely on. It returns an HTML sign-in or not-found page.
 * Handing that to a CSV parser produces junk rows rather than a failure, so
 * every response is checked for CSV before it is parsed.
 */

export interface SheetRef {
  fileId: string;
  gid: string;
}

export class SheetFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SheetFetchError";
  }
}

const FILE_ID = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/;
const GID = /[#&?]gid=(\d+)/;

/**
 * Pull the spreadsheet id and tab id out of a pasted link. Accepts the normal
 * browser URL, the export URL, and a bare file id.
 */
export function parseSheetUrl(input: string): SheetRef {
  const text = input.trim();
  if (!text) throw new SheetFetchError("Paste a Google Sheets link first.");

  // A bare id, in case someone pastes just that.
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) {
    return { fileId: text, gid: "0" };
  }

  const file = FILE_ID.exec(text);
  if (!file) {
    throw new SheetFetchError(
      "That does not look like a Google Sheets link. It should contain /spreadsheets/d/...",
    );
  }

  return { fileId: file[1], gid: GID.exec(text)?.[1] ?? "0" };
}

export function csvExportUrl({ fileId, gid }: SheetRef): string {
  return `https://docs.google.com/spreadsheets/d/${fileId}/export?format=csv&gid=${gid}`;
}

export function sheetViewUrl({ fileId, gid }: SheetRef): string {
  return `https://docs.google.com/spreadsheets/d/${fileId}/edit#gid=${gid}`;
}

const NOT_PUBLIC =
  "Could not read that sheet. Open it in Google Sheets, click Share, and set " +
  'General access to "Anyone with the link" as Viewer.';

export interface FetchedSheet {
  csv: string;
  /** Spreadsheet title, when Google sends it in the download filename. */
  title: string | null;
}

/**
 * Download one tab as CSV. Throws SheetFetchError with a message worth showing
 * to the user rather than letting a bad response through.
 */
export async function fetchSheetCsv(
  ref: SheetRef,
  timeoutMs = 60_000,
): Promise<FetchedSheet> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(csvExportUrl(ref), {
      signal: controller.signal,
      redirect: "follow",
      headers: { "user-agent": "helium-installation-search" },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new SheetFetchError(
        "Google took too long to respond. Try again, or check the sheet is not enormous.",
      );
    }
    throw new SheetFetchError("Could not reach Google Sheets. Check your connection.");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404 || res.status === 403 || res.status === 401) {
    throw new SheetFetchError(NOT_PUBLIC);
  }
  if (!res.ok) {
    throw new SheetFetchError(`Google returned ${res.status} for that sheet.`);
  }

  // The real test. A private sheet answers with an HTML page, not CSV.
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("text/csv")) {
    throw new SheetFetchError(NOT_PUBLIC);
  }

  const csv = await res.text();
  if (!csv.trim()) {
    throw new SheetFetchError("That tab is empty.");
  }

  return { csv, title: titleFromDisposition(res.headers.get("content-disposition")) };
}

/**
 * Google names the download "{Spreadsheet} - {Tab}.csv", which is a better
 * default name than anything we could invent.
 */
function titleFromDisposition(header: string | null): string | null {
  if (!header) return null;

  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  const plain = /filename="?([^";]+)"?/i.exec(header);

  const raw = encoded ? decodeURIComponent(encoded[1]) : plain?.[1];
  if (!raw) return null;

  return raw.replace(/\.csv$/i, "").trim() || null;
}
