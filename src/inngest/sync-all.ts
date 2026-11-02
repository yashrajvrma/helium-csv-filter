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
 * Syncs every registered sheet, after adding any tabs created in Google since
 * their spreadsheet was added.
 *
 * Each sheet is its own step, and so its own HTTP invocation on Vercel with its
 * own time budget. That is the whole reason this runs on Inngest: 30 plus
 * sheets back to back would blow through a single function's time limit.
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

    const results = await Promise.all(
      sheetIds.map((sheetId) =>
        step
          .run(`sync-sheet-${sheetId}`, async () => {
            try {
              await syncSheet(sheetId);
              await recordSheetResult(startedAt, true);
              return { sheetId, ok: true };
            } catch (error) {
              // A sheet that is not public, has no Kit No. column, or was
              // removed mid run will fail the same way on every retry. Record it
              // and move on rather than burning retries.
              if (error instanceof SheetFetchError) {
                await recordSheetResult(startedAt, false);
                return { sheetId, ok: false };
              }
              // Anything else may be transient, so let Inngest retry it.
              throw error;
            }
          })
          // Retries exhausted. Count it as failed without failing the whole
          // run, since one bad sheet should not undo the other thirty.
          .catch(() => ({ sheetId, ok: false })),
      ),
    );

    // Recount from the results rather than trusting the running counters. A
    // step retried after its increment landed would otherwise count twice.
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
