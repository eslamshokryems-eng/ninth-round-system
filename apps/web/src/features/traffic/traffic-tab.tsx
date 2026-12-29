"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  GYM_WEEKDAYS,
  groupByDay,
  gymWeek,
  heatmapGrid,
  shiftDays,
  type CheckInStats,
  type CheckInTimelineEntry,
  type ProgramType,
} from "@9thround/reception";
import { useAuthStore } from "../auth/store";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { exportToExcel } from "../../lib/export-xlsx";
import { cairoTodayIso, formatDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { SelectField } from "../../components/ui/select-field";
import { StatCard } from "../../components/ui/stat-card";
import { Tabs } from "../../components/ui/tabs";
import { DateRangePicker, type DateRange } from "../../components/date-range-picker";

const PROGRAMS: { value: ProgramType; label: string }[] = [
  { value: "ninth_round", label: "9th Round" },
  { value: "boxing", label: "Boxing" },
  { value: "kickboxing", label: "Kickboxing" },
  { value: "mma", label: "MMA" },
];
const programLabel = (p: ProgramType | null) => PROGRAMS.find((x) => x.value === p)?.label ?? "—";
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * Traffic: when the gym is full or empty, from check_in_stats() / check_in_timeline() (Cairo days and hours).
 * Branch manager: own branch, any range up to a year. Super admin: any branch (branch switch). Reception: this week only.
 */
export function TrafficTab() {
  const role = useAuthStore((state) => state.role);
  const ownBranchId = useAuthStore((state) => state.branchId);
  const isReception = role === "reception";
  const today = cairoTodayIso();
  const thisWeek = gymWeek(today);

  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [branchId, setBranchId] = useState<string | null>(ownBranchId);
  const [range, setRange] = useState<DateRange>(() =>
    isReception ? { startDate: thisWeek.start, endDate: thisWeek.end } : { startDate: shiftDays(today, -29), endDate: today },
  );
  const [program, setProgram] = useState<ProgramType | "">("");
  const [stats, setStats] = useState<CheckInStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [cell, setCell] = useState<{ weekday: number; hour: number } | null>(null);
  const [cellPeople, setCellPeople] = useState<CheckInTimelineEntry[]>([]);

  const [weekStart, setWeekStart] = useState(thisWeek.start);
  const [kind, setKind] = useState<"member" | "guest">("member");
  const [timeline, setTimeline] = useState<CheckInTimelineEntry[]>([]);

  useEffect(() => {
    if (role !== "super_admin") return;
    void getReceptionModule().expenses.listBranches().then((r) => {
      if (!r.isOk) return;
      setBranches(r.value);
      setBranchId((current) => current ?? r.value[0]?.id ?? null);
    });
  }, [role]);

  const query = useMemo(
    () => ({ branchId: role === "super_admin" ? branchId : null, from: range.startDate, to: range.endDate, programType: program || null }),
    [role, branchId, range, program],
  );
  const ready = role !== "super_admin" || branchId !== null;

  const load = useCallback(async () => {
    if (!ready) return;
    setIsLoading(true);
    setError(null);
    const result = await getReceptionModule().checkInAnalytics.stats(query);
    setIsLoading(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return;
    }
    setStats(result.value);
  }, [query, ready]);

  useEffect(() => {
    void load();
    setCell(null);
  }, [load]);

  useEffect(() => {
    if (!ready || !cell) return;
    void getReceptionModule()
      .checkInAnalytics.timeline({ ...query, weekday: cell.weekday, hour: cell.hour })
      .then((r) => setCellPeople(r.isOk ? r.value : []));
  }, [cell, query, ready]);

  const week = gymWeek(weekStart);
  useEffect(() => {
    if (!ready) return;
    void getReceptionModule()
      .checkInAnalytics.timeline({ ...query, from: week.start, to: week.end, kind })
      .then((r) => setTimeline(r.isOk ? r.value : []));
  }, [query, week.start, week.end, kind, ready]);

  const heat = useMemo(() => heatmapGrid(stats?.heatmap ?? []), [stats]);
  const byDay = useMemo(() => groupByDay(timeline), [timeline]);

  async function handleExport() {
    if (!stats) return;
    const rows = await getReceptionModule().checkInAnalytics.timeline(query);
    exportToExcel(`traffic-${range.startDate}-to-${range.endDate}.xlsx`, [
      { name: "By day", rows: stats.days.map((d) => ({ Day: d.day, Members: d.members, Guests: d.guests, Total: d.members + d.guests })) },
      {
        name: "By hour",
        rows: GYM_WEEKDAYS.map((label, w) => ({
          Day: label,
          ...Object.fromEntries(heat.hours.map((h) => [hourLabel(h), heat.grid[w]?.[h] ?? 0])),
        })),
      },
      {
        name: "Check-ins",
        rows: (rows.isOk ? rows.value : []).map((r) => ({
          Day: r.cairoDay,
          Time: r.cairoTime,
          Type: r.kind === "member" ? "Member" : "Guest",
          Name: r.personName,
          Program: programLabel(r.programType),
          "Checked in by": r.checkedInByName ?? "",
        })),
      },
    ]);
  }

  const canGoBack = !isReception || week.start > thisWeek.start;
  const canGoForward = week.start < thisWeek.start;

  return (
    <div className="space-y-6" data-testid="traffic-tab">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          {isReception ? (
            <p className="pb-2 text-sm text-muted">
              This week: {formatDate(thisWeek.start)} → {formatDate(thisWeek.end)}
            </p>
          ) : (
            <DateRangePicker value={range} onChange={setRange} />
          )}
          {role === "super_admin" ? (
            <SelectField label="Branch" value={branchId ?? ""} onChange={(e) => setBranchId(e.target.value || null)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <SelectField label="Program" value={program} onChange={(e) => setProgram(e.target.value as ProgramType | "")}>
            <option value="">All programs</option>
            {PROGRAMS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </SelectField>
        </div>
        <Button variant="secondary" onClick={() => void handleExport()} disabled={!stats || stats.total === 0}>
          Export to Excel
        </Button>
      </div>

      {isLoading ? (
        <p className="text-muted">Loading…</p>
      ) : error ? (
        <p className="text-danger">{error}</p>
      ) : stats ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Busiest day"
              value={stats.busiestDay ? `${stats.busiestDay.count} · ${formatDate(stats.busiestDay.day)}` : "—"}
            />
            <StatCard label="Daily average" value={stats.dailyAverage} />
            <StatCard
              label="Quietest day"
              value={stats.quietestDay ? `${stats.quietestDay.count} · ${formatDate(stats.quietestDay.day)}` : "—"}
            />
          </div>
          <p className="text-sm text-muted">
            {stats.members.toLocaleString()} member check-ins from {stats.uniqueMembers.toLocaleString()} members
            {program ? "" : `, ${stats.guests.toLocaleString()} guest visits`}.
          </p>

          <Card className="overflow-x-auto">
            <h2 className="mb-3 text-sm font-semibold text-ink">By day and hour</h2>
            <table className="border-separate border-spacing-0.5 text-xs" data-testid="traffic-heatmap">
              <thead>
                <tr>
                  <th />
                  {heat.hours.map((h) => (
                    <th key={h} className="px-1 font-normal text-muted">
                      {String(h).padStart(2, "0")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {GYM_WEEKDAYS.map((label, w) => (
                  <tr key={label}>
                    <th className="pr-2 text-left font-medium text-muted">{label}</th>
                    {heat.hours.map((h) => {
                      const n = heat.grid[w]?.[h] ?? 0;
                      const share = heat.max > 0 ? n / heat.max : 0;
                      const isPicked = cell?.weekday === w && cell?.hour === h;
                      return (
                        <td key={h} className="p-0">
                          <button
                            type="button"
                            disabled={n === 0}
                            title={`${label} ${hourLabel(h)}: ${n}`}
                            onClick={() => setCell(isPicked ? null : { weekday: w, hour: h })}
                            className={`h-8 w-9 rounded text-[11px] tabular-nums ${isPicked ? "ring-2 ring-ink" : ""} ${n === 0 ? "bg-subtle text-muted" : share > 0.6 ? "text-white" : "text-ink"}`}
                            style={n === 0 ? undefined : { backgroundColor: `rgb(217 39 49 / ${0.12 + share * 0.88})` }}
                          >
                            {n || ""}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {cell ? (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-sm font-medium text-ink">
                  {GYM_WEEKDAYS[cell.weekday]} {hourLabel(cell.hour)}: {cellPeople.length} check-in{cellPeople.length === 1 ? "" : "s"}
                </p>
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {cellPeople.map((p) => (
                    <li key={`${p.kind}-${p.id}`} className="flex justify-between gap-2">
                      <span className="text-ink">{p.personName}</span>
                      <span className="text-muted">
                        {formatDate(p.cairoDay)} {p.cairoTime}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">Tap a square to see who came. Darker means more check-ins.</p>
            )}
          </Card>
        </>
      ) : null}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={!canGoBack} onClick={() => setWeekStart(shiftDays(week.start, -7))} aria-label="Previous week">
              ←
            </Button>
            <span className="text-sm font-medium text-ink">
              {formatDate(week.start)} → {formatDate(week.end)}
            </span>
            <Button size="sm" variant="secondary" disabled={!canGoForward} onClick={() => setWeekStart(shiftDays(week.start, 7))} aria-label="Next week">
              →
            </Button>
          </div>
        </div>
        <Tabs
          items={[
            { id: "member", label: "Members" },
            { id: "guest", label: "Guests" },
          ]}
          value={kind}
          onChange={setKind}
          label="Members or guests"
        />
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {week.days.map((d, i) => (
            <div key={d} className={`rounded px-1 py-2 ${d === today ? "bg-brand/10 text-brand" : "bg-subtle text-muted"}`}>
              <p className="font-medium">{GYM_WEEKDAYS[i]}</p>
              <p className="tabular-nums">{byDay.get(d)?.length ?? 0}</p>
            </div>
          ))}
        </div>
        {timeline.length === 0 ? (
          <p className="text-sm text-muted">No {kind === "member" ? "member check-ins" : "guest visits"} this week.</p>
        ) : (
          <div className="space-y-4" data-testid="traffic-timeline">
            {[...byDay.entries()].map(([day, entries]) => (
              <div key={day}>
                <p className="mb-2 text-xs font-semibold uppercase text-muted">
                  {formatDate(day)} · {entries.length}
                </p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {entries.map((e) => (
                    <div key={`${e.kind}-${e.id}`} className="rounded-lg border border-line px-3 py-2">
                      <div className="flex justify-between gap-2">
                        <span className="text-sm font-medium text-ink">{e.personName}</span>
                        <span className="text-sm tabular-nums text-muted">{e.cairoTime}</span>
                      </div>
                      <p className="text-xs text-muted">
                        {e.kind === "member" ? programLabel(e.programType) : "Guest"} · by {e.checkedInByName ?? "—"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
