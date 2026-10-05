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

/**
 * A tab that holds no installation records, like an empty tab or a Summary or
 * Pivot tab with no Kit No. column. Adding a link skips these instead of
 * failing the whole spreadsheet.
 */
export class TabSkipError extends SheetFetchError {
  constructor(message: string) {
    super(message);
    this.name = "TabSkipError";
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
    throw new TabSkipError("That tab is empty.");
  }

  return { csv, title: titleFromDisposition(res.headers.get("content-disposition")) };
}

export interface Tab {
  gid: string;
  name: string;
}

/** What POST /api/sheets answers after adding a link. */
export interface AddedTab {
  id: string;
  name: string;
  rowCount: number;
}

export interface SkippedTab {
  name: string;
  reason: string;
}

export interface AddSheetResponse {
  spreadsheet: string;
  added: AddedTab[];
  /** Empty, or no Kit No. column. Expected, not an error. */
  skipped: SkippedTab[];
  /** Anything else, like a timeout. Worth adding the link again for. */
  failed: SkippedTab[];
  /** Tabs of this spreadsheet that were already registered. */
  alreadyAdded: number;
}

export interface SpreadsheetTabs {
  /** Spreadsheet title, when the page carries one. */
  title: string | null;
  tabs: Tab[];
}

/**
 * Each tab is pushed onto a list in the page's inline script:
 *   items.push({name: "Amazon Calls", pageUrl: "...", gid: "1867807607", ...
 * The name is a JS string literal, so it can carry escapes like \x27 or \/.
 */
const TAB_ITEM =
  /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)",\s*pageUrl:\s*"(?:[^"\\]|\\.)*",\s*gid:\s*"(\d+)"/g;

const PAGE_TITLE = /<title>([^<]*)<\/title>/i;

/**
 * List every tab in a public spreadsheet, without an API key.
 *
 * The CSV export only ever returns one tab, so the tab list comes from the
 * spreadsheet's public htmlview page. It is small (about 50KB, no cell data)
 * whatever the size of the sheet. Google does not document this page, so if
 * its markup changes this returns no tabs, and adding a link falls back to the
 * one tab in the link. Only adding a link depends on it: refresh and Sync all
 * go straight to the CSV export with a stored gid.
 */
export async function listTabs(
  fileId: string,
  timeoutMs = 30_000,
): Promise<SpreadsheetTabs> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  let html: string;
  try {
    res = await fetch(`https://docs.google.com/spreadsheets/d/${fileId}/htmlview`, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "user-agent": "helium-installation-search" },
    });
    html = await res.text();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new SheetFetchError("Google took too long to respond. Try again.");
    }
    throw new SheetFetchError("Could not reach Google Sheets. Check your connection.");
  } finally {
    clearTimeout(timer);
  }

  // A private sheet lands on a sign-in page or an error status.
  if (!res.ok || new URL(res.url).hostname !== "docs.google.com") {
    throw new SheetFetchError(NOT_PUBLIC);
  }

  const tabs: Tab[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(TAB_ITEM)) {
    const gid = match[2];
    if (seen.has(gid)) continue;
    seen.add(gid);
    tabs.push({ gid, name: decodeJsString(match[1]).trim() || "Untitled tab" });
  }

  // No tabs found. Either the markup changed or the page is an access error
  // served from docs.google.com. The caller falls back to the one tab in the
  // pasted link, whose CSV fetch tells those two cases apart.
  return { title: titleFromPage(html), tabs };
}

/** The page title is "{Spreadsheet} - Google Drive", HTML escaped. */
function titleFromPage(html: string): string | null {
  const raw = PAGE_TITLE.exec(html)?.[1];
  if (!raw) return null;

  const title = decodeHtmlEntities(raw)
    .replace(/\s+-\s+Google (Drive|Sheets)$/i, "")
    .trim();
  return title || null;
}

function decodeJsString(value: string): string {
  return value
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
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
