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
  hint?: string | null | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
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

export interface DateTimeFieldProps {
  label: string;
  /** "YYYY-MM-DDTHH:MM" local time (same format as <input type="datetime-local">) */
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  testId?: string | undefined;
}

/**
 * Date (DD / MM / YYYY boxes) + time (HH : MM boxes and AM / PM), English digits only.
 * onChange receives "YYYY-MM-DDTHH:MM" (24-hour), "" when everything is empty, or "invalid".
 */
export function DateTimeField({ label, value, onChange, required = false, testId }: DateTimeFieldProps) {
  const parse = (v: string) => {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
    if (!m) return { date: "", hh: "", mm: "", pm: false };
    const h = Number(m[2]);
    return { date: m[1] ?? "", hh: String(h % 12 || 12).padStart(2, "0"), mm: m[3] ?? "", pm: h >= 12 };
  };
  const [state, setState] = useState(() => parse(value));
  const lastEmitted = useRef<string>(value);
  const id = (testId ?? label).replace(/\s+/g, "-").toLowerCase();

  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      setState(parse(value));
    }
  }, [value]);

  function update(next: { date: string; hh: string; mm: string; pm: boolean }) {
    setState(next);
    let out: string;
    if ((next.date === "" || next.date === INVALID_DATE) && !next.hh && !next.mm) out = next.date === INVALID_DATE ? INVALID_DATE : "";
    else {
      const h12 = Number(next.hh), min = Number(next.mm);
      const okTime = next.hh !== "" && next.mm !== "" && h12 >= 1 && h12 <= 12 && min >= 0 && min <= 59;
      out = isIsoDate(next.date) && okTime
        ? `${next.date}T${String((h12 % 12) + (next.pm ? 12 : 0)).padStart(2, "0")}:${String(min).padStart(2, "0")}`
        : INVALID_DATE;
    }
    lastEmitted.current = out;
    onChange(out);
  }

  const badTime = state.hh !== "" && state.mm !== "" && !(Number(state.hh) >= 1 && Number(state.hh) <= 12 && Number(state.mm) <= 59);
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <DateField label={label} value={state.date} required={required} onChange={(d) => update({ ...state, date: d })} testId={testId ? `${testId}-date` : undefined} />
      <div className="flex flex-wrap items-center gap-1.5" dir="ltr" role="group" aria-label={`${label} time`} id={`${id}-time`}>
        <span className="mr-1 text-xs text-muted">Time</span>
        <input aria-label={`${label} hour`} placeholder="HH" inputMode="numeric" maxLength={2} className={`${BOX} w-14`} value={state.hh}
          onChange={(e) => update({ ...state, hh: toEnglishDigits(e.target.value).slice(0, 2) })} />
        <span className="text-muted">:</span>
        <input aria-label={`${label} minute`} placeholder="MM" inputMode="numeric" maxLength={2} className={`${BOX} w-14`} value={state.mm}
          onChange={(e) => update({ ...state, mm: toEnglishDigits(e.target.value).slice(0, 2) })} />
        {(["AM", "PM"] as const).map((p) => (
          <button key={p} type="button" aria-pressed={state.pm === (p === "PM")}
            className={`rounded-pill border px-3 py-1.5 text-xs ${state.pm === (p === "PM") ? "border-gold text-gold" : "border-white/10 text-muted"}`}
            onClick={() => update({ ...state, pm: p === "PM" })}>
            {p}
          </button>
        ))}
      </div>
      {badTime ? <span className="text-xs text-red-400">Enter a time between 01:00 and 12:59.</span> : null}
    </div>
  );
}
