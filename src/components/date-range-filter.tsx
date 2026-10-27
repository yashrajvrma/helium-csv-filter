"use client";

import { format, parseISO } from "date-fns";
import { CalendarIcon, X } from "lucide-react";
import { type DateRange } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { DayRange } from "@/lib/search";

interface Props {
  /** Shown on the button while no range is picked, "Delivery date". */
  label: string;
  value: DayRange;
  onChange: (range: DayRange) => void;
  disabled?: boolean;
}

/** Days travel as YYYY-MM-DD, read and written in local time like the calendar. */
const DAY = "yyyy-MM-dd";

/** shadcn's range date picker, with the range kept as plain days. */
export function DateRangeFilter({ label, value, onChange, disabled }: Props) {
  const selected: DateRange | undefined = value.from
    ? {
        from: parseISO(value.from),
        to: value.to ? parseISO(value.to) : undefined,
      }
    : undefined;

  function select(range: DateRange | undefined) {
    // One click picks a start only. Treat that as a single day until the
    // second click sets the end.
    onChange({
      from: range?.from ? format(range.from, DAY) : null,
      to: range?.to
        ? format(range.to, DAY)
        : range?.from
          ? format(range.from, DAY)
          : null,
    });
  }

  const text = selected?.from
    ? selected.to && value.to !== value.from
      ? `${format(selected.from, "LLL dd, y")} - ${format(selected.to, "LLL dd, y")}`
      : format(selected.from, "LLL dd, y")
    : null;

  return (
    <div className="flex items-center gap-1">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="justify-start px-2.5 font-normal"
            title={text ? `${label}: ${text}` : label}
            disabled={disabled}
          >
            <CalendarIcon />
            {text ?? <span className="text-muted-foreground">{label}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            defaultMonth={selected?.from}
            selected={selected}
            onSelect={select}
            numberOfMonths={2}
          />
        </PopoverContent>
      </Popover>

      {value.from ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onChange({ from: null, to: null })}
          aria-label={`Clear ${label.toLowerCase()} filter`}
          title={`Clear ${label.toLowerCase()} filter`}
        >
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}
