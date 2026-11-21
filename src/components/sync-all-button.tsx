"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { timeAgo } from "@/components/sheet-manager";
import type { SyncAllState } from "@/lib/sync-all";

/** Poll fast while a run is going, slowly otherwise so other visitors notice a new run. */
const POLL_RUNNING_MS = 2_000;
const POLL_IDLE_MS = 15_000;

interface Props {
  /** No sheets registered, so there is nothing to sync. */
  disabled?: boolean;
}

export function SyncAllButton({ disabled }: Props) {
  const queryClient = useQueryClient();

  const { data: state } = useQuery({
    queryKey: ["sync-all"],
    queryFn: async (): Promise<SyncAllState> => {
      const res = await fetch("/api/sync-all");
      if (!res.ok) throw new Error("Could not load the sync status.");
      return res.json();
    },
    refetchInterval: (query) =>
      query.state.data?.running ? POLL_RUNNING_MS : POLL_IDLE_MS,
    refetchOnWindowFocus: true,
  });

  const start = useMutation({
    mutationFn: async (): Promise<SyncAllState> => {
      const res = await fetch("/api/sync-all", { method: "POST" });
      const json = await res.json();
      // 409 while running, 429 inside the ten minute cooldown. The server
      // wrote the message, so show it as is.
      if (!res.ok) throw new Error(json.error ?? "Could not start the sync.");
      return json;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(["sync-all"], next);
      toast.info("Syncing all sheets. This can take a few minutes.");
    },
    onError: (error: Error) => {
      toast.error(error.message);
      // Someone else may have started a run this client has not seen yet.
      void queryClient.invalidateQueries({ queryKey: ["sync-all"] });
    },
  });

  const running = state?.running ?? false;
  const processed = (state?.done ?? 0) + (state?.failed ?? 0);

  // Per sheet statuses and row counts change as the run moves, so keep the
  // picker and the table current rather than only refreshing at the very end.
  useEffect(() => {
    if (!running || processed === 0) return;
    void queryClient.invalidateQueries({ queryKey: ["sheets"] });
    void queryClient.invalidateQueries({ queryKey: ["rows"] });
  }, [running, processed, queryClient]);

  // Announce the end of a run, but only to a visitor who watched it running.
  // Someone who opens the page an hour later should not get a stale toast.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running && state) {
      void queryClient.invalidateQueries({ queryKey: ["sheets"] });
      void queryClient.invalidateQueries({ queryKey: ["rows"] });
      void queryClient.invalidateQueries({ queryKey: ["filter-options"] });

      if (state.status === "FAILED") {
        toast.error(
          "Sync all stopped before it finished. Sheets marked with a warning were not updated.",
        );
      } else if (state.failed > 0) {
        toast.warning(
          `Synced ${state.done} of ${state.total} sheets. ${state.failed} failed, open the sheet list to see which.`,
        );
      } else {
        toast.success(`Synced all ${state.total} sheets.`);
      }
    }
    wasRunning.current = running;
  }, [running, state, queryClient]);

  const label = running
    ? state && state.total > 0
      ? `Syncing ${processed} of ${state.total}`
      : "Starting sync..."
    : start.isPending
      ? "Starting sync..."
      : "Sync all";

  const busy = running || start.isPending;

  return (
    <Button
      variant="outline"
      onClick={() => start.mutate()}
      disabled={busy || disabled}
      title={
        state?.lastSyncAt
          ? `Last synced all sheets ${timeAgo(state.lastSyncAt)}`
          : "Pull the latest data for every sheet"
      }
    >
      <RefreshCw className={"size-4 " + (busy ? "animate-spin" : "")} />
      <span className="tabular-nums">{label}</span>
    </Button>
  );
}
