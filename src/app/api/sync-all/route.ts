import { NextResponse } from "next/server";
import { inngest, SYNC_ALL_EVENT } from "@/inngest/client";
import {
  abandonClaim,
  claimSyncAll,
  getSyncAllState,
} from "@/lib/sync-all";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Progress for the Sync all button. Every visitor polls this. */
export async function GET() {
  return NextResponse.json(await getSyncAllState());
}

/** The Sync all button. Claims the run, hands it to Inngest, returns at once. */
export async function POST() {
  const claim = await claimSyncAll();

  if (!claim.ok) {
    if (claim.reason === "running") {
      return NextResponse.json(
        { error: "A sync is already running. It will finish on its own." },
        { status: 409 },
      );
    }
    const s = claim.retryInSeconds;
    // Up to ten minutes, so say "6 minutes" rather than "347 seconds".
    const m = Math.ceil(s / 60);
    const wait =
      s < 60
        ? `${s} second${s === 1 ? "" : "s"}`
        : `${m} minute${m === 1 ? "" : "s"}`;
    return NextResponse.json(
      {
        error: `All sheets were synced recently. Try again in ${wait}.`,
        retryInSeconds: s,
      },
      { status: 429 },
    );
  }

  try {
    await inngest.send({
      name: SYNC_ALL_EVENT,
      data: { startedAt: claim.startedAt.toISOString() },
    });
  } catch {
    // The job never started, so release the lock rather than leave everyone
    // stuck behind a run that does not exist.
    await abandonClaim(claim.startedAt);
    return NextResponse.json(
      { error: "Could not start the sync. Try again." },
      { status: 500 },
    );
  }

  return NextResponse.json(await getSyncAllState(), { status: 202 });
}
