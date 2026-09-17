import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { functions } from "@/inngest/sync-all";

export const runtime = "nodejs";

/**
 * Every Inngest step lands here as its own request. A single sheet can take
 * over ten seconds, so give each one the full budget.
 */
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions });
