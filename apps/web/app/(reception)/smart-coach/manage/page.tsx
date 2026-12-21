"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CoachShift, Handover, ManagerOverview, ShiftHistoryEntry } from "@9thround/coaching";
import { getCoachingModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { useSmartCoach } from "../../../../src/features/smart-coach/smart-coach-context";
import { EmptyLine, SectionTitle } from "../../../../src/features/smart-coach/components";
import { formatDate, formatDateTime, formatTime } from "../../../../src/features/smart-coach/format";
import { Card } from "../../../../src/components/ui/card";
import { Button } from "../../../../src/components/ui/button";
import { Alert } from "../../../../src/components/ui/alert";
import { Drawer } from "../../../../src/components/ui/drawer";
import { DateField } from "../../../../src/components/ui/date-field";
import { LoadingState } from "../../../../src/components/ui/loading-state";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextAreaField, TextField } from "../../../../src/components/ui/text-field";
import { useToast } from "../../../../src/components/ui/toast";

const SHIFT_STATUS: Record<CoachShift["status"], { label: string; tone: "success" | "neutral" | "warning" }> = {
  active: { label: "On shift", tone: "success" },
  ended: { label: "Ended", tone: "neutral" },
  force_ended: { label: "Ended by manager", tone: "warning" },
};
const HANDOVER_STATUS: Record<Handover["status"], { label: string; tone: "success" | "neutral" | "warning" }> = {
  pending: { label: "Waiting for next coach", tone: "warning" },
  received: { label: "Received", tone: "success" },
  closed_by_manager: { label: "Closed by manager", tone: "neutral" },
};

