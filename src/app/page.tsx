"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  MapPin,
  Store,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SheetManager, timeAgo, type Sheet } from "@/components/sheet-manager";
import { SyncAllButton } from "@/components/sync-all-button";
import { ValueFilter } from "@/components/value-filter";
import { DateRangeFilter } from "@/components/date-range-filter";
import { ExportDialog } from "@/components/export-dialog";
import { DEFAULT_COLUMNS, type ColumnInfo } from "@/lib/columns";
import { ColumnsDrawer, columnsQueryOptions } from "@/components/columns-drawer";
import { SOURCES, sourceOfSheet, type Source } from "@/lib/source";
import type { Filters } from "@/lib/search";
import type {
  FilterOption,
  FilterOptions,
} from "@/app/api/filter-options/route";

type Cell = string | number | null;

interface Row {
  id: number;
  kitNo: string;
  sheetName: string;
  sheetUrl: string;
  /** Values of columns added from the Columns page, keyed by column key. */
  extra: Record<string, string | number> | null;
  [key: string]: unknown;
}

/** A row's value for one column: a typed field for built-ins, extra otherwise. */
function cellOf(row: Row, column: ColumnInfo): Cell {
  const value = column.builtIn ? row[column.key] : row.extra?.[column.key];
  return (value ?? null) as Cell;
}

interface RowsResponse {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const PAGE_SIZE = 50;

/** Columns with long free text, truncated with the full value on hover. */
const WIDE_FIELDS = new Set<string>(["address", "remarks", "email"]);

/** Vertical rule between columns. The row itself supplies the horizontal one. */
const CELL_BORDER = "border-r last:border-r-0";

/** Kit No. stays put while the rest of the columns scroll sideways. */
const STICKY_CELL = "sticky left-0 z-10 border-r bg-card group-hover:bg-muted";

/** Render a stored date as DD-MM-YYYY, the same format the sheet uses. */
function formatDate(value: Cell): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  return dd + "-" + mm + "-" + date.getUTCFullYear();
}

function statusVariant(status: string): "default" | "secondary" | "outline" {
  const s = status.toLowerCase();
  if (s.includes("done") || s.includes("complete")) return "default";
  if (s.includes("pending") || s.includes("open")) return "outline";
  return "secondary";
}

function sheetParams(selected: string[]): string {
  return selected.length > 0 ? "&sheetId=" + selected.join(",") : "";
}

/** Every filter open. Kept here so the page does not bundle the search module. */
const NO_FILTERS: Filters = {
  city: null,
  status: null,
  delivery: { from: null, to: null },
  install: { from: null, to: null },
};

function filterParams(filters: Filters): string {
  const params: [string, string | null][] = [
    ["city", filters.city],
    ["status", filters.status],
    ["deliveryFrom", filters.delivery.from],
    ["deliveryTo", filters.delivery.to],
    ["installFrom", filters.install.from],
    ["installTo", filters.install.to],
  ];
  return params
    .filter(([, value]) => value)
    .map(([key, value]) => "&" + key + "=" + encodeURIComponent(value!))
    .join("");
}

