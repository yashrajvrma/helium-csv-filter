"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Columns3, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type ColumnType } from "@/lib/columns";
import type {
  ColumnsOverview,
  ColumnView,
  HeaderConflict,
  HeaderView,
} from "@/lib/column-admin";

/**
 * The Columns drawer: one card per column. Clicking a card lists its
 * equivalent headers, each with Edit and Delete behind a confirm dialog. "Add
 * equivalent header" on the card adds another. Columns are never deleted.
 *
 * A change only saves the mapping. Stored rows are what each sheet held when
 * it was last synced, so the table reflects a change once a sheet is next
 * synced, by Refresh or Sync all. Nothing is re-synced automatically.
 */

/**
 * Dialog and drawer titles in the UI font. The shadcn titles default to
 * font-heading, the Gatwick display face, which reads poorly at this size.
 */
const TITLE = "font-sans! text-base font-semibold text-foreground";

/** Shown under every successful change, so nobody waits for the table to move. */
const APPLIES_ON_SYNC = "Applies to your sheets on the next Sync all or Refresh.";

/**
 * Shared with the page so the table and the drawer read the same cache.
 * Every change invalidates this key (see useRun), which refetches it for both.
 */
export const COLUMNS_QUERY_KEY = ["columns"] as const;

export const columnsQueryOptions = {
  queryKey: COLUMNS_QUERY_KEY,
  queryFn: async (): Promise<ColumnsOverview> => {
    const res = await fetch("/api/columns");
    if (!res.ok) throw new Error("Could not load the columns.");
    return res.json();
  },
} as const;

// ---------------------------------------------------------------------------
// Requests

class ApiError extends Error {
  constructor(
    message: string,
    public conflict: HeaderConflict | null,
  ) {
    super(message);
  }
}

async function send(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(json.error ?? "Something went wrong. Try again.", json.conflict ?? null);
  }
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

interface RunOptions {
  success: string;
  /** On a clash with another column's header, offer to move it here. */
  moveTo?: ColumnView;
}

/**
 * Runs a change and reports it. Resolves true when it went through, and only
 * after the column list has been refetched, so a dialog that closes on success
 * closes onto the updated list.
 */
type Run = (action: () => Promise<void>, options: RunOptions) => Promise<boolean>;

function useRun(): Run {
  const queryClient = useQueryClient();

  const run: Run = async (action, options) => {
    try {
      await action();
      toast.success(options.success, { description: APPLIES_ON_SYNC });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong.";
      const conflict = error instanceof ApiError ? error.conflict : null;
      const target = options.moveTo;

      if (conflict && !conflict.isPrimary && target) {
        toast.error(message, {
          action: {
            label: `Move to ${target.label}`,
            onClick: () =>
              void run(
                () => send(`/api/headers/${conflict.headerId}`, "PATCH", { columnId: target.id }),
                { success: `Moved “${conflict.header}” to ${target.label}.` },
              ),
          },
        });
      } else {
        toast.error(message);
      }
      return false;
    } finally {
      // Success or failure: a failed change may still mean the list moved on,
      // for example a header someone else mapped a moment ago.
      await queryClient.invalidateQueries({ queryKey: COLUMNS_QUERY_KEY });
    }
  };

  return run;
}

// ---------------------------------------------------------------------------
// The drawer

export function ColumnsDrawer() {
  const run = useRun();

  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);

  const columnsQuery = useQuery(columnsQueryOptions);
  const columns = columnsQuery.data?.columns ?? [];

  // Column names only.
  const term = filter.trim().toLowerCase();
  const visible = term
    ? columns.filter((c) => c.label.toLowerCase().includes(term))
    : columns;

  return (
    <Drawer direction="right">
      <DrawerTrigger asChild>
        <Button variant="outline">
          <Columns3 className="size-4" />
          Columns
        </Button>
      </DrawerTrigger>

      <DrawerContent className="w-full! sm:max-w-xl!">
        <DrawerHeader className="flex-row items-start justify-between gap-3 border-b">
          <div>
            <DrawerTitle className="font-sans! text-lg font-semibold text-foreground">Columns</DrawerTitle>
            <DrawerDescription>
              Add the other names a column goes by in your sheets.
            </DrawerDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              Add column
            </Button>
            <DrawerClose asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close">
                <X className="size-4" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <div className="border-b p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search columns"
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {columnsQuery.isPending ? (
            <p className="py-8 text-center text-muted-foreground">Loading columns…</p>
          ) : columnsQuery.isError ? (
            <p className="py-8 text-center text-destructive">Could not load the columns.</p>
          ) : visible.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No column matches that.</p>
          ) : (
            <ul className="space-y-2">
              {visible.map((column) => (
                <ColumnCard key={column.id} column={column} run={run} />
              ))}
            </ul>
          )}
        </div>

        <AddColumnDialog open={adding} onOpenChange={setAdding} run={run} />
      </DrawerContent>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Pieces

type CardDialog =
  | { kind: "add" }
  | { kind: "edit"; header: HeaderView }
  | { kind: "delete"; header: HeaderView }
  | null;

