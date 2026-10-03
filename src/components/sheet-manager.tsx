"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  ChevronsUpDown,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { AddSheetResponse } from "@/lib/sheets";

export interface Sheet {
  id: string;
  name: string;
  url: string;
  rowCount: number;
  syncStatus: "PENDING" | "SYNCING" | "READY" | "FAILED";
  syncError: string | null;
  lastSyncedAt: string | null;
  skippedNoKit: number;
  duplicates: number;
}

interface Props {
  sheets: Sheet[];
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
}

/** "3 minutes ago", kept short enough to sit inline. */
export function timeAgo(iso: string | null): string {
  if (!iso) return "never";

  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, "minute");

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, "hour");

  return plural(Math.floor(hours / 24), "day");
}

function plural(value: number, unit: string): string {
  return value + " " + unit + (value === 1 ? "" : "s") + " ago";
}

function count(value: number, unit: string): string {
  return value.toLocaleString() + " " + unit + (value === 1 ? "" : "s");
}

/** "Summary, Pivot and 3 more", so a big spreadsheet does not flood the toast. */
function nameList(names: string[], max = 4): string {
  if (names.length <= max) return names.join(", ");
  return names.slice(0, max).join(", ") + " and " + (names.length - max) + " more";
}

/** One toast for the whole link: what came in, what was skipped, what broke. */
function announceAdd(json: AddSheetResponse) {
  const { added, skipped, failed, alreadyAdded, spreadsheet } = json;

  const notes: string[] = [];
  if (skipped.length > 0) {
    notes.push(
      `Skipped ${count(skipped.length, "tab")} with no Kit No. column: ${nameList(skipped.map((t) => t.name))}.`,
    );
  }
  if (alreadyAdded > 0) {
    notes.push(`${count(alreadyAdded, "tab")} already added.`);
  }
  const description = notes.join(" ") || undefined;

  if (added.length === 0) {
    toast.error(
      failed.length === 0
        ? `No tabs with a Kit No. column found in ${spreadsheet}.`
        : `Could not add any tabs from ${spreadsheet}.`,
      { description },
    );
  } else {
    const rows = added.reduce((sum, tab) => sum + tab.rowCount, 0);
    toast.success(
      added.length === 1
        ? `Added "${added[0].name}" with ${count(rows, "row")}.`
        : `Added ${count(added.length, "tab")} from ${spreadsheet}, ${count(rows, "row")}.`,
      { description },
    );
  }

  if (failed.length > 0) {
    toast.warning(
      `Could not pull ${count(failed.length, "tab")}: ${nameList(failed.map((t) => t.name))}.`,
      {
        description: `${failed[0].reason} Add the link again to retry.`,
      },
    );
  }
}