/** Whether a picked value is still among the options, ignoring case. */
function hasOption(options: FilterOption[], value: string): boolean {
  return options.some((o) => o.name.toLowerCase() === value.toLowerCase());
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);

  /**
   * null means the user has not touched the picker yet, in which case every
   * sheet is in scope. Once they do, this is the literal set of sheets to
   * search, and an empty array genuinely means none, so the table clears.
   */
  const [selectedState, setSelectedState] = useState<string[] | null>(null);

  /** The city, status and date pickers. null means every value. */
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);

  /** D2C, Amazon... read from each sheet's tab name. null means every sheet. */
  const [source, setSource] = useState<Source | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  /** Changing which sheets are in scope invalidates the current page number. */
  function selectSheets(ids: string[]) {
    setSelectedState(ids);
    // Ticking a sheet from another channel means the selection is no longer
    // one source, so the dropdown stops claiming it is. Unticking some of the
    // source's own sheets keeps it.
    if (source && ids.some((id) => sourceById.get(id) !== source)) {
      setSource(null);
    }
    setPage(1);
  }

  /**
   * A source is a shortcut for the sheet picker: it ticks exactly that
   * channel's sheets, so the picker always shows what is being searched.
   * Clearing it goes back to every sheet.
   */
  function selectSource(next: string | null) {
    const picked = next as Source | null;
    setSource(picked);
    setSelectedState(
      picked
        ? sheets.filter((s) => sourceById.get(s.id) === picked).map((s) => s.id)
        : null,
    );
    setPage(1);
  }

  function selectFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }

  const sheetsQuery = useQuery({
    queryKey: ["sheets"],
    queryFn: async (): Promise<{ sheets: Sheet[] }> => {
      const res = await fetch("/api/sheets");
      if (!res.ok) throw new Error("Could not load the sheet list.");
      return res.json();
    },
    // Statuses and errors change from other tabs and from Sync all, so pick
    // them up on coming back to the tab. The app default is off.
    refetchOnWindowFocus: true,
  });

  const sheets = sheetsQuery.data?.sheets ?? [];

  // Labels and added columns come from the Columns page. The built-ins with
  // their default labels stand in until the list arrives.
  const columnsQuery = useQuery(columnsQueryOptions);
  const columns: ColumnInfo[] = columnsQuery.data?.columns ?? DEFAULT_COLUMNS;

  // Derived rather than synced through an effect, so a sheet added later is
  // picked up automatically while the picker was never touched.
  const selected = selectedState ?? sheets.map((s) => s.id);
  const nothingSelected = sheets.length > 0 && selected.length === 0;

  const sourceById = new Map(sheets.map((s) => [s.id, sourceOfSheet(s.name)]));

  // Row counts per source across every sheet, not just the ticked ones, so
  // switching from one source to another always shows the real numbers.
  const sourceOptions = SOURCES.map((name) => ({
    name,
    count: sheets
      .filter((s) => sourceById.get(s.id) === name)
      .reduce((sum, s) => sum + s.rowCount, 0),
  }));

  const optionsQuery = useQuery({
    queryKey: ["filter-options", selected],
    queryFn: async ({ signal }): Promise<FilterOptions> => {
      const res = await fetch(
        "/api/filter-options?" + sheetParams(selected).slice(1),
        { signal },
      );
      if (!res.ok) throw new Error("Could not load the filters.");
      return res.json();
    },
    placeholderData: keepPreviousData,
    enabled: selected.length > 0,
  });

  const cities = nothingSelected ? [] : (optionsQuery.data?.cities ?? []);
  const statuses = nothingSelected ? [] : (optionsQuery.data?.statuses ?? []);
  const optionsLoading = optionsQuery.isPending && selected.length > 0;

  // A value picked earlier may not be in the sheets selected now. Drop it
  // rather than leave an empty table with no obvious reason. Done while
  // rendering, React's pattern for adjusting state when its inputs change.
  if (optionsQuery.isSuccess && !optionsQuery.isPlaceholderData) {
    const staleCity = filters.city && !hasOption(cities, filters.city);
    const staleStatus = filters.status && !hasOption(statuses, filters.status);
    if (staleCity || staleStatus) {
      setFilters({
        ...filters,
        city: staleCity ? null : filters.city,
        status: staleStatus ? null : filters.status,
      });
    }
  }

  const rowsQuery = useQuery({
    queryKey: ["rows", debouncedQuery, selected, filters, page],
    queryFn: async ({ signal }): Promise<RowsResponse> => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (debouncedQuery) params.set("q", debouncedQuery);

      const res = await fetch(
        "/api/rows?" + params.toString() + sheetParams(selected) + filterParams(filters),
        { signal },
      );
      if (!res.ok) throw new Error("Could not load the records.");
      return res.json();
    },
    placeholderData: keepPreviousData,
    // With no sheets in scope there is nothing to ask for, so the table clears
    // rather than quietly falling back to searching everything.
    enabled: selected.length > 0,
  });

  useEffect(() => {
    if (rowsQuery.isError) toast.error("Could not load the records. Try again.");
  }, [rowsQuery.isError]);

  const data = nothingSelected ? undefined : rowsQuery.data;
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = data?.pageCount ?? 1;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  const loading = selected.length > 0 && rowsQuery.isPending;
  const noSheets = !sheetsQuery.isPending && sheets.length === 0;

  // Oldest sync across the sheets being searched, so the footer is honest
  // about the staleness of everything on screen rather than the freshest bit.
  const inScope = sheets.filter((s) => selected.includes(s.id));
  const oldestSync = inScope
    .map((s) => s.lastSyncedAt)
    .filter((v): v is string => Boolean(v))
    .sort()[0] ?? null;

  const filtering = Boolean(
    source ||
      filters.city ||
      filters.status ||
      filters.delivery.from ||
      filters.install.from,
  );

  const exportQuery =
    "q=" +
    encodeURIComponent(debouncedQuery) +
    sheetParams(selected) +
    filterParams(filters);

  // Export sends whatever the current search and selection produce, so with
  // nothing to produce there is nothing to download.
  const canExport = total > 0 && !loading;

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Installation Records
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Add a Google Sheets link once, then search it. Hit refresh to pull
            the latest from the sheet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ColumnsDrawer />
          <SyncAllButton disabled={noSheets} />
        </div>
      </header>

      <Card className="mb-6">
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <SheetManager
              sheets={sheets}
              selected={selected}
              onSelectedChange={selectSheets}
            />

            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by kit no, name, mobile, city, serial no, status"
                className="pl-9 pr-9"
                disabled={noSheets}
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>

            <ExportDialog query={exportQuery} disabled={!canExport} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ValueFilter
              options={sourceOptions}
              value={source}
              onChange={selectSource}
              noun={{ one: "source", many: "sources" }}
              icon={Store}
              // Until the sheet list arrives there is nothing to tick, and a
              // pick made then would select no sheets at all.
              loading={sheetsQuery.isPending}
              disabled={noSheets}
            />

            <ValueFilter
              options={cities}
              value={filters.city}
              onChange={(value) => selectFilter("city", value)}
              noun={{ one: "city", many: "cities" }}
              icon={MapPin}
              loading={optionsLoading}
              disabled={noSheets || nothingSelected}
            />

            <ValueFilter
              options={statuses}
              value={filters.status}
              onChange={(value) => selectFilter("status", value)}
              noun={{ one: "status", many: "statuses" }}
              icon={CircleDot}
              loading={optionsLoading}
              disabled={noSheets || nothingSelected}
            />

            <DateRangeFilter
              label="Delivery date"
              value={filters.delivery}
              onChange={(range) => selectFilter("delivery", range)}
              disabled={noSheets || nothingSelected}
            />

            <DateRangeFilter
              label="Install date"
              value={filters.install}
              onChange={(range) => selectFilter("install", range)}
              disabled={noSheets || nothingSelected}
            />

            {filtering ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFilters(NO_FILTERS);
                  if (source) selectSource(null);
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {noSheets ? (
        <Card>
          <CardContent className="py-16 text-center">
            <p className="text-sm font-medium">No sheets added yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Open the sheet picker above and paste a Google Sheets link. The
              sheet needs to be shared as &quot;Anyone with the link&quot; so it
              can be read.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          {/* Table brings its own overflow-x-auto container, so this wrapper
              only handles the dimming while the next page loads. */}
          <div
            className={
              "transition-opacity " +
              (rowsQuery.isPlaceholderData ? "opacity-60" : "opacity-100")
            }
          >
            <Table className="border-separate border-spacing-0">
              <TableHeader>
                <TableRow className="bg-muted/60">
                  {columns.map((column) => (
                    <TableHead
                      key={column.key}
                      className={
                        "whitespace-nowrap border-b " +
                        (column.key === "kitNo"
                          ? "sticky left-0 z-20 border-r bg-muted"
                          : CELL_BORDER)
                      }
                    >
                      {column.label}
                    </TableHead>
                  ))}
                  <TableHead className="whitespace-nowrap border-b">
                    Sheet
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading
                  ? Array.from({ length: 8 }).map((_, i) => (
                      <TableRow key={i}>
                        {[...columns.map((c) => c.key), "sheet"].map((key) => (
                          <TableCell
                            key={key}
                            className={"border-b " + CELL_BORDER}
                          >
                            <Skeleton className="h-4 w-20" />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : null}

                {!loading && rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length + 1}
                      className="h-32 text-center text-muted-foreground"
                    >
                      {nothingSelected
                        ? "No sheets selected. Pick at least one from the list above."
                        : debouncedQuery || filtering
                          ? "No records match that search."
                          : "This sheet has no rows."}
                    </TableCell>
                  </TableRow>
                ) : null}

                {!loading
                  ? rows.map((row) => (
                      <TableRow key={row.id} className="group">
                        {columns.map((column) => {
                          const key = column.key;
                          const value = cellOf(row, column);
                          const base = "border-b " + CELL_BORDER + " ";

                          if (key === "kitNo") {
                            return (
                              <TableCell
                                key={key}
                                className={"font-medium border-b " + STICKY_CELL}
                              >
                                {row.kitNo}
                              </TableCell>
                            );
                          }

                          if (column.type === "DATE") {
                            return (
                              <TableCell
                                key={key}
                                className={base + "tabular-nums"}
                              >
                                {formatDate(value)}
                              </TableCell>
                            );
                          }

                          if (column.builtIn && key === "status") {
                            return (
                              <TableCell key={key} className={base}>
                                {value ? (
                                  <Badge variant={statusVariant(String(value))}>
                                    {value}
                                  </Badge>
                                ) : null}
                              </TableCell>
                            );
                          }

                          if (column.builtIn && key === "photosUrl") {
                            return (
                              <TableCell key={key} className={base}>
                                {value ? (
                                  <a
                                    href={String(value)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-primary underline underline-offset-2"
                                  >
                                    Open
                                  </a>
                                ) : null}
                              </TableCell>
                            );
                          }

                          // Added text columns can hold anything, so they
                          // truncate like the long built-in ones.
                          if (
                            WIDE_FIELDS.has(key) ||
                            (!column.builtIn && column.type === "TEXT")
                          ) {
                            return (
                              <TableCell
                                key={key}
                                className={base + "max-w-64 truncate"}
                                title={value ? String(value) : undefined}
                              >
                                {value ?? ""}
                              </TableCell>
                            );
                          }

                          return (
                            <TableCell key={key} className={base}>
                              {value ?? ""}
                            </TableCell>
                          );
                        })}
                        <TableCell className="border-b text-muted-foreground">
                          <a
                            href={row.sheetUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="Open this tab in Google Sheets"
                            className="hover:text-foreground hover:underline underline-offset-2"
                          >
                            {row.sheetName}
                          </a>
                        </TableCell>
                      </TableRow>
                    ))
                  : null}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {total === 0
                ? "0 records"
                : "Showing " + from + " to " + to + " of " + total.toLocaleString() + " records"}
              <span className="ml-2 opacity-70">
                (synced {timeAgo(oldestSync)})
              </span>
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
              >
                <ChevronLeft className="size-4" />
                Previous
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">
                Page {page} of {pageCount}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                disabled={
                  page >= pageCount || loading || rowsQuery.isPlaceholderData
                }
              >
                Next
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </main>
  );
}
// push to vercel