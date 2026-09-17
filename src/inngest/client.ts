import { Inngest } from "inngest";

/**
 * In production the SDK reads INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY, which
 * the Inngest Vercel integration sets. Locally, set INNGEST_DEV=1 and run the
 * Inngest Dev Server alongside `npm run dev`.
 */
export const inngest = new Inngest({ id: "helium-installation-search" });

export const SYNC_ALL_EVENT = "sheets/sync-all.requested";