/** Head Coach / Branch Manager view: the day's coaching activity, shift control, day closure and settings. */
export default function ManagePage() {
  const { snapshot } = useSmartCoach();
  const toast = useToast();
  const [day, setDay] = useState("");
  const [data, setData] = useState<ManagerOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forceEnd, setForceEnd] = useState<CoachShift | null>(null);
  const [closeHo, setCloseHo] = useState<Handover | null>(null);
  const [closingDay, setClosingDay] = useState(false);
  const [history, setHistory] = useState<ShiftHistoryEntry[] | null>(null);

  const load = useCallback(async (d: string) => {
    const r = await getCoachingModule().repo.managerOverview(d || null);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    setError(null);
    setData(r.value);
  }, []);

  useEffect(() => { void load(day); }, [day, load]);

  if (!snapshot) return <LoadingState />;
  if (!snapshot.can.viewReports) return <Alert tone="info">This page is for the Head Coach and the Branch Manager.</Alert>;
  if (error && !data) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <LoadingState />;
  const tz = data.settings.timezone;
  const isToday = data.operatingDay === data.currentOperatingDay;

  async function loadHistory() {
    const r = await getCoachingModule().repo.shiftHistory(null, null);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    setHistory(r.value);
  }

  const s = data.stats;
  return (
    <div className="space-y-6">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-56"><DateField label="Operating day" value={day || data.operatingDay} onChange={setDay}
          quickPicks={[{ label: "Today", value: data.currentOperatingDay }]} /></div>
        <div className="flex items-center gap-3 text-sm">
          {data.dayClosure
            ? <span className="text-muted">Day closed by {data.dayClosure.closedByName} at {formatDateTime(data.dayClosure.closedAt, tz)}</span>
            : data.can.manageShifts ? <Button variant="secondary" onClick={() => setClosingDay(true)}>Close {isToday ? "today" : formatDate(data.operatingDay)}</Button> : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Check-ins" value={s.checkIns} hint={`${s.coachCheckIns} by coaches`} />
        <Stat label="Training notes" value={s.notes} hint={`${s.membersWithoutNote} members without a note`} />
        <Stat label="Alerts" value={s.alertsReported} hint={`${s.alertsResolved} resolved`} />
        <Stat label="Shifts" value={s.shifts} hint={`${data.activeShifts.length} active now`} />
      </div>

      <section>
        <SectionTitle title="Active shifts" count={data.activeShifts.length} />
        {data.activeShifts.length === 0 ? <EmptyLine>No coach is on shift.</EmptyLine> : (
          <div className="space-y-2">{data.activeShifts.map((sh) => (
            <Card key={sh.id} className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-ink">{sh.coachName}</p>
                <p className="text-muted">{sh.stationName ?? "No station"} · since {formatTime(sh.startedAt, tz)}</p>
              </div>
              {data.can.manageShifts ? <Button size="sm" variant="danger" onClick={() => setForceEnd(sh)}>End shift</Button> : null}
            </Card>
          ))}</div>
        )}
      </section>

      <section>
        <SectionTitle title="Handovers waiting" count={data.pendingHandovers.length} {...(data.pendingHandovers.length ? { tone: "warning" as const } : {})} />
        {data.pendingHandovers.length === 0 ? <EmptyLine>Nothing waiting.</EmptyLine> : (
          <div className="space-y-2">{data.pendingHandovers.map((h) => (
            <Card key={h.id} className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-ink">From {h.outgoingCoachName} · {h.stationName ?? "No station"}</p>
                <p className="text-muted">{formatDateTime(h.handedOverAt, tz)}{h.handoverNotes ? ` · ${h.handoverNotes}` : ""}</p>
              </div>
              {data.can.manageShifts ? <Button size="sm" variant="secondary" onClick={() => setCloseHo(h)}>Close</Button> : null}
            </Card>
          ))}</div>
        )}
      </section>

      <section>
        <SectionTitle title="Open follow-ups" count={data.followUps.length} />
        {data.followUps.length === 0 ? <EmptyLine>No open follow-ups.</EmptyLine> : (
          <Card className="divide-y divide-line p-0">{data.followUps.map((f) => (
            <Link key={`${f.kind}-${f.id}`} href={`/smart-coach/members/${f.memberId}`} className="block px-4 py-3 text-sm hover:bg-subtle">
              <span className="font-semibold text-ink">{f.memberName}</span> <span className="text-muted">{f.memberCode}</span>
              <span className="block text-muted">{f.kind === "alert_review" ? "Alert review due: " : ""}{f.text} · {f.by}</span>
            </Link>
          ))}</Card>
        )}
      </section>

      <section>
        <SectionTitle title={`Shifts on ${formatDate(data.operatingDay)}`} count={data.shifts.length} />
        {data.shifts.length === 0 ? <EmptyLine>No shifts.</EmptyLine> : (
          <Card className="divide-y divide-line p-0">{data.shifts.map((sh) => {
            const st = SHIFT_STATUS[sh.status];
            return (
              <div key={sh.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{sh.coachName} <span className="font-normal text-muted">· {sh.stationName ?? "No station"}</span></p>
                  <p className="text-muted">{formatTime(sh.startedAt, tz)} – {sh.endedAt ? formatTime(sh.endedAt, tz) : "now"}{sh.endReason ? ` · ${sh.endReason}` : ""}</p>
                </div>
                <StatusBadge label={st.label} tone={st.tone} />
              </div>
            );
          })}</Card>
        )}
      </section>

      <section>
        <SectionTitle title="Handovers" count={data.handovers.length} />
        {data.handovers.length === 0 ? <EmptyLine>No handovers.</EmptyLine> : (
          <Card className="divide-y divide-line p-0">{data.handovers.map((h) => {
            const st = HANDOVER_STATUS[h.status];
            return (
              <div key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{h.outgoingCoachName} → {h.incomingCoachName ?? h.closedByName ?? "—"}</p>
                  <p className="text-muted">{formatTime(h.handedOverAt, tz)}{h.handoverNotes ? ` · ${h.handoverNotes}` : ""}{h.closeNote ? ` · ${h.closeNote}` : ""}</p>
                </div>
                <StatusBadge label={st.label} tone={st.tone} />
              </div>
            );
          })}</Card>
        )}
      </section>

      <section>
        <SectionTitle title="Shift history (last 14 days)" action={history ? null : <Button size="sm" variant="secondary" onClick={() => void loadHistory()}>Show</Button>} />
        {history ? history.length === 0 ? <EmptyLine>No shifts in the last 14 days.</EmptyLine> : (
          <Card className="divide-y divide-line p-0">{history.map(({ shift: sh, handover }) => (
            <div key={sh.id} className="px-4 py-3 text-sm">
              <p className="font-semibold text-ink">{formatDate(sh.operatingDay)} · {sh.coachName} <span className="font-normal text-muted">· {sh.stationName ?? "No station"}</span></p>
              <p className="text-muted">{formatTime(sh.startedAt, tz)} – {sh.endedAt ? formatTime(sh.endedAt, tz) : "now"} · {SHIFT_STATUS[sh.status].label}{handover ? ` · handover ${HANDOVER_STATUS[handover.status].label.toLowerCase()}` : ""}</p>
            </div>
          ))}</Card>
        ) : null}
      </section>

      {data.can.manageSettings ? <SettingsCard branchId={snapshot.branch?.id ?? null} initial={data.settings} onSaved={() => void load(day)} /> : null}

      <ReasonDrawer open={!!forceEnd} title={`End ${forceEnd?.coachName ?? ""}'s shift?`} required
        description="Use this when a coach left without ending their shift. A handover is created for the next coach."
        confirmLabel="End shift" onClose={() => setForceEnd(null)}
        onConfirm={async (reason) => {
          if (!forceEnd) return false;
          const r = await getCoachingModule().repo.forceEndShift(forceEnd.id, reason);
          if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return false; }
          toast.show("Shift ended."); setForceEnd(null); void load(day); return true;
        }} />
      <ReasonDrawer open={!!closeHo} title="Close this handover?"
        description="Closes it without a coach receiving it. Open follow-ups stay open."
        confirmLabel="Close handover" onClose={() => setCloseHo(null)}
        onConfirm={async (note) => {
          if (!closeHo) return false;
          const r = await getCoachingModule().repo.closeHandover(closeHo.id, note || null);
          if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return false; }
          toast.show("Handover closed."); setCloseHo(null); void load(day); return true;
        }} />
      <ReasonDrawer open={closingDay} title={`Close ${formatDate(data.operatingDay)}?`}
        description="Saves the day's coaching summary. Coaches can still work; this is a record for the manager."
        confirmLabel="Close day" onClose={() => setClosingDay(false)}
        onConfirm={async (note) => {
          const r = await getCoachingModule().repo.closeDay(data.operatingDay, note || null);
          if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return false; }
          toast.show("Day closed."); setClosingDay(false); void load(day); return true;
        }} />
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="text-2xl font-bold text-ink">{value}</p>
      <p className="text-13 text-muted">{hint}</p>
    </Card>
  );
}

