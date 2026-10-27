"use client";

import { useRef, useState } from "react";
import { Check, ChevronsUpDown, Search, X, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { FilterOption } from "@/app/api/filter-options/route";

interface Props {
  options: FilterOption[];
  /** The picked value, or null for every value. */
  value: string | null;
  onChange: (value: string | null) => void;
  /** What one value is called, "city", and many, "cities". */
  noun: { one: string; many: string };
  icon: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
}

/** One value at a time, picked from the values actually in the selected sheets. */
export function ValueFilter({
  options,
  value,
  onChange,
  noun,
  icon: Icon,
  loading,
  disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);

  /** Opening fresh shows every value again, rather than a leftover search. */
  function openPicker(next: boolean) {
    setOpen(next);
    if (!next) setFilter("");
  }

  function pick(next: string | null) {
    onChange(next);
    openPicker(false);
  }

  const term = filter.trim().toLowerCase();
  const visible = term
    ? options.filter((o) => o.name.toLowerCase().includes(term))
    : options;

  const empty = !loading && options.length === 0 && !value;
  const label =
    value ??
    (loading
      ? `Loading ${noun.many}...`
      : empty
        ? `No ${noun.many}`
        : `All ${noun.many}`);

  return (
    <div className="flex items-center gap-1">
      <Popover open={open} onOpenChange={openPicker}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="justify-between sm:w-52"
            title={label}
            disabled={disabled || empty}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon className="size-4 shrink-0 opacity-50" />
              <span className="truncate">{label}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-72 max-w-[calc(100vw-2rem)] p-0"
          // Land in the search box, so typing filters straight away.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            filterRef.current?.focus();
          }}
        >
          <div className="relative border-b">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={filterRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Find a ${noun.one}`}
              aria-label={`Find a ${noun.one}`}
              className="h-9 w-full bg-transparent pl-9 pr-9 text-sm outline-none placeholder:text-muted-foreground"
            />
            {filter ? (
              <button
                type="button"
                onClick={() => {
                  setFilter("");
                  filterRef.current?.focus();
                }}
                aria-label={`Clear ${noun.one} search`}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>

          <div className="max-h-80 overflow-y-auto p-1">
            {!term ? (
              <Option
                name={`All ${noun.many}`}
                active={value === null}
                onSelect={() => pick(null)}
              />
            ) : null}

            {term && visible.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                No {noun.many} match &quot;{filter.trim()}&quot;.
              </p>
            ) : null}

            {visible.map((option) => (
              <Option
                key={option.name}
                name={option.name}
                count={option.count}
                active={value?.toLowerCase() === option.name.toLowerCase()}
                onSelect={() => pick(option.name)}
              />
            ))}
          </div>
        </PopoverContent>
      </Popover>

      {value ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onChange(null)}
          aria-label={`Clear ${noun.one} filter`}
          title={`Clear ${noun.one} filter`}
        >
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

function Option({
  name,
  count,
  active,
  onSelect,
}: {
  name: string;
  count?: number;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
    >
      <Check className={"size-4 shrink-0 " + (active ? "opacity-100" : "opacity-0")} />
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      {count !== undefined ? (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {count.toLocaleString()}
        </span>
      ) : null}
    </button>
  );
}
