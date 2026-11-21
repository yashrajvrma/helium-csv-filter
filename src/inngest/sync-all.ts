import { inngest, SYNC_ALL_EVENT } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { syncSheet } from "@/lib/sync";
import { addTabs, planTabs } from "@/lib/add-tabs";
import { SheetFetchError } from "@/lib/sheets";
import {
  failRun,
  finishRun,
  recordSheetResult,
  setRunTotal,
} from "@/lib/sync-all";

/**
 * Sheets synced per Inngest step. Inngest bills per step, so batching cuts the
 * cost of a run about tenfold. A sheet takes a few seconds, so ten fit well
 * inside a step's 300 second budget on Vercel.
 */
const SYNC_BATCH_SIZE = 10;

/** Attempts per sheet for errors that may be transient, such as a database blip. */
const SHEET_ATTEMPTS = 3;

/**
 * No new sheet, and no retry, starts after a batch has run this long. A sheet
 * normally takes seconds, but a slow Google response can take a minute, and
 * the step is killed at 300 seconds. Stopping early leaves room for the sheet
 * already in flight, and the sheets not reached are marked failed, to be
 * picked up by the next run, instead of the whole batch being cut off.
 */
const BATCH_BUDGET_MS = 180_000;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Sync one sheet, retrying here rather than through Inngest. An Inngest retry
 * would rerun the whole batch, re-syncing the sheets that already worked.
 */
async function syncWithRetry(sheetId: string, deadline: number): Promise<boolean> {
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

/**
 * Syncs every registered sheet, after adding any tabs created in Google since
 * their spreadsheet was added.
 *
 * Sheets sync in batches, each batch its own step, and so its own HTTP
 * invocation on Vercel with its own time budget. That is the whole reason this
 * runs on Inngest: hundreds of sheets back to back would blow through a single
 * function's time limit.
 *
 * Anything with a side effect lives inside a step.run. Code outside a step
 * re-executes every time Inngest calls back in, so it must stay pure.
 */
export const syncAllSheets = inngest.createFunction(
  {
    id: "sync-all-sheets",
    name: "Sync all sheets",
    triggers: [{ event: SYNC_ALL_EVENT }],

    // At most three sheets syncing at once. Google export is the slow part and
    // parallelises well, but more than this starts piling load onto Postgres.
    concurrency: { limit: 3 },

    // Per step. A Google timeout or a dropped connection is worth retrying.
    retries: 2,

    // Only reached if the run itself breaks, for example the database is down
    // when loading the sheet list. A single sheet failing never gets here.
    onFailure: async ({ event, step }) => {
      const startedAt = new Date(event.data.event.data.startedAt);
      await step.run("mark-run-failed", () => failRun(startedAt));
    },
  },
  async ({ event, step }) => {
    const startedAt = new Date(event.data.startedAt);

    const fileIds = await step.run("load-spreadsheets", async () => {
      const files = await prisma.sheet.findMany({
        where: { lastSyncedAt: { not: null } },
        distinct: ["fileId"],
        select: { fileId: true },
        orderBy: { createdAt: "asc" },
      });
      return files.map((f) => f.fileId);
    });

    // Pick up tabs added in Google since the link was pasted, the same as
    // pasting it again. Adding a tab pulls it, so the ids come back to be left
    // out of the sync below rather than downloaded twice.
    const added = await Promise.all(
      fileIds.map((fileId) =>
        step
          .run(`add-new-tabs-${fileId}`, async () => {
            try {
              // No fallback tab: if the list cannot be read there is nothing
              // to add, and the existing tabs still sync as before.
              const plan = await planTabs(fileId);
              if (plan.newTabs.length === 0) return [];
              const result = await addTabs(plan);
              return result.added.map((tab) => tab.id);
            } catch (error) {
              // Not public or removed. Its tabs fail on their own sync below.
              if (error instanceof SheetFetchError) return [];
              throw error;
            }
          })
          // Retries exhausted. Missing a new tab should not stop the sync.
          .catch(() => [] as string[]),
      ),
    );
    const addedIds = added.flat();

    const sheetIds = await step.run("load-sheets", async () => {
      const skip = new Set(addedIds);
      const sheets = await prisma.sheet.findMany({
        // A tab that has never synced is still being added. Adding it pulls it
        // and drops it if it has no Kit No. column, so leave it alone here.
        where: { lastSyncedAt: { not: null } },
        select: { id: true },
        orderBy: { createdAt: "asc" },
      });
      const ids = sheets.map((s) => s.id).filter((id) => !skip.has(id));
      // Tabs added above are already pulled, so they start out as done.
      await setRunTotal(startedAt, ids.length + addedIds.length, addedIds.length);
      return ids;
    });

    // Inngest bills every step, so sheets sync in batches of SYNC_BATCH_SIZE
    // per step rather than one step each: 273 sheets is 28 steps, not 273.
    // The batch list comes from a memoised step, so the step ids stay stable
    // every time Inngest calls back in.
    const batches = chunk(sheetIds, SYNC_BATCH_SIZE);

    const results = (
      await Promise.all(
        batches.map((batch, i) =>
          step
            .run(`sync-sheets-${i + 1}-of-${batches.length}`, async () => {
              const out: { sheetId: string; ok: boolean }[] = [];
              const deadline = Date.now() + BATCH_BUDGET_MS;
              // One after another inside the batch. With three batches running
              // at once, that keeps the same three sheets at a time as before.
              for (const sheetId of batch) {
                const ok =
                  Date.now() <= deadline && (await syncWithRetry(sheetId, deadline));
                // Per sheet, so the button still counts "12 of 273" one by one.
                await recordSheetResult(startedAt, ok);
                out.push({ sheetId, ok });
              }
              return out;
            })
            // The step itself broke, for example it ran out of time. Count its
            // sheets as failed rather than failing the whole run.
            .catch(() => batch.map((sheetId) => ({ sheetId, ok: false }))),
        ),
      )
    ).flat();

    // Recount from the results rather than trusting the running counters. A
    // step retried after its increments landed would otherwise count twice.
    const done = results.filter((r) => r.ok).length;
    const counts = {
      total: sheetIds.length + addedIds.length,
      done: done + addedIds.length,
      failed: sheetIds.length - done,
    };

    await step.run("finish", () => finishRun(startedAt, counts));
    return counts;
  },
);

export const functions = [syncAllSheets];
