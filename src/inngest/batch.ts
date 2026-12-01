import { syncSheet } from "@/lib/sync";
import { SheetFetchError } from "@/lib/sheets";

/**
 * Sync all's batching: sheets are synced in batches, each batch one Inngest
 * step, retried per sheet inside the step.
 */

/**
 * Sheets synced per Inngest step. Inngest bills per step, so batching cuts the
 * cost of a run about tenfold. A sheet takes a few seconds, so ten fit well
 * inside a step's 300 second budget on Vercel.
 */
export const SYNC_BATCH_SIZE = 10;

/** Attempts per sheet for errors that may be transient, such as a database blip. */
const SHEET_ATTEMPTS = 3;

/**
 * No new sheet, and no retry, starts after a batch has run this long. A sheet
 * normally takes seconds, but a slow Google response can take a minute, and
 * the step is killed at 300 seconds. Stopping early leaves room for the sheet
 * already in flight, and the sheets not reached are marked failed, to be
 * picked up by the next run, instead of the whole batch being cut off.
 */
export const BATCH_BUDGET_MS = 180_000;

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Sync one sheet, retrying here rather than through Inngest. An Inngest retry
 * would rerun the whole batch, re-syncing the sheets that already worked.
 */
export async function syncWithRetry(
  sheetId: string,
  deadline: number,
): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      await syncSheet(sheetId);
      return true;
    } catch (error) {
      // A sheet that is not public, has no Kit No. column, or was removed mid
      // run fails the same way every time, so do not burn retries on it.
      if (error instanceof SheetFetchError) return false;
      if (attempt >= SHEET_ATTEMPTS || Date.now() > deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    }
  }
}
