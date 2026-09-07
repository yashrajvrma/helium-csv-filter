"use client";

import { useEffect, useRef, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, Upload, ChevronLeft, ChevronRight, X } from "lucide-react";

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
import { LABELS, TABLE_COLUMNS, type FieldKey } from "@/lib/columns";

interface Installation {
  id: number;
  kitNo: string;
  [key: string]: string | number | null;
}

interface SearchResponse {
  rows: Installation[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

interface UploadResponse {
  fileName: string;
  parsed: number;
  inserted: number;
  skippedExisting: number;
  skippedNoKit: number;
  duplicateInFile: number;
  missingHeaders: string[];
  unknownHeaders: string[];
}

const PAGE_SIZE = 25;

const DATE_FIELDS = new Set<FieldKey>(["deliveryDate", "installDate"]);

/** Columns with long free text, truncated with the full value on hover. */
const WIDE_FIELDS = new Set<FieldKey>(["address", "remarks", "email"]);

/** Vertical rule between columns. The row itself supplies the horizontal one. */
const CELL_BORDER = "border-r last:border-r-0";

/** Kit No. stays put while the rest of the columns scroll sideways. */
const STICKY_CELL = "sticky left-0 z-10 border-r bg-card group-hover:bg-muted";

/** Render a stored date as DD-MM-YYYY, the same format the sheet uses. */
function formatDate(value: string | number | null): string {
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

async function fetchInstallations(
  query: string,
  page: number,
  signal: AbortSignal,
): Promise<SearchResponse> {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (query) params.set("q", query);

  const res = await fetch("/api/installations?" + params.toString(), {
    signal,
  });
  if (!res.ok) throw new Error("Could not load the records.");
  return res.json() as Promise<SearchResponse>;
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [lastUpload, setLastUpload] = useState<UploadResponse | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const { data, isPending, isPlaceholderData, isError, refetch } = useQuery({
    queryKey: ["installations", debouncedQuery, page],
    queryFn: ({ signal }) => fetchInstallations(debouncedQuery, page, signal),
    // Keeps the previous page on screen while the next one loads, so paging
    // does not flash an empty table.
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (isError) toast.error("Could not load the records. Try again.");
  }, [isError]);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("file", file);

      const res = await fetch("/api/installations/upload", {
        method: "POST",
        body,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "The upload failed.");
      return json as UploadResponse;
    },
    onSuccess: async (json) => {
      setLastUpload(json);
      toast.success(
        json.inserted +
          " rows added, " +
          json.skippedExisting +
          " already in the database.",
      );
      setPage(1);
      // Every cached page is stale once rows land, so drop the lot.
      await queryClient.invalidateQueries({ queryKey: ["installations"] });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
    onSettled: () => {
      if (fileInput.current) fileInput.current.value = "";
    },
  });

  function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLastUpload(null);
    upload.mutate(file);
  }

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = data?.pageCount ?? 1;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Installation Records
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload an installation sheet as CSV, then search across every record.
        </p>
      </header>

      <Card className="mb-6">
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by kit no, name, mobile, city, serial no, status"
              className="pl-9 pr-9"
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

          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFile}
            className="hidden"
          />
          <Button
            onClick={() => fileInput.current?.click()}
            disabled={upload.isPending}
            className="sm:w-auto"
          >
            <Upload className="size-4" />
            {upload.isPending ? "Uploading..." : "Upload CSV"}
          </Button>
        </CardContent>
      </Card>

      {lastUpload ? (
        <Card className="mb-6 border-dashed">
          <CardContent className="space-y-2 text-sm">
            <p className="font-medium">{lastUpload.fileName}</p>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
              <span>
                Added:{" "}
                <span className="font-medium text-foreground">
                  {lastUpload.inserted}
                </span>
              </span>
              <span>
                Already in database:{" "}
                <span className="font-medium text-foreground">
                  {lastUpload.skippedExisting}
                </span>
              </span>
              <span>
                Repeated in file:{" "}
                <span className="font-medium text-foreground">
                  {lastUpload.duplicateInFile}
                </span>
              </span>
              <span>
                Rows without a kit no:{" "}
                <span className="font-medium text-foreground">
                  {lastUpload.skippedNoKit}
                </span>
              </span>
            </div>
            {lastUpload.unknownHeaders.length > 0 ? (
              <p className="text-muted-foreground">
                Columns ignored: {lastUpload.unknownHeaders.join(", ")}
              </p>
            ) : null}
            {lastUpload.missingHeaders.length > 0 ? (
              <p className="text-muted-foreground">
                Columns not in this sheet:{" "}
                {lastUpload.missingHeaders.join(", ")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="overflow-hidden py-0">
        {/* Table brings its own overflow-x-auto container, so this wrapper
            only handles the dimming while the next page loads. */}
        <div
          className={
            "transition-opacity " +
            (isPlaceholderData ? "opacity-60" : "opacity-100")
          }
        >
          <Table className="border-separate border-spacing-0">
            <TableHeader>
              <TableRow className="bg-muted/60">
                {TABLE_COLUMNS.map((key) => (
                  <TableHead
                    key={key}
                    className={
                      "whitespace-nowrap border-b " +
                      (key === "kitNo"
                        ? "sticky left-0 z-20 border-r bg-muted"
                        : CELL_BORDER)
                    }
                  >
                    {LABELS[key]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending
                ? Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      {TABLE_COLUMNS.map((key) => (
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

              {!isPending && isError ? (
                <TableRow>
                  <TableCell
                    colSpan={TABLE_COLUMNS.length}
                    className="h-32 text-center"
                  >
                    <p className="text-muted-foreground">
                      Could not load the records.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => void refetch()}
                    >
                      Try again
                    </Button>
                  </TableCell>
                </TableRow>
              ) : null}

              {!isPending && !isError && rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={TABLE_COLUMNS.length}
                    className="h-32 text-center text-muted-foreground"
                  >
                    {debouncedQuery
                      ? "No records match that search."
                      : "No records yet. Upload a CSV to get started."}
                  </TableCell>
                </TableRow>
              ) : null}

              {!isPending && !isError
                ? rows.map((row) => (
                    <TableRow key={row.id} className="group">
                      {TABLE_COLUMNS.map((key) => {
                        const value = row[key];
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

                        if (DATE_FIELDS.has(key)) {
                          return (
                            <TableCell
                              key={key}
                              className={base + "tabular-nums"}
                            >
                              {formatDate(value)}
                            </TableCell>
                          );
                        }

                        if (key === "status") {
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

                        if (key === "photosUrl") {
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

                        if (WIDE_FIELDS.has(key)) {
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
              : "Showing " + from + " to " + to + " of " + total + " records"}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || isPending}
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
              disabled={page >= pageCount || isPending || isPlaceholderData}
            >
              Next
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </Card>
    </main>
  );
}
