"use client";

import { useEffect, useState } from "react";
import { DateField } from "./ui/date-field";
import { isIsoDate } from "../lib/dates";
import { Button } from "./ui/button";
import { toDateKey } from "./receipts-calendar";

export interface DateRange {
  startDate: string;
  endDate: string;
}

function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - day);
  return d;
}

function monthRangeFor(date: Date, monthOffset = 0): DateRange {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthOffset, 1));
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthOffset + 1, 0));
  return { startDate: toDateKey(start), endDate: toDateKey(end) };
}

function yesterday(): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

const PRESETS: { label: string; range: () => DateRange }[] = [
  { label: "Today", range: () => ({ startDate: toDateKey(new Date()), endDate: toDateKey(new Date()) }) },
  { label: "Yesterday", range: () => ({ startDate: toDateKey(yesterday()), endDate: toDateKey(yesterday()) }) },
  { label: "This Week", range: () => ({ startDate: toDateKey(startOfWeek(new Date())), endDate: toDateKey(new Date()) }) },
  { label: "This Month", range: () => monthRangeFor(new Date()) },
  { label: "Last Month", range: () => monthRangeFor(new Date(), -1) },
];

export interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

/** Shared by every Reports tab — preset buttons (Today/This Week/This Month/Last Month) plus explicit From/To fields for a custom range. */
export function DateRangePicker({ value, onChange }: DateRangePickerProps) {
  // what is typed in the boxes; the range only changes once a complete, valid date is entered
  const [from, setFrom] = useState(value.startDate);
  const [to, setTo] = useState(value.endDate);
  useEffect(() => setFrom(value.startDate), [value.startDate]);
  useEffect(() => setTo(value.endDate), [value.endDate]);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex gap-2">
        {PRESETS.map((preset) => (
          <Button key={preset.label} variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => onChange(preset.range())}>
            {preset.label}
          </Button>
        ))}
      </div>
      <DateField label="From" testId="range-from" value={from} onChange={(v) => { setFrom(v); if (isIsoDate(v)) onChange({ ...value, startDate: v }); }} />
      <DateField label="To" testId="range-to" value={to} onChange={(v) => { setTo(v); if (isIsoDate(v)) onChange({ ...value, endDate: v }); }} />
    </div>
  );
}
