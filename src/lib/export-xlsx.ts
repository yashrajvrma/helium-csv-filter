import type { Writable } from "node:stream";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { cellValue, type ColumnInfo } from "@/lib/columns";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The tab per sheet export: one .xlsx per Google spreadsheet, one tab per
 * sheet, laid out the way the data sits in Google.
 */

/** Rows per database round trip while writing a tab. */
const BATCH = 2000;

/** Excel's hard limit on a tab name. */
const TAB_NAME_MAX = 31;

export interface ExportTab {
  sheetId: string;
  /** Tab name inside the workbook, already made safe for Excel. */
  name: string;
}

export interface ExportFile {
  /** "Rajkot - Shiv Air Conditioner.xlsx", safe for every OS. */
  fileName: string;
  tabs: ExportTab[];
}

interface SheetInfo {
  id: string;
  name: string;
  fileId: string;
}

/**
 * Sheet names are "{Spreadsheet} - {Tab}", from Google's download name. Every
 * registered tab of a spreadsheet shares the first part, so the spreadsheet
 * title is the longest shared prefix that ends at a " - ". A spreadsheet with
 * a single tab has nothing to compare against, so it splits at the last " - ".
 */
function splitNames(names: string[]): { title: string; tabOf: (name: string) => string } {
  const SEP = " - ";

  const lastSplit = (name: string) => {
    const at = name.lastIndexOf(SEP);
    return at > 0
      ? { title: name.slice(0, at), tab: name.slice(at + SEP.length) }
      : { title: name, tab: name };
  };

  if (names.length >= 2) {
    let prefix = names[0];
    for (const name of names.slice(1)) {
      let i = 0;
      while (i < prefix.length && i < name.length && prefix[i] === name[i]) i++;
      prefix = prefix.slice(0, i);
    }
    const cut = prefix.lastIndexOf(SEP);
    if (cut > 0) {
      const shared = prefix.slice(0, cut + SEP.length);
      return {
        title: shared.slice(0, -SEP.length),
        tabOf: (name) => name.slice(shared.length) || lastSplit(name).tab,
      };
    }
  }

  return {
    title: lastSplit(names[0] ?? "").title,
    tabOf: (name) => lastSplit(name).tab,
  };
}

/** Excel rejects []:*?/\ in tab names, a leading or trailing quote, and more than 31 characters. */
function safeTabName(name: string, taken: Set<string>): string {
  const base =
    name
      .replace(/[[\]:*?/\\]/g, "-")
      .replace(/^'+|'+$/g, "")
      .trim()
      .slice(0, TAB_NAME_MAX)
      .trim() || "Sheet";

  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    candidate = base.slice(0, TAB_NAME_MAX - suffix.length).trim() + suffix;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Windows rejects \/:*?"<>| in file names. "Rajkot / Shiv" becomes "Rajkot - Shiv". */
function safeFileName(title: string, taken: Set<string>): string {
  const base =
    title
      .replace(/\s*[\\/:*?"<>|]+\s*/g, " - ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120)
      .trim() || "Spreadsheet";

  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    candidate = `${base} (${n})`;
  }
  taken.add(candidate.toLowerCase());
  return candidate + ".xlsx";
}

/**
 * Group the sheets that have rows to export into one file per spreadsheet,
 * in the order the sheets were added. Names come from every registered tab of
 * each spreadsheet, not only the selected ones, so the shared title is found
 * even when one tab is picked.
 */
export async function planFiles(sheetIds: string[]): Promise<ExportFile[]> {
  const sheets: SheetInfo[] = await prisma.sheet.findMany({
    where: { id: { in: sheetIds } },
    select: { id: true, name: true, fileId: true },
    orderBy: { createdAt: "asc" },
  });

  const fileIds = [...new Set(sheets.map((s) => s.fileId))];
  const siblings = await prisma.sheet.findMany({
    where: { fileId: { in: fileIds } },
    select: { fileId: true, name: true },
  });

  const takenFiles = new Set<string>();
  return fileIds.map((fileId) => {
    const { title, tabOf } = splitNames(
      siblings.filter((s) => s.fileId === fileId).map((s) => s.name),
    );
    const takenTabs = new Set<string>();
    return {
      fileName: safeFileName(title, takenFiles),
      tabs: sheets
        .filter((s) => s.fileId === fileId)
        .map((s) => ({ sheetId: s.id, name: safeTabName(tabOf(s.name), takenTabs) })),
    };
  });
}

/**
 * Write one workbook to `stream`, a tab per sheet, rows in sheet order.
 *
 * Every cell keeps its type: text stays text, so pincodes and serial numbers
 * keep their leading zeros and a value starting with "=" is never run as a
 * formula, and dates are real dates. Dates are stored as UTC midnight, which
 * is also how exceljs turns a Date into an Excel day, so no day shifts.
 */
export async function writeWorkbook(
  stream: Writable,
  file: ExportFile,
  where: Prisma.RowWhereInput,
  signal: AbortSignal,
  columns: ColumnInfo[],
): Promise<void> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
  });

  for (const tab of file.tabs) {
    const sheet = workbook.addWorksheet(tab.name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    sheet.columns = columns.map((c) => ({
      header: c.label,
      key: c.key,
      width: c.type === "DATE" ? 14 : Math.max(12, Math.min(c.label.length + 4, 40)),
      style: c.type === "DATE" ? { numFmt: "dd-mm-yyyy" } : {},
    }));
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).commit();

    let after = -1;
    for (;;) {
      if (signal.aborted) throw new Error("Export cancelled.");

      const batch = await prisma.row.findMany({
        where: { ...where, sheetId: tab.sheetId, rowIndex: { gt: after } },
        orderBy: { rowIndex: "asc" },
        take: BATCH,
      });
      if (batch.length === 0) break;

      for (const row of batch) {
        sheet
          .addRow(
            columns.map((c) => cellValue(row, c)),
          )
          .commit();
      }

      after = batch[batch.length - 1].rowIndex;
      if (batch.length < BATCH) break;
    }

    sheet.commit();
  }

  await workbook.commit();
}
