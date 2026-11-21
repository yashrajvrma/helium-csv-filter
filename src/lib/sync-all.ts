import { prisma } from "@/lib/prisma";

/**
 * State for the Sync all button, kept in the single `sync_state` row.
 *
 * The row is shared by every visitor and every server instance, which is what
 * makes "one run at a time, for everyone" hold on Vercel. Nothing here keeps
 * state in memory.
 */

const ROW_ID = "global";

/**
 * Time after a run ends, success or failure, before another may start. Every
 * run costs Inngest executions, so this keeps the free tier from running out.
 * A single sheet's Refresh does not go through Inngest and has no cooldown.
 */
export const COOLDOWN_MS = 10 * 60_000;

/**
 * A run still marked pending after this long is treated as dead, so a crashed
 * worker cannot lock the button for everyone forever. Comfortably longer than
 * a real run: dozens of sheets at three at a time finish in a few minutes.
 */
export const STALE_MS = 15 * 60_000;

export interface SyncAllState {
  status: "IDLE" | "PENDING" | "SUCCESS" | "FAILED";
  /** True only for a pending run that is not stale. Drives the button. */
  running: boolean;
  startedAt: string | null;
  lastSyncAt: string | null;
  total: number;
  done: number;
  failed: number;
  /** Seconds until Sync all can run again. 0 when it can run now. */
  cooldownSeconds: number;
}

export type ClaimResult =
  | { ok: true; startedAt: Date }
  | { ok: false; reason: "running" }
  | { ok: false; reason: "cooldown"; retryInSeconds: number };

function cooldownRemaining(lastSyncAt: Date | null, now: number): number {
  if (!lastSyncAt) return 0;
  const ms = lastSyncAt.getTime() + COOLDOWN_MS - now;
  return ms > 0 ? Math.ceil(ms / 1000) : 0;
}

/** The row is seeded by its migration. This only guards a database without it. */
async function ensureRow() {
  await prisma.syncState.createMany({
    data: [{ id: ROW_ID }],
    skipDuplicates: true,
  });
}

export async function getSyncAllState(): Promise<SyncAllState> {
  await ensureRow();
  const row = await prisma.syncState.findUniqueOrThrow({ where: { id: ROW_ID } });
  const now = Date.now();

  const running =
    row.status === "PENDING" &&
    row.startedAt !== null &&
    now - row.startedAt.getTime() < STALE_MS;

  return {
    status: row.status,
    running,
    startedAt: row.startedAt?.toISOString() ?? null,
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    total: row.total,
    done: row.done,
    failed: row.failed,
    cooldownSeconds: running ? 0 : cooldownRemaining(row.lastSyncAt, now),
  };
}

/**
 * Try to start a run.
 *
 * The check and the claim are one UPDATE, so Postgres decides atomically. Two
 * clicks at the same instant cannot both see "not running" and both start a
 * run: exactly one update matches the row, the other matches nothing.
 */
export async function claimSyncAll(): Promise<ClaimResult> {
  await ensureRow();

  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_MS);
  const cooldownBefore = new Date(now.getTime() - COOLDOWN_MS);

  const { count } = await prisma.syncState.updateMany({
    where: {
      id: ROW_ID,
      AND: [
        // Not running, or running so long it must have died.
        {
          OR: [
            { status: { not: "PENDING" } },
            { startedAt: null },
            { startedAt: { lt: staleBefore } },
          ],
        },
        // Out of the cooldown window.
        {
          OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: cooldownBefore } }],
        },
      ],
    },
    data: {
      status: "PENDING",
      startedAt: now,
      total: 0,
      done: 0,
      failed: 0,
    },
  });

  if (count === 1) return { ok: true, startedAt: now };

  // Lost the claim. Read the row to say why.
  const state = await getSyncAllState();
  if (state.running) return { ok: false, reason: "running" };
  return {
    ok: false,
    reason: "cooldown",
    retryInSeconds: Math.max(1, state.cooldownSeconds),
  };
}

/**
 * Undo a claim whose background job never started, for example when sending
 * the Inngest event failed. Leaves lastSyncAt alone, so nobody is put into a
 * cooldown for a run that did not happen.
 */
export async function abandonClaim(startedAt: Date) {
  await prisma.syncState.updateMany({
    where: { id: ROW_ID, startedAt, status: "PENDING" },
    data: { status: "FAILED" },
  });
}

/*
 * Every write below matches on startedAt as well as the id. If a run was given
 * up as stale and a new one claimed the row, the old run's late writes match
 * nothing instead of scribbling over the new run's progress.
 */

export async function setRunTotal(startedAt: Date, total: number, done = 0) {
  await prisma.syncState.updateMany({
    where: { id: ROW_ID, startedAt },
    data: { total, done },
  });
}

export async function recordSheetResult(startedAt: Date, ok: boolean) {
  await prisma.syncState.updateMany({
    where: { id: ROW_ID, startedAt },
    data: ok ? { done: { increment: 1 } } : { failed: { increment: 1 } },
  });
}

/**
 * A finished run is a success even when some sheets failed. The failures are
 * carried by the failed count and by each sheet's own FAILED status.
 */
export async function finishRun(
  startedAt: Date,
  counts: { total: number; done: number; failed: number },
) {
  await prisma.syncState.updateMany({
    where: { id: ROW_ID, startedAt },
    data: { status: "SUCCESS", lastSyncAt: new Date(), ...counts },
  });
}

/** The run itself broke, not just a sheet. Starts the cooldown like any end. */
export async function failRun(startedAt: Date) {
  await prisma.syncState.updateMany({
    where: { id: ROW_ID, startedAt, status: "PENDING" },
    data: { status: "FAILED", lastSyncAt: new Date() },
  });
}