export function SheetManager({ sheets, selected, onSelectedChange }: Props) {
  const [addOpen, setAddOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [pendingRemoval, setPendingRemoval] = useState<Sheet | null>(null);
  const queryClient = useQueryClient();

  function refreshAll() {
    void queryClient.invalidateQueries({ queryKey: ["sheets"] });
    void queryClient.invalidateQueries({ queryKey: ["rows"] });
  }

  const addSheet = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/sheets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not add that sheet.");
      return json as AddSheetResponse;
    },
    onSuccess: (json) => {
      announceAdd(json);
      refreshAll();
      if (json.added.length === 0) return;

      setAddOpen(false);
      setUrl("");
      onSelectedChange([...selected, ...json.added.map((tab) => tab.id)]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const syncSheet = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/sheets/${id}/sync`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "The refresh failed.");
      return json as { result: { name: string; rowCount: number } };
    },
    onSuccess: (json) => {
      toast.success(
        `${json.result.name} refreshed, ${json.result.rowCount.toLocaleString()} rows.`,
      );
      refreshAll();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeSheet = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/sheets/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok)
        throw new Error(json.error ?? "Could not remove that sheet.");
      return { id, ...(json as { removed: string }) };
    },
    onSuccess: ({ id, removed }) => {
      toast.success(`Removed "${removed}".`);
      onSelectedChange(selected.filter((s) => s !== id));
      setPendingRemoval(null);
      refreshAll();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const allSelected = sheets.length > 0 && selected.length === sheets.length;
  const label =
    sheets.length === 0
      ? "No sheets yet"
      : selected.length === 0
        ? "No sheets selected"
        : allSelected
          ? `All sheets (${sheets.length})`
          : selected.length === 1
            ? (sheets.find((s) => s.id === selected[0])?.name ?? "1 sheet")
            : `${selected.length} of ${sheets.length} sheets`;

  function toggle(id: string) {
    onSelectedChange(
      selected.includes(id)
        ? selected.filter((s) => s !== id)
        : [...selected, id],
    );
  }

  const syncingId = syncSheet.isPending ? syncSheet.variables : null;

  return (
    <>
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="justify-between sm:w-80" title={label}>
            <span className="truncate">{label}</span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-xl max-w-[calc(100vw-2rem)] p-0"
        >
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-sm font-medium">Search in</span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSelectedChange(sheets.map((s) => s.id))}
                disabled={allSelected || sheets.length === 0}
              >
                Select all
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSelectedChange([])}
                disabled={selected.length === 0}
              >
                Clear
              </Button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto p-1">
            {sheets.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                No sheets yet. Add a Google Sheets link to get started.
              </p>
            ) : null}

            {sheets.map((sheet) => (
              <div
                key={sheet.id}
                className="flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted"
              >
                <Checkbox
                  id={sheet.id}
                  checked={selected.includes(sheet.id)}
                  onCheckedChange={() => toggle(sheet.id)}
                  className="mt-1"
                />
                <label
                  htmlFor={sheet.id}
                  className="min-w-0 flex-1 cursor-pointer"
                >
                  <span className="flex items-start gap-1.5 text-sm font-medium">
                    {/* Names are long and near identical between tabs of the
                        same spreadsheet, so they wrap to a second line, and
                        the full one is on hover past that. */}
                    <span className="line-clamp-2 wrap-break-word" title={sheet.name}>
                      {sheet.name}
                    </span>
                    {sheet.syncStatus === "FAILED" ? (
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                    ) : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {sheet.rowCount.toLocaleString()} rows, synced{" "}
                    {timeAgo(sheet.lastSyncedAt)}
                  </span>
                  {sheet.syncError ? (
                    <span className="mt-0.5 block text-xs text-destructive">
                      {sheet.syncError}
                    </span>
                  ) : null}
                </label>

                <div className="flex shrink-0 items-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title="Refresh from Google Sheets"
                    onClick={() => syncSheet.mutate(sheet.id)}
                    disabled={syncSheet.isPending}
                  >
                    <RefreshCw
                      className={
                        "size-3.5 " +
                        (syncingId === sheet.id ? "animate-spin" : "")
                      }
                    />
                  </Button>
                  <a
                    href={sheet.url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open in Google Sheets"
                    className="inline-flex size-7 items-center justify-center rounded-md hover:bg-accent"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-destructive"
                    title="Remove sheet"
                    onClick={() => {
                      setPickerOpen(false);
                      setPendingRemoval(sheet);
                    }}
                    disabled={removeSheet.isPending}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t p-1">
            <Button
              variant="ghost"
              className="w-full justify-start"
              onClick={() => {
                setPickerOpen(false);
                setAddOpen(true);
              }}
            >
              <Plus className="size-4" />
              Add a sheet link
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent
          className="min-w-md"
          // A stray click on the backdrop used to close this mid-pull. Escape,
          // the X and Cancel all still close it, since those are deliberate.
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">
              Add a Google Sheet
            </DialogTitle>
            <DialogDescription>
              Paste a link to the sheet. Every tab with a Kit No. column is
              pulled in. The sheet must be shared as &quot;Anyone with the
              link&quot; so it can be read.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="sheet-url" className="text-sm font-medium">
                Sheet link
              </label>
              <Input
                id="sheet-url"
                className="my-1.5"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=0"
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                Any tab&apos;s link works. Tabs already added are left as they
                are, so pasting the same link again picks up new tabs.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => addSheet.mutate()}
              disabled={!url.trim() || addSheet.isPending}
            >
              {addSheet.isPending ? (
                <>
                  <RefreshCw className="size-4 animate-spin" />
                  Pulling data...
                </>
              ) : (
                <>
                  <Check className="size-4" />
                  Add and pull
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open && !removeSheet.isPending) setPendingRemoval(null);
        }}
      >
        <AlertDialogContent className="min-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <span className="font-bold text-lg">Remove </span>
              <span className="text-base font-medium font-sans">
                &quot;{pendingRemoval?.name}&quot;?
              </span>
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the sheet and the{" "}
              {pendingRemoval?.rowCount.toLocaleString() ?? 0} rows pulled from
              it. The Google Sheet itself is not touched, so you can add the
              link again at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeSheet.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                // Keep the dialog up while the delete is in flight, so the
                // button can show progress instead of vanishing.
                event.preventDefault();
                if (pendingRemoval) removeSheet.mutate(pendingRemoval.id);
              }}
              disabled={removeSheet.isPending}
              variant="destructive"
            >
              {removeSheet.isPending ? (
                <>
                  <RefreshCw className="size-4 animate-spin" />
                  Removing...
                </>
              ) : (
                <>
                  <Trash2 className="size-4" />
                  Remove
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
