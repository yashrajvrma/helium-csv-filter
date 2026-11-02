"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, Files } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Format = "csv" | "xlsx";

interface Props {
  /** The current search, sheets and filters as a query string, no leading "?". */
  query: string;
  disabled?: boolean;
}

const OPTIONS: {
  format: Format;
  icon: typeof Download;
  title: string;
  detail: string;
}[] = [
  {
    format: "csv",
    icon: FileSpreadsheet,
    title: "Single file (.csv)",
    detail: "Data from all selected sheets, exported into a single CSV file.",
  },
  {
    format: "xlsx",
    icon: Files,
    title: "Tab per sheet (.xlsx)",
    detail:
      "One Excel file per spreadsheet, with each sheet's data in its own tab (D2C, Amazon, Flipkart, Repair...).",
  },
];

/** Export button and the choice between one CSV and a workbook per spreadsheet. */
export function ExportDialog({ query, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<Format>("csv");

  const href =
    (format === "csv" ? "/api/rows/export?" : "/api/rows/export/xlsx?") + query;

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        <Download className="size-4" />
        Export
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-bold text-lg">
              Export records
            </DialogTitle>
            {/* <DialogDescription>
              Exports the rows matching your current search, sheets and filters.
            </DialogDescription> */}
          </DialogHeader>

          <div
            role="radiogroup"
            aria-label="Export format"
            className="space-y-2"
          >
            {OPTIONS.map((option) => {
              const active = format === option.format;
              const Icon = option.icon;
              return (
                <button
                  key={option.format}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setFormat(option.format)}
                  className={
                    "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors " +
                    (active ? "border-primary bg-primary/5" : "hover:bg-muted")
                  }
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {option.title}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {option.detail}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button asChild>
              <a href={href} download onClick={() => setOpen(false)}>
                <Download className="size-4" />
                Download
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
