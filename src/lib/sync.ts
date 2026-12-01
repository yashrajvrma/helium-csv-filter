import { prisma } from "@/lib/prisma";
import { parseInstallationCsv, type ParsedRow } from "@/lib/csv";
import { fetchSheetCsv, SheetFetchError, TabSkipError } from "@/lib/sheets";
import { loadColumnSchema } from "@/lib/column-schema";
import type { ColumnInfo } from "@/lib/columns";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Measured against Neon in ap-southeast-1: 1000 gave ~700 rows/sec, 2000 gave
 * ~850, 5000 dropped back to ~720. Past a couple of thousand the round trip
 * saving stops paying for the bigger statement.
 */
const CHUNK_SIZE = 2000;

/**
 * Long enough for a 10k row sheet. The default interactive transaction budget
 * is five seconds, which a bulk insert of this size blows straight past.
 */
const TX_TIMEOUT_MS = 120_000;
const TX_MAX_WAIT_MS = 15_000;

export interface SyncResult {
  sheetId: string;
  name: string;
  rowCount: number;
  skippedNoKit: number;
  duplicates: number;
  unknownHeaders: string[];
  missingHeaders: string[];
  lastSyncedAt: Date;
}

/**
 * Syncs already running, keyed by sheet id.
 *
 * Two people hitting Refresh at once, or a search triggering a sync while the
 * button is mid-flight, would otherwise run two wholesale replaces over each
 * other. Callers join the in-flight run instead.
 */
const inFlight = new Map<string, Promise<SyncResult>>();

export function syncSheet(sheetId: string): Promise<SyncResult> {
  const existing = inFlight.get(sheetId);
  if (existing) return existing;

  const run = doSync(sheetId).finally(() => inFlight.delete(sheetId));
  inFlight.set(sheetId, run);
  return run;
}

function toRowCreate(
  row: ParsedRow,
  sheetId: string,
  rowIndex: number,
): Prisma.RowCreateManyInput {
  return {
    sheetId,
    rowIndex,
    kitNo: row.kitNo,
    orderNo: row.orderNo,
    customerName: row.customerName,
    mobile: row.mobile,
    email: row.email,
    address: row.address,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    zone: row.zone,
    acUnits: row.acUnits,
    deliveryDate: row.deliveryDate,
    batch: row.batch,
    source: row.source,
    status: row.status,
    callAssignDate: row.callAssignDate,
    installDate: row.installDate,
    technicianName: row.technicianName,
    servicePartner: row.servicePartner,
    indoorSerialNo: row.indoorSerialNo,
    outdoorSerialNo: row.outdoorSerialNo,
    photosUrl: row.photosUrl,
    remarks: row.remarks,
    billingStatus: row.billingStatus,
    extra: row.extra,
    extraSearch: row.extraSearch,
  };
}

async function doSync(sheetId: string): Promise<SyncResult> {
  const sheet = await prisma.sheet.findUnique({ where: { id: sheetId } });
  if (!sheet) throw new SheetFetchError("That sheet is no longer registered.");

  await prisma.sheet.update({
    where: { id: sheetId },
    data: { syncStatus: "SYNCING", syncError: null },
  });

  try {
    // Read on every sync, so a mapping saved in the Columns drawer applies
    // from the next Refresh or Sync all, with no deploy.
    const schema = await loadColumnSchema();
    const { csv, title } = await fetchSheetCsv({
      fileId: sheet.fileId,
      gid: sheet.gid,
    });
    const parsed = parseInstallationCsv(csv, sheet.name, schema);

    if (!parsed.matchedHeaders.includes("kitNo")) {
      throw new TabSkipError('No "Kit No." column found in that tab.');
    }

    const data = parsed.rows.map((row, i) => toRowCreate(row, sheetId, i));

    // Replace wholesale. Nothing here is a system of record, so there is no
    // reason to reconcile row by row. Rows and the sheet's own bookkeeping
    // commit together, so either the whole sheet updates or none of it does.
    const updated = await prisma.$transaction(
      async (tx) => {
        // Serialise syncs of the same sheet across every server instance. The
        // in-memory inFlight map only covers one process, and on Vercel a Sync
        // all step and a Refresh click can land on different ones. Without
        // this, two overlapping replaces can both insert and double the rows.
        // Released automatically when the transaction ends.
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${sheetId}))`;

        await tx.row.deleteMany({ where: { sheetId } });
        for (let i = 0; i < data.length; i += CHUNK_SIZE) {
          await tx.row.createMany({ data: data.slice(i, i + CHUNK_SIZE) });
        }

        return tx.sheet.update({
          where: { id: sheetId },
          data: {
            // The name always mirrors the sheet, so renaming a tab in Google
            // and hitting Refresh renames it here too.
            ...(title ? { name: title } : {}),
            syncStatus: "READY",
            syncError: null,
            lastSyncedAt: new Date(),
            rowCount: data.length,
            skippedNoKit: parsed.skippedNoKit,
            duplicates: parsed.duplicateInFile,
            headers: parsed.headers,
          },
        });
      },
      { timeout: TX_TIMEOUT_MS, maxWait: TX_MAX_WAIT_MS },
    );

    const missingHeaders = missingLabels(schema.columns, parsed.matchedHeaders);

    return {
      sheetId,
      name: updated.name,
      rowCount: updated.rowCount,
      skippedNoKit: updated.skippedNoKit,
      duplicates: updated.duplicates,
      unknownHeaders: parsed.unknownHeaders,
      missingHeaders,
      lastSyncedAt: updated.lastSyncedAt!,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The refresh failed.";
    await prisma.sheet.update({
      where: { id: sheetId },
      data: { syncStatus: "FAILED", syncError: message },
    });
    throw error;
  }
}

/** Columns this tab did not carry, shown in the sync summary. */
function missingLabels(columns: ColumnInfo[], matched: string[]): string[] {
  return columns.filter((c) => !matched.includes(c.key)).map((c) => c.label);
}
