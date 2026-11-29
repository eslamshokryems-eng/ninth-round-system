"use client";

import { useEffect, useRef, useState } from "react";
import { formatLongDate, isIsoDate, toEnglishDigits } from "../../lib/dates";

/**
 * Date input as three boxes: Day / Month / Year (dd/mm/yyyy, English digits only), so staff always know which part
 * goes where, on every phone and browser. Value in/out is "YYYY-MM-DD".
 *
 * onChange receives: a valid "YYYY-MM-DD"; "" when all three boxes are empty; "invalid" when incomplete or impossible
 * (e.g. 30/02/2026). Callers block saving on "invalid" (and on "" when the date is required).
 */
export const INVALID_DATE = "invalid";

export interface DateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  /** one-tap buttons, e.g. [{ label: "Today", value: todayIso() }] */
  quickPicks?: { label: string; value: string }[];
  /** extra text after the readable date, e.g. "→ ends Thursday 04 Feb 2027" */
  hint?: string | null;
  disabled?: boolean;
  testId?: string;
}

const BOX = "rounded-lg border border-white/10 bg-black/30 px-2 py-2.5 text-center text-sm text-ink placeholder:text-muted focus:border-gold focus:outline-none disabled:opacity-50";

function split(iso: string): [string, string, string] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? [m[3] ?? "", m[2] ?? "", m[1] ?? ""] : ["", "", ""];
}

export function DateField({ label, value, onChange, required = false, quickPicks = [], hint, disabled, testId }: DateFieldProps) {
  const [[day, month, year], setParts] = useState<[string, string, string]>(() => split(value));
  const lastEmitted = useRef<string>(value);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const id = (testId ?? label).replace(/\s+/g, "-").toLowerCase();

  // follow outside changes (quick buttons, form reset) but never overwrite what the user is typing
  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      setParts(split(value));
    }
  }, [value]);

  function update(d: string, m: string, y: string) {
    setParts([d, m, y]);
    let next: string;
    if (!d && !m && !y) next = "";
    else {
      const iso = `${y.padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
      next = y.length === 4 && d && m && isIsoDate(iso) ? iso : INVALID_DATE;
    }
    lastEmitted.current = next;
    onChange(next);
  }

  const complete = day && month && year.length === 4;
  const iso = complete ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
  const valid = complete && isIsoDate(iso);
  const showError = (complete && !valid) || (required && !day && !month && !year);

  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <span className="text-xs font-medium text-muted" id={`${id}-label`}>
        {label} <span className="font-normal">(dd/mm/yyyy)</span>
      </span>
      <div className="flex flex-wrap items-center gap-1.5" dir="ltr" role="group" aria-labelledby={`${id}-label`}>
        <input
          aria-label={`${label} day`} placeholder="DD" inputMode="numeric" autoComplete="off" maxLength={2} disabled={disabled}
          className={`${BOX} w-14`} value={day}
          onChange={(e) => {
            const d = toEnglishDigits(e.target.value).slice(0, 2);
            update(d, month, year);
            if (d.length === 2 || Number(d) > 3) monthRef.current?.focus();
          }}
        />
        <span className="text-muted">/</span>
        <input
          ref={monthRef} aria-label={`${label} month`} placeholder="MM" inputMode="numeric" autoComplete="off" maxLength={2} disabled={disabled}
          className={`${BOX} w-14`} value={month}
          onChange={(e) => {
            const m = toEnglishDigits(e.target.value).slice(0, 2);
            update(day, m, year);
            if (m.length === 2 || Number(m) > 1) yearRef.current?.focus();
          }}
        />
        <span className="text-muted">/</span>
        <input
          ref={yearRef} aria-label={`${label} year`} placeholder="YYYY" inputMode="numeric" autoComplete="off" maxLength={4} disabled={disabled}
          className={`${BOX} w-20`} value={year}
          onChange={(e) => update(day, month, toEnglishDigits(e.target.value).slice(0, 4))}
        />
        {quickPicks.map((pick) => (
          <button
            key={pick.label} type="button" disabled={disabled}
            className="rounded-pill border border-white/10 px-3 py-1.5 text-xs text-muted hover:border-gold hover:text-gold disabled:opacity-50"
            onClick={() => { lastEmitted.current = pick.value; setParts(split(pick.value)); onChange(pick.value); }}
          >
            {pick.label}
          </button>
        ))}
      </div>
      {valid ? (
        <span className="text-xs text-gold" data-testid={testId ? `${testId}-readable` : undefined}>
          {formatLongDate(iso)}{hint ? ` ${hint}` : ""}
        </span>
      ) : showError ? (
        <span className="text-xs text-red-400">{complete ? "This date does not exist." : "Enter day, month and year."}</span>
      ) : null}
    </div>
  );
}
