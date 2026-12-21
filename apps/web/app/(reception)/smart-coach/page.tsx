"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ALERT_CATEGORY_LABEL, type MemberSearchHit } from "@9thround/coaching";
import { getCoachingModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { useSmartCoach } from "../../../src/features/smart-coach/smart-coach-context";
import { CheckInCardRow, Chip, EmptyLine, SectionTitle } from "../../../src/features/smart-coach/components";
import { formatDateTime, formatTime, relativeDays } from "../../../src/features/smart-coach/format";
import { Card } from "../../../src/components/ui/card";
import { Alert } from "../../../src/components/ui/alert";
import { LoadingState } from "../../../src/components/ui/loading-state";
import { SearchInput } from "../../../src/components/ui/search-input";
import { Activity, AlertTriangle, ArrowRightLeft, Users } from "../../../src/components/ui/icons";

/** 9TH ROUND – SHARED COACH STATION. The newest check-ins are the focus; everything arrives without a refresh. */
export default function CoachStationPage() {
  const { snapshot } = useSmartCoach();
  if (!snapshot) return <LoadingState label="Loading the coach station…" />;
  const tz = snapshot.settings.timezone;
  const followUpCount = snapshot.followUps.length;

  return (
    <div className="space-y-6">
      {!snapshot.myShift ? (
        <Alert tone="info" title="You are not on shift"
          action={<Link href="/smart-coach/shift" className="text-sm font-semibold text-brand hover:text-brand-hover">Start shift</Link>}>
          {snapshot.station?.pendingHandover
            ? `${snapshot.station.pendingHandover.outgoingCoachName} handed this station over at ${formatTime(snapshot.station.pendingHandover.handedOverAt, tz)}. Confirm it when you start.`
            : "Start your shift so your notes and handover are tied to it."}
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
              {snapshot.recentCheckIns.map((c) => <CheckInCardRow key={c.checkInId} card={c} timeZone={tz} />)}
            </div>
          )}
        </section>

        <aside className="space-y-6">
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
