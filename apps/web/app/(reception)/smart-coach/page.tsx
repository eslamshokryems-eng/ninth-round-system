"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ALERT_CATEGORY_LABEL, TRAINING_FOCUS_LABEL, type Handover, type MemberSearchHit, type TrainingFocus } from "@9thround/coaching";
import { getCoachingModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { useSmartCoach } from "../../../src/features/smart-coach/smart-coach-context";
import { CheckInCardRow, Chip, EmptyLine, FocusPicker, SectionTitle } from "../../../src/features/smart-coach/components";
import { readPairedStation } from "../../../src/features/smart-coach/station-device";
import { formatDateTime, formatTime, relativeDays } from "../../../src/features/smart-coach/format";
import { Card } from "../../../src/components/ui/card";
import { Button } from "../../../src/components/ui/button";
import { useToast } from "../../../src/components/ui/toast";
import { Alert } from "../../../src/components/ui/alert";
import { LoadingState } from "../../../src/components/ui/loading-state";
import { SearchInput } from "../../../src/components/ui/search-input";
import { Activity, AlertTriangle, ArrowRightLeft, Users } from "../../../src/components/ui/icons";

/** 9TH ROUND – SHARED COACH STATION. The newest check-ins are the focus; everything arrives without a refresh. */
export default function CoachStationPage() {
  const { snapshot, reload, refreshCard } = useSmartCoach();
  if (!snapshot) return <LoadingState label="Loading the coach station…" />;
  const tz = snapshot.settings.timezone;
  const followUpCount = snapshot.followUps.length;
  const quickNote = snapshot.can.writeNotes
    ? { dailyFocus: snapshot.dailyFocus?.trainingFocus ?? null, onSaved: (id: string) => void refreshCard(id) }
    : null;
  // On shift: every handover still waiting can be received. Not on shift: the one this start must confirm.
  const toReceive: Handover[] = snapshot.myShift ? snapshot.pendingHandovers : snapshot.startHandover ? [snapshot.startHandover] : [];

  return (
    <div className="space-y-6">
      {toReceive.map((h) => <HandoverBanner key={h.id} handover={h} onShift={!!snapshot.myShift} timeZone={tz} onDone={() => void reload()} />)}
      {!snapshot.myShift && toReceive.length === 0 ? (
        <Alert tone="info" title="You are not on shift"
          action={<Link href="/smart-coach/shift" className="text-sm font-semibold text-brand hover:text-brand-hover">Start shift</Link>}>
          Start your shift so your notes and handover are tied to it.
        </Alert>
      ) : null}
      {snapshot.dayClosed ? <Alert tone="warning">Today&apos;s operating day has been closed by a manager.</Alert> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Checked in today" value={snapshot.checkedInToday} icon={<Users className="h-5 w-5" aria-hidden="true" />} />
        <Kpi label="Active alerts (today)" value={snapshot.activeAlertsToday.length} tone="danger" icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />} />
        <Kpi label="Need follow-up" value={followUpCount} tone="warning" icon={<Activity className="h-5 w-5" aria-hidden="true" />} />
        <Kpi label="Active alerts (branch)" value={snapshot.activeAlertsTotal} icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-labelledby="recent-heading">
          <SectionTitle title="Latest check-ins" count={snapshot.recentCheckIns.length} />
          <h2 id="recent-heading" className="sr-only">Latest check-ins</h2>
          {snapshot.recentCheckIns.length === 0 ? (
            <EmptyLine>No one has checked in yet today. New check-ins appear here automatically.</EmptyLine>
          ) : (
            <div className="space-y-2.5">
              {snapshot.recentCheckIns.map((c) => <CheckInCardRow key={c.checkInId} card={c} timeZone={tz} quickNote={quickNote} />)}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          {snapshot.can.writeNotes ? <TodaysWorkout focus={snapshot.dailyFocus?.trainingFocus ?? null} setBy={snapshot.dailyFocus?.setByName ?? null} onSaved={() => void reload()} /> : null}
          <MemberSearch />

          <section>
            <SectionTitle title="Active training alerts" count={snapshot.activeAlertsToday.length} tone="danger" />
            {snapshot.activeAlertsToday.length === 0 ? (
              <EmptyLine>No active alerts for members here today.</EmptyLine>
            ) : (
              <ul className="space-y-2">
                {snapshot.activeAlertsToday.map((a) => (
                  <li key={a.alert.id}>
                    <Link href={`/smart-coach/members/${a.memberId}`} className="block rounded-control border border-danger/30 bg-danger-soft px-3 py-2.5 hover:border-danger/60">
                      <p className="text-sm font-semibold text-ink">{a.memberName} <span className="font-normal text-muted">· {ALERT_CATEGORY_LABEL[a.alert.category]}</span></p>
                      <p className="mt-0.5 text-13 text-ink-2">{a.alert.description}</p>
                      {a.alert.trainingPrecautions ? <p className="mt-0.5 text-13 font-medium text-danger">Precaution: {a.alert.trainingPrecautions}</p> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <SectionTitle title="Members requiring follow-up" count={followUpCount} tone="warning" />
            {followUpCount === 0 ? (
              <EmptyLine>Nothing to follow up.</EmptyLine>
            ) : (
              <ul className="space-y-2">
                {snapshot.followUps.slice(0, 12).map((f) => (
                  <li key={`${f.kind}-${f.id}`}>
                    <Link href={`/smart-coach/members/${f.memberId}`} className="block rounded-control border border-warning/30 bg-warning-soft px-3 py-2.5 hover:border-warning/60">
                      <p className="text-sm font-semibold text-ink">{f.memberName}</p>
                      <p className="mt-0.5 line-clamp-2 text-13 text-ink-2">{f.kind === "alert_review" ? `Review due: ${f.text}` : f.text || "Follow-up flagged"}</p>
                      <p className="mt-0.5 text-xs text-muted">{f.by} · {relativeDays(f.since)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {snapshot.lastHandover ? (
            <section>
              <SectionTitle title="Last handover" />
              <Card className="space-y-1.5">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink"><ArrowRightLeft className="h-4 w-4 text-muted" aria-hidden="true" />
                  {snapshot.lastHandover.outgoingCoachName}{snapshot.lastHandover.incomingCoachName ? ` → ${snapshot.lastHandover.incomingCoachName}` : ""}</p>
                <p className="text-xs text-muted">{formatDateTime(snapshot.lastHandover.handedOverAt, tz)}</p>
                {snapshot.lastHandover.handoverNotes ? <p className="whitespace-pre-line text-13 text-ink-2">{snapshot.lastHandover.handoverNotes}</p> : <p className="text-13 text-muted">No notes left.</p>}
                {snapshot.lastHandover.openItems && snapshot.lastHandover.openItems.membersWithoutNote.length > 0 ? (
                  <p className="text-xs text-warning">{snapshot.lastHandover.openItems.membersWithoutNote.length} member(s) from that shift have no note yet.</p>
                ) : null}
              </Card>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Kpi({ label, value, icon, tone }: { label: string; value: number; icon: React.ReactNode; tone?: "danger" | "warning" }) {
  const color = tone === "danger" && value > 0 ? "text-danger" : tone === "warning" && value > 0 ? "text-warning" : "text-ink";
  return (
    <Card className="flex items-center gap-3 py-4">
      <span className={`flex h-10 w-10 items-center justify-center rounded-control bg-subtle ${color}`}>{icon}</span>
      <div>
        <p className={`text-2xl font-bold tabular-nums ${color}`}>{value}</p>
        <p className="text-xs font-medium text-muted">{label}</p>
      </div>
    </Card>
  );
}

function MemberSearch() {
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<MemberSearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (term.trim().length < 2) {
      setHits(null);
      return;
    }
    let alive = true;
    const t = window.setTimeout(async () => {
      const r = await getCoachingModule().searchMembers.execute(term);
      if (!alive) return;
      if (r.isErr) { setError(translateErrorCode(r.error.code)); setHits([]); return; }
      setError(null);
      setHits(r.value);
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [term]);

  return (
    <section>
      <SectionTitle title="Find a member" />
      <SearchInput label="Search by name or member ID" placeholder="Name or member ID" value={term} onChange={(e) => setTerm(e.target.value)} />
      {error ? <p className="mt-2 text-13 text-danger">{error}</p> : null}
      {hits ? (
        hits.length === 0 ? <p className="mt-2 text-13 text-muted">No member found.</p> : (
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-control border border-line bg-surface">
            {hits.map((h) => (
              <li key={h.memberId}>
                <Link href={`/smart-coach/members/${h.memberId}`} className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 hover:bg-subtle">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{h.fullName}</span>
                    <span className="text-xs text-muted">{h.memberCode} · last visit {relativeDays(h.lastVisitAt)}</span>
                  </span>
                  <span className="flex flex-shrink-0 gap-1">
                    {h.activeAlertCount > 0 ? <Chip className="bg-danger-soft text-danger">{h.activeAlertCount} alert{h.activeAlertCount > 1 ? "s" : ""}</Chip> : null}
                    {!h.membershipActive ? <Chip className="bg-subtle text-muted">Inactive</Chip> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

/** A handover waiting for this coach: what was left, and one tap to confirm it (and start the shift if needed). */
function HandoverBanner({ handover: h, onShift, timeZone, onDone }: { handover: Handover; onShift: boolean; timeZone: string; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = h.openItems;

  async function receive() {
    setBusy(true);
    setError(null);
    const repo = getCoachingModule().repo;
    const paired = readPairedStation();
    const r = onShift
      ? await repo.receiveHandover(h.id)
      : await repo.startShift({
          stationId: h.stationId && paired?.stationId === h.stationId ? paired.stationId : null,
          stationToken: h.stationId && paired?.stationId === h.stationId ? paired.token : null,
          receiveHandoverId: h.id,
        });
    setBusy(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    toast.show(onShift ? "Handover received." : "Handover received. Your shift has started.");
    onDone();
  }

  return (
    <div className="rounded-card border-2 border-warning/50 bg-warning-soft p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-bold text-ink">
            <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />Handover from {h.outgoingCoachName} · {formatTime(h.handedOverAt, timeZone)}
          </p>
          {h.handoverNotes ? <p className="mt-1.5 whitespace-pre-line text-sm text-ink">{h.handoverNotes}</p> : <p className="mt-1.5 text-sm text-ink-2">No notes left.</p>}
          {open && (open.membersWithoutNote.length || open.openFollowUps.length) ? (
            <p className="mt-1 text-13 text-ink-2">
              {open.membersWithoutNote.length ? `Without a note: ${open.membersWithoutNote.map((m) => m.memberName).join(", ")}. ` : ""}
              {open.openFollowUps.length ? `Follow-ups: ${open.openFollowUps.map((f) => f.memberName).join(", ")}.` : ""}
            </p>
          ) : null}
        </div>
        <Button size="lg" isLoading={busy} onClick={() => void receive()}>{onShift ? "Received" : "Received, start my shift"}</Button>
      </div>
      {error ? <p className="mt-2 text-13 text-danger">{error}</p> : null}
    </div>
  );
}

/** Set once in the morning: pre-selects the focus on every card's quick note. Coaches can still change each note. */
function TodaysWorkout({ focus, setBy, onSaved }: { focus: TrainingFocus[] | null; setBy: string | null; onSaved: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<string[]>(focus ?? []);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!editing) setValue(focus ?? []); }, [focus, editing]);

  async function save(next: string[]) {
    setBusy(true);
    const r = await getCoachingModule().repo.setDailyFocus(next as TrainingFocus[]);
    setBusy(false);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    setEditing(false);
    toast.show(next.length ? "Today's workout is set." : "Today's workout cleared.");
    onSaved();
  }

  return (
    <section>
      <SectionTitle title="Today's workout" action={!editing ? <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>{focus ? "Change" : "Set"}</Button> : null} />
      {editing ? (
        <Card className="space-y-3">
          <FocusPicker value={value} onChange={setValue} disabled={busy} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" isLoading={busy} disabled={value.length === 0} onClick={() => void save(value)}>Save for today</Button>
            {focus ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save([])}>Clear</Button> : null}
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </Card>
      ) : focus ? (
        <Card className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">{focus.map((f) => <Chip key={f} className="bg-brand-soft text-brand">{TRAINING_FOCUS_LABEL[f] ?? f}</Chip>)}</div>
          {setBy ? <p className="text-xs text-muted">Set by {setBy}. Each card&apos;s quick note starts with this.</p> : null}
        </Card>
      ) : (
        <EmptyLine>Set today&apos;s workout once and every quick note starts with it.</EmptyLine>
      )}
    </section>
  );
}
