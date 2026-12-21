"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HANDOVER_MAX_LENGTH, type ShiftOpenItems } from "@9thround/coaching";
import { useAuthStore } from "../../../../src/features/auth/store";
import { getCoachingModule, getIdentityModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { useSmartCoach } from "../../../../src/features/smart-coach/smart-coach-context";
import { readPairedStation } from "../../../../src/features/smart-coach/station-device";
import { EmptyLine, SectionTitle } from "../../../../src/features/smart-coach/components";
import { formatDateTime, formatTime } from "../../../../src/features/smart-coach/format";
import { Card } from "../../../../src/components/ui/card";
import { Button } from "../../../../src/components/ui/button";
import { Alert } from "../../../../src/components/ui/alert";
import { ConfirmDialog } from "../../../../src/components/ui/confirm-dialog";
import { LoadingState } from "../../../../src/components/ui/loading-state";
import { TextAreaField } from "../../../../src/components/ui/text-field";
import { useToast } from "../../../../src/components/ui/toast";
import { ArrowRightLeft, LogOut, MonitorSmartphone } from "../../../../src/components/ui/icons";

/**
 * Start Shift → Active Shift → End Shift → Handover. A Smart Coach shift is NOT HR attendance: it never clocks anyone
 * in or out (My Attendance does that).
 */
export default function ShiftPage() {
  const { snapshot, reload } = useSmartCoach();
  const router = useRouter();
  const toast = useToast();
  const setSignedOut = useAuthStore((s) => s.setSignedOut);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState("");
  const [openItems, setOpenItems] = useState<ShiftOpenItems | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [handedOver, setHandedOver] = useState(false);
  const [paired, setPaired] = useState<ReturnType<typeof readPairedStation>>(null);
  useEffect(() => setPaired(readPairedStation()), []);
  const myShiftId = snapshot?.myShift?.id ?? null;

  useEffect(() => {
    if (!myShiftId) { setOpenItems(null); return; }
    let alive = true;
    void getCoachingModule().repo.shiftSummary(myShiftId).then((r) => { if (alive && r.isOk) setOpenItems(r.value.openItems); });
    return () => { alive = false; };
  }, [myShiftId]);

  if (!snapshot) return <LoadingState />;
  // Nothing left for the next coach: ending is one tap, no confirmation.
  const nothingOpen = !!openItems && openItems.membersWithoutNote.length === 0 && openItems.openFollowUps.length === 0;
  const tz = snapshot.settings.timezone;
  const station = snapshot.station;
  // The handover this start must confirm: the station's, or a station-less one (shifts started without a paired device).
  const pending = snapshot.startHandover;

  async function start(withStation: boolean) {
    setBusy(true);
    setError(null);
    const r = await getCoachingModule().repo.startShift({
      stationId: withStation ? paired?.stationId ?? null : null,
      stationToken: withStation ? paired?.token ?? null : null,
      receiveHandoverId: pending?.id ?? null,
    });
    setBusy(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    toast.show(pending ? "Handover received. Your shift has started." : "Your shift has started.");
    await reload();
    router.push("/smart-coach");
  }

  async function end() {
    if (!snapshot?.myShift) return;
    setBusy(true);
    setError(null);
    const r = await getCoachingModule().repo.endShift(snapshot.myShift.id, summary.trim() || null);
    setBusy(false);
    setConfirmEnd(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    setSummary("");
    setHandedOver(true);
    await reload();
  }

  async function switchCoach() {
    await getIdentityModule().signOut();
    setSignedOut();
    router.replace("/login");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Card className="flex items-center gap-3">
        <MonitorSmartphone className="h-6 w-6 text-muted" aria-hidden="true" />
        <div className="text-sm">
          {station ? <p className="font-semibold text-ink">This device: {station.deviceName} <span className="font-normal text-muted">({station.deviceCode})</span></p>
            : <p className="font-semibold text-ink">This browser is not a paired Coach Station</p>}
          <p className="text-muted">{station ? "Shifts and handovers on this device belong to this station." : "You can still run a personal shift. A manager pairs shared devices from Coach stations."}</p>
        </div>
      </Card>

      {handedOver && !snapshot.myShift ? (
        <Alert tone="success" title="Handover done"
          action={<Button size="sm" variant="secondary" onClick={() => void switchCoach()}><LogOut className="h-4 w-4" aria-hidden="true" />Sign out for the next coach</Button>}>
          The next coach signs in on this device with their own account and confirms the handover.
        </Alert>
      ) : null}

      {snapshot.myShift ? (
        <>
          <Card>
            <SectionTitle title="Active shift" />
            <p className="text-sm text-ink">Started {formatDateTime(snapshot.myShift.startedAt, tz)}{snapshot.myShift.stationName ? ` on ${snapshot.myShift.stationName}` : ""}.</p>
            {openItems ? (
              <ul className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <Stat label="Check-ins this shift" value={openItems.checkInsDuringShift} />
                <Stat label="Notes written" value={openItems.notesWritten} />
                <Stat label="Without a note" value={openItems.membersWithoutNote.length} warn />
                <Stat label="Open follow-ups" value={openItems.openFollowUps.length} warn />
              </ul>
            ) : null}
          </Card>

          <Card className="space-y-4">
            <SectionTitle title="End shift & hand over" />
            {openItems && openItems.membersWithoutNote.length > 0 ? (
              <div>
                <p className="mb-2 text-13 font-semibold text-warning">Checked in this shift without a note (optional to finish):</p>
                <div className="flex flex-wrap gap-2">
                  {openItems.membersWithoutNote.map((m) => (
                    <Link key={m.memberId} href={`/smart-coach/members/${m.memberId}`} className="rounded-pill border border-warning/40 bg-warning-soft px-3 py-1.5 text-13 font-medium text-ink hover:border-warning">{m.memberName}</Link>
                  ))}
                </div>
              </div>
            ) : null}
            {openItems && openItems.openFollowUps.length > 0 ? (
              <p className="text-13 text-ink-2">{openItems.openFollowUps.length} open follow-up(s) will be shown to the next coach.</p>
            ) : null}
            <TextAreaField label="Handover summary (optional)" value={summary} maxLength={HANDOVER_MAX_LENGTH} rows={3}
              placeholder="Anything the next coach should know. Leave empty if there is nothing." onChange={(e) => setSummary(e.target.value)} />
            <Button size="lg" isLoading={busy} onClick={() => (nothingOpen ? void end() : setConfirmEnd(true))}><ArrowRightLeft className="h-4 w-4" aria-hidden="true" />End shift &amp; hand over</Button>
          </Card>
        </>
      ) : (
        <Card className="space-y-4">
          <SectionTitle title="Start shift" />
          {snapshot.dayClosed ? <Alert tone="warning">Today&apos;s operating day is closed. Starting a shift is still possible for overnight cover.</Alert> : null}
          {station?.activeShift ? (
            <Alert tone="warning">{station.activeShift.coachName} is on shift at this station since {formatTime(station.activeShift.startedAt, tz)}. They need to end their shift, or a manager can force-end it.</Alert>
          ) : null}
          {pending ? (
            <div className="rounded-card border-2 border-ink/10 p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-ink"><ArrowRightLeft className="h-4 w-4" aria-hidden="true" />Handover from {pending.outgoingCoachName} · {formatTime(pending.handedOverAt, tz)}</p>
              {pending.handoverNotes ? <p className="mt-2 whitespace-pre-line text-sm text-ink-2">{pending.handoverNotes}</p> : <p className="mt-2 text-sm text-muted">No notes left.</p>}
              {pending.openItems ? (
                <div className="mt-3 space-y-1 text-13 text-ink-2">
                  <p>{pending.openItems.checkInsDuringShift} check-in(s), {pending.openItems.notesWritten} note(s) during that shift.</p>
                  {pending.openItems.membersWithoutNote.length ? <p className="text-warning">Without a note: {pending.openItems.membersWithoutNote.map((m) => m.memberName).join(", ")}</p> : null}
                  {pending.openItems.openFollowUps.length ? <p className="text-warning">Open follow-ups: {pending.openItems.openFollowUps.map((f) => f.memberName).join(", ")}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {station && paired ? (
              <Button size="lg" isLoading={busy} disabled={!!station.activeShift} onClick={() => void start(true)}>
                {pending ? "Confirm handover & start shift" : `Start shift on ${station.deviceName}`}
              </Button>
            ) : null}
            <Button size="lg" variant={station && paired ? "secondary" : "primary"} isLoading={busy} onClick={() => void start(false)}>
              {station && paired ? "Start without the station" : pending ? "Received, start my shift" : "Start shift"}
            </Button>
          </div>
          {snapshot.lastHandover && !pending ? (
            <p className="text-13 text-muted">Last handover: {snapshot.lastHandover.outgoingCoachName} at {formatDateTime(snapshot.lastHandover.handedOverAt, tz)}.</p>
          ) : null}
        </Card>
      )}

      {snapshot.myShift === null && !handedOver ? (
        <EmptyLine>Starting a shift here does not clock you in for HR. Use My Attendance for that.</EmptyLine>
      ) : null}

      <ConfirmDialog open={confirmEnd} title="End your shift?" confirmLabel="End shift & hand over" isLoading={busy}
        description={summary.trim() ? "Your handover summary goes to the next coach on this station." : "No handover summary was written. You can still end the shift."}
        onConfirm={() => void end()} onCancel={() => setConfirmEnd(false)} />
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <li className="rounded-control bg-subtle px-3 py-2">
      <p className={`text-xl font-bold tabular-nums ${warn && value > 0 ? "text-warning" : "text-ink"}`}>{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </li>
  );
}