function ReasonDrawer({ open, title, description, confirmLabel, required = false, onClose, onConfirm }: {
  open: boolean; title: string; description: string; confirmLabel: string; required?: boolean;
  onClose: () => void; onConfirm: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setText(""); }, [open]);
  return (
    <Drawer open={open} onClose={onClose} title={title} subtitle={description}
      footer={<div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button isLoading={busy} disabled={required && !text.trim()} onClick={async () => { setBusy(true); await onConfirm(text.trim()); setBusy(false); }}>{confirmLabel}</Button>
      </div>}>
      <TextAreaField label={required ? "Reason" : "Note (optional)"} rows={4} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
    </Drawer>
  );
}

function SettingsCard({ branchId, initial, onSaved }: { branchId: string | null; initial: ManagerOverview["settings"]; onSaved: () => void }) {
  const toast = useToast();
  const [tz, setTz] = useState(initial.timezone);
  const [start, setStart] = useState(initial.operatingDayStartsAt.slice(0, 5));
  const [lock, setLock] = useState(String(initial.inactivityLockMinutes));
  const [busy, setBusy] = useState(false);
  if (!branchId) return null;
  async function save() {
    if (!branchId) return;
    setBusy(true);
    const r = await getCoachingModule().repo.saveSettings({ branchId, timezone: tz.trim(), operatingDayStartsAt: start, inactivityLockMinutes: Number(lock) });
    setBusy(false);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    toast.show("Settings saved.");
    onSaved();
  }
  return (
    <Card className="space-y-3">
      <SectionTitle title="Branch settings" />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Time zone" value={tz} onChange={(e) => setTz(e.target.value)} hint="e.g. Africa/Cairo" />
        <TextField label="Day starts at" type="time" value={start} onChange={(e) => setStart(e.target.value)} hint="Check-ins before this count for the previous day" />
        <TextField label="Lock station after (minutes)" type="number" min={1} max={120} value={lock} onChange={(e) => setLock(e.target.value)} />
      </div>
      <div className="flex justify-end"><Button isLoading={busy} onClick={() => void save()}>Save settings</Button></div>
    </Card>
  );
}