function ColumnCard({ column, run }: { column: ColumnView; run: Run }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<CardDialog>(null);
  const equivalents = column.headers.filter((h) => !h.isPrimary);

  return (
    <li className="rounded-lg border bg-card">
      <Collapsible open={open} onOpenChange={setOpen}>
        {/* The whole card toggles the list. Not a <button>, because it holds
            the Add button, and buttons cannot nest. */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen(!open);
            }
          }}
          className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-4 py-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="flex min-w-0 items-center gap-2">
            {open ? (
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate text-sm font-medium">{column.label}</span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setDialog({ kind: "add" });
            }}
          >
            <Plus className="size-4" />
            Add equivalent header
          </Button>
        </div>

        <CollapsibleContent>
          <div className="space-y-2 border-t p-3">
            {equivalents.length === 0 ? (
              <p className="py-2 text-center text-muted-foreground">
                No equivalent headers yet.
              </p>
            ) : (
              equivalents.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <span className="min-w-0 truncate">{h.header}</span>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDialog({ kind: "edit", header: h })}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDialog({ kind: "delete", header: h })}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

      <HeaderFormDialog
        open={dialog?.kind === "add"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Add equivalent header"
        description={`This new header will map to “${column.label}”.`}
        initial=""
        confirmLabel="Add"
        onConfirm={async (header) => {
          const ok = await run(
            () => send(`/api/columns/${column.id}/headers`, "POST", { header }),
            { success: `“${header}” now fills ${column.label}.`, moveTo: column },
          );
          // Show the list, so the new header is visible straight away.
          if (ok) setOpen(true);
          return ok;
        }}
      />

      <HeaderFormDialog
        open={dialog?.kind === "edit"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Edit equivalent header"
        description={`The updated header will map to “${column.label}”. The old one will no longer map to it.`}
        initial={dialog?.kind === "edit" ? dialog.header.header : ""}
        confirmLabel="Save"
        onConfirm={(header) => {
          if (dialog?.kind !== "edit" || header === dialog.header.header) {
            return Promise.resolve(true);
          }
          const old = dialog.header;
          return run(() => send(`/api/headers/${old.id}`, "PATCH", { header }), {
            success: `Changed “${old.header}” to “${header}”.`,
          });
        }}
      />

      <AlertDialog
        open={dialog?.kind === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className={TITLE}>
              Are you sure you want to delete this header?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteMessage(column, dialog?.kind === "delete" ? dialog.header : null)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (dialog?.kind !== "delete") return;
                const target = dialog.header;
                void run(() => send(`/api/headers/${target.id}`, "DELETE"), {
                  success: `Deleted “${target.header}” from ${column.label}.`,
                });
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function deleteMessage(column: ColumnView, header: HeaderView | null): string {
  if (!header) return "";
  const lead = `“${header.header}” will no longer map to “${column.label}”.`;
  if (header.sheetCount === 0) return lead;
  if (column.key === "kitNo") {
    return `${lead} ${plural(header.sheetCount, "sheet")} use it for Kit No. Unless they have another Kit No. header, their next sync will fail and they will keep their current rows.`;
  }
  return `${lead} ${plural(header.sheetCount, "sheet")} use it, and ${column.label} will be empty in them from their next sync.`;
}

/** An alert dialog with one text field, for adding and editing a header. */
function HeaderFormDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  initial: string;
  confirmLabel: string;
  /** Resolves true to close the dialog. */
  onConfirm: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  // Start from the current value each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setValue(initial);
  }

  async function confirm(event?: React.FormEvent) {
    event?.preventDefault();
    const next = value.trim();
    if (!next || busy) return;
    setBusy(true);
    const ok = await onConfirm(next);
    setBusy(false);
    if (ok) onOpenChange(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <form onSubmit={confirm} className="contents">
          <AlertDialogHeader>
            <AlertDialogTitle className={TITLE}>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Header as it appears in the sheet"
          />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <Button type="submit" disabled={busy || !value.trim()}>
              {busy ? "Saving…" : confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function AddColumnDialog({
  open,
  onOpenChange,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: Run;
}) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<ColumnType>("TEXT");
  const [busy, setBusy] = useState(false);

  function reset() {
    setLabel("");
    setType("TEXT");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!label.trim() || busy) return;
    setBusy(true);
    // Equivalent headers are added afterwards, from the column's card.
    const ok = await run(() => send("/api/columns", "POST", { label, type }), {
      success: `Added the ${label.trim()} column.`,
    });
    setBusy(false);
    if (ok) {
      reset();
      onOpenChange(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-xl!">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className={TITLE}>Add a column</DialogTitle>
            <DialogDescription>
              It shows in the table after the existing columns. Add its equivalent
              headers from its card once it is created.
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-2">
            <Input
              autoFocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Column name, e.g. Warranty Expiry"
              className="flex-1"
            />
            <Select value={type} onValueChange={(v) => setType(v as ColumnType)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COLUMN_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {COLUMN_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !label.trim()}>
              {busy ? "Adding…" : "Add column"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
