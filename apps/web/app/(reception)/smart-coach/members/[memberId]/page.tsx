"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  ALERT_CATEGORY_LABEL,
  ALERT_SOURCE_LABEL,
  NOTE_MAX_LENGTH,
  TRAINING_FOCUS_LABEL,
  appendSpokenText,
  type MemberTrainingProfile,
  type TrainingAlert,
  type TrainingNote,
} from "@9thround/coaching";
import { useAuthStore } from "../../../../../src/features/auth/store";
import { getCoachingModule } from "../../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../../src/lib/translate-error";
import { useSmartCoach } from "../../../../../src/features/smart-coach/smart-coach-context";
import { AlertFormDrawer, Chip, EmptyLine, FocusPicker, SectionTitle } from "../../../../../src/features/smart-coach/components";
import { clearDraft, newRequestId, readDraft, writeDraft } from "../../../../../src/features/smart-coach/note-drafts";
import { VoiceNoteButton } from "../../../../../src/features/smart-coach/voice-note";
import { formatDate, formatDateTime, formatTime, programLabel } from "../../../../../src/features/smart-coach/format";
import { Card } from "../../../../../src/components/ui/card";
import { Button } from "../../../../../src/components/ui/button";
import { Alert } from "../../../../../src/components/ui/alert";
import { Avatar } from "../../../../../src/components/ui/avatar";
import { ConfirmDialog } from "../../../../../src/components/ui/confirm-dialog";
import { Drawer } from "../../../../../src/components/ui/drawer";
import { EmptyState } from "../../../../../src/components/ui/empty-state";
import { LoadingState } from "../../../../../src/components/ui/loading-state";
import { TextAreaField, TextField } from "../../../../../src/components/ui/text-field";
import { StatusBadge } from "../../../../../src/components/ui/status-badge";
import { useToast } from "../../../../../src/components/ui/toast";
import { AlertTriangle, ArrowLeft, Check, Plus, UserCheck } from "../../../../../src/components/ui/icons";

/** One member, one unified training history — the same page for every coach. */
export default function MemberTrainingProfilePage() {
  const { memberId } = useParams<{ memberId: string }>();
  const { snapshot, reload: reloadStation } = useSmartCoach();
  const tz = snapshot?.settings.timezone ?? "Africa/Cairo";
  const toast = useToast();
  const [profile, setProfile] = useState<MemberTrainingProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alertDrawer, setAlertDrawer] = useState<{ open: boolean; editing: TrainingAlert | null }>({ open: false, editing: null });
  const [resolving, setResolving] = useState<TrainingAlert | null>(null);
  const [checkInConfirm, setCheckInConfirm] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [moreNotes, setMoreNotes] = useState<{ loading: boolean; hasMore: boolean }>({ loading: false, hasMore: false });

  const load = useCallback(async () => {
    const r = await getCoachingModule().repo.memberProfile(memberId);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    setError(null);
    setProfile(r.value);
    setMoreNotes({ loading: false, hasMore: r.value.notesHasMore });
  }, [memberId]);

  useEffect(() => { void load(); }, [load]);

  async function loadOlderNotes() {
    if (!profile || profile.notes.length === 0) return;
    setMoreNotes((m) => ({ ...m, loading: true }));
    const last = profile.notes[profile.notes.length - 1]!;
    const r = await getCoachingModule().repo.memberNotes(profile.member.id, last.createdAt);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); setMoreNotes((m) => ({ ...m, loading: false })); return; }
    setProfile((p) => (p ? { ...p, notes: [...p.notes, ...r.value.notes] } : p));
    setMoreNotes({ loading: false, hasMore: r.value.hasMore });
  }

  async function manualCheckIn() {
    setCheckingIn(true);
    const r = await getCoachingModule().repo.checkIn(memberId);
    setCheckingIn(false);
    setCheckInConfirm(false);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    toast.show(r.value.alreadyCheckedIn ? `Already checked in today at ${formatTime(r.value.checkedInAt, tz)}.` : "Checked in.");
    void load();
    void reloadStation();
  }

  async function resolveAlert(note: string) {
    if (!resolving) return;
    const r = await getCoachingModule().repo.resolveAlert(resolving.id, note.trim() || null);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    setResolving(null);
    toast.show("Alert resolved. It stays in the member's history.");
    void load();
    void reloadStation();
  }

  if (error && !profile) return <EmptyState variant="error" message={error} actionLabel="Try again" onAction={() => void load()} />;
  if (!profile) return <LoadingState label="Loading the training profile…" />;

  const active = profile.alerts.filter((a) => a.status === "active");
  const resolved = profile.alerts.filter((a) => a.status === "resolved");
  const membershipTone = profile.membership.status === "active" ? "success" : profile.membership.status === "expired" ? "danger" : "neutral";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/smart-coach" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Station</Link>
        {profile.todayCheckIn ? (
          <Chip className="bg-success-soft text-success"><Check className="h-3.5 w-3.5" aria-hidden="true" />Checked in today {formatTime(profile.todayCheckIn.checkedInAt, tz)} ({profile.todayCheckIn.source === "coach" ? "coach" : "reception"})</Chip>
        ) : profile.can.checkIn && profile.membership.status === "active" ? (
          <Button variant="secondary" onClick={() => setCheckInConfirm(true)}><UserCheck className="h-4 w-4" aria-hidden="true" />Manual check-in</Button>
        ) : null}
      </div>

      <Card className="flex flex-wrap items-center gap-4">
        <Avatar name={profile.member.fullName} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-ink">{profile.member.fullName}</h1>
          <p className="text-sm text-muted">Member ID {profile.member.memberCode}</p>
        </div>
        <StatusBadge label={profile.membership.status === "active" ? "Membership active" : profile.membership.status === "expired" ? "Membership expired" : "No membership"} tone={membershipTone} />
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Fact label="Membership start" value={formatDate(profile.membership.firstStartDate)} hint="First membership" />
        <Fact label="Current membership" value={profile.membership.currentStartDate ? `${formatDate(profile.membership.currentStartDate)} – ${formatDate(profile.membership.currentEndDate)}` : "—"} hint={programLabel(profile.membership.programType)} />
        <Fact label="First visit" value={formatDate(profile.visits.firstVisitAt, tz)} hint="First recorded check-in" />
        <Fact label="Last check-in" value={profile.visits.lastVisitAt ? formatDateTime(profile.visits.lastVisitAt, tz) : "—"} />
        <Fact label="Total visits" value={String(profile.visits.totalVisits)} hint="Days with a check-in" />
        <Fact label="Visits with notes" value={String(profile.visits.visitsWithNotes)} hint={profile.visits.latestFocus.length ? `Latest: ${profile.visits.latestFocus.map((f) => TRAINING_FOCUS_LABEL[f]).join(", ")}` : "No notes yet"} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <section aria-label="Active training alerts">
            <SectionTitle title="Active training alerts" count={active.length} tone="danger"
              action={profile.can.manageAlerts ? <Button size="sm" variant="secondary" onClick={() => setAlertDrawer({ open: true, editing: null })}><Plus className="h-4 w-4" aria-hidden="true" />Report limitation</Button> : null} />
            {active.length === 0 ? <EmptyLine>No active training alerts.</EmptyLine> : (
              <div className="space-y-3">
                {active.map((a) => (
                  <div key={a.id} className="rounded-card border-2 border-danger/40 bg-danger-soft p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-base font-bold text-danger"><AlertTriangle className="h-5 w-5" aria-hidden="true" />{ALERT_CATEGORY_LABEL[a.category]}</p>
                        <p className="mt-1 text-sm text-ink">{a.description}</p>
                        {a.trainingPrecautions ? <p className="mt-1 text-sm font-semibold text-ink">Precautions: {a.trainingPrecautions}</p> : null}
                        <p className="mt-2 text-xs text-ink-2">{ALERT_SOURCE_LABEL[a.source]} · reported by {a.reportedByName} on {formatDate(a.reportedAt, tz)}{a.reviewDate ? ` · review ${formatDate(a.reviewDate)}` : ""}</p>
                      </div>
                      {profile.can.manageAlerts ? (
                        <div className="flex gap-2">
                          <Button size="sm" variant="secondary" onClick={() => setAlertDrawer({ open: true, editing: a })}>Update</Button>
                          <Button size="sm" variant="secondary" onClick={() => setResolving(a)}>Resolve</Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-muted">Coach-entered records of what the member reported. Not a medical diagnosis; no treatment is prescribed here.</p>
            {resolved.length > 0 ? (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-ink-2">Resolved alerts ({resolved.length})</summary>
                <ul className="mt-2 space-y-2">
                  {resolved.map((a) => (
                    <li key={a.id} className="rounded-control border border-line bg-subtle px-3 py-2 text-13 text-muted">
                      <span className="font-semibold text-ink-2">{ALERT_CATEGORY_LABEL[a.category]}</span> — {a.description}
                      <span className="block text-xs">Reported {formatDate(a.reportedAt, tz)} by {a.reportedByName} · resolved {formatDate(a.resolvedAt, tz)} by {a.resolvedByName ?? "—"}{a.resolutionNote ? ` · ${a.resolutionNote}` : ""}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>

          <section aria-label="Training history">
            <SectionTitle title="Training history" count={profile.notes.length} />
            {profile.notes.length === 0 ? <EmptyLine>No training notes yet. The first one starts this member&apos;s shared history.</EmptyLine> : (
              <ol className="space-y-3">
                {profile.notes.map((n) => <NoteItem key={n.id} note={n} tz={tz} canManage={profile.can.manageNotes} onChanged={() => { void load(); void reloadStation(); }} />)}
              </ol>
            )}
            {moreNotes.hasMore ? <Button className="mt-3" variant="secondary" isLoading={moreNotes.loading} onClick={() => void loadOlderNotes()}>Show older notes</Button> : null}
          </section>
        </div>

        <aside id="note" className="order-first xl:order-none">
          {profile.can.writeNotes ? (
            <NoteComposer memberId={profile.member.id} checkInId={profile.todayCheckIn?.id ?? null}
              onSaved={() => { void load(); void reloadStation(); }} />
          ) : null}
        </aside>
      </div>

      <AlertFormDrawer open={alertDrawer.open} editing={alertDrawer.editing} memberId={profile.member.id}
        onClose={() => setAlertDrawer({ open: false, editing: null })}
        onSaved={() => { toast.show("Alert saved."); void load(); void reloadStation(); }} />

      <ResolveDrawer alert={resolving} onClose={() => setResolving(null)} onResolve={resolveAlert} />

      <ConfirmDialog open={checkInConfirm} title={`Check ${profile.member.fullName} in?`}
        description="Use this only when the member was not scanned at reception. It is recorded as a coach check-in under your name."
        confirmLabel="Check in" isLoading={checkingIn} onConfirm={() => void manualCheckIn()} onCancel={() => setCheckInConfirm(false)} />
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-base font-semibold text-ink">{value}</p>
      {hint ? <p className="mt-0.5 truncate text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}

function ResolveDrawer({ alert, onClose, onResolve }: { alert: TrainingAlert | null; onClose: () => void; onResolve: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (alert) setNote(""); }, [alert]);
  return (
    <Drawer open={!!alert} onClose={onClose} title="Resolve training alert"
      subtitle={alert ? `${ALERT_CATEGORY_LABEL[alert.category]} — ${alert.description}` : undefined}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button isLoading={saving} onClick={async () => { setSaving(true); await onResolve(note); setSaving(false); }}>Resolve alert</Button></div>}>
      <TextAreaField label="Resolution note (optional)" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)}
        hint="e.g. Member says the pain is gone. The alert stays in history." />
    </Drawer>
  );
}

/** 15–30 second note: tap the focus, optionally one line, save. Draft and request id survive a lost connection. */
function NoteComposer({ memberId, checkInId, onSaved }: { memberId: string; checkInId: string | null; onSaved: () => void }) {
  const coachId = useAuthStore((s) => s.profileId) ?? "anon";
  const toast = useToast();
  const [focus, setFocus] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [followUp, setFollowUp] = useState(false);
  const [requestId, setRequestId] = useState<string>(() => newRequestId());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = readDraft(coachId, memberId);
    if (d) {
      setFocus(d.trainingFocus);
      setNotes(d.notes);
      setFollowUp(d.followUpRequired);
      setRequestId(d.clientRequestId);
    }
  }, [coachId, memberId]);

  useEffect(() => {
    if (focus.length === 0 && !notes && !followUp) return;
    writeDraft(coachId, memberId, { trainingFocus: focus, notes, followUpRequired: followUp, clientRequestId: requestId, updatedAt: Date.now() });
  }, [coachId, memberId, focus, notes, followUp, requestId]);

  async function save() {
    setSaving(true);
    setError(null);
    const r = await getCoachingModule().addNote.execute({ memberId, trainingFocus: focus, notes, followUpRequired: followUp, clientRequestId: requestId, checkInId });
    setSaving(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    clearDraft(coachId, memberId);
    setFocus([]);
    setNotes("");
    setFollowUp(false);
    setRequestId(newRequestId());
    toast.show(r.value.duplicate ? "This note was already saved." : "Note saved.");
    onSaved();
  }

  return (
    <Card className="sticky top-20 space-y-4 border-2 border-ink/10">
      <div>
        <h2 className="text-base font-bold text-ink">Post-session note</h2>
        <p className="text-13 text-muted">What did the member focus on today? {checkInId ? "Linked to today's check-in." : "No check-in today; the note is still saved."}</p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <FocusPicker value={focus} onChange={setFocus} disabled={saving} />
      <VoiceNoteButton disabled={saving} onText={(t) => setNotes((n) => appendSpokenText(n, t))} />
      <TextAreaField label="Coach note (optional)" value={notes} maxLength={NOTE_MAX_LENGTH} rows={3} dir="auto" onChange={(e) => setNotes(e.target.value)}
        placeholder="e.g. Needs improvement in defensive movement." hint={`${notes.length}/${NOTE_MAX_LENGTH}`} />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-line px-3">
        <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--c-warning))]" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
        <span className="text-sm font-medium text-ink">Needs follow-up next visit</span>
      </label>
      <Button size="lg" className="w-full" isLoading={saving} disabled={focus.length === 0} onClick={() => void save()}>Save note</Button>
    </Card>
  );
}

function NoteItem({ note, tz, canManage, onChanged }: { note: TrainingNote; tz: string; canManage: boolean; onChanged: () => void }) {
  const me = useAuthStore((s) => s.profileId);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const canCorrect = canManage || (note.coachId === me && Date.now() - new Date(note.createdAt).getTime() < 24 * 3_600_000);

  async function clearFollowUp() {
    const r = await getCoachingModule().repo.clearFollowUp(note.id);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    toast.show("Follow-up done.");
    onChanged();
  }

  return (
    <li className="rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{formatDate(note.createdAt, tz)} · <span className="font-normal text-ink-2">{note.coachName}</span></p>
        <div className="flex gap-2">
          {note.correctionCount > 0 ? <Chip className="bg-subtle text-muted">Corrected</Chip> : null}
          {canCorrect ? <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Correct</Button> : null}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {note.trainingFocus.map((f) => <Chip key={f} className="bg-ink text-white">{TRAINING_FOCUS_LABEL[f] ?? f}</Chip>)}
        {note.relatedAlertCategories.map((c) => <Chip key={c} className="bg-danger-soft text-danger">{ALERT_CATEGORY_LABEL[c]}</Chip>)}
      </div>
      {note.notes ? <p className="mt-2 whitespace-pre-line text-sm text-ink-2">{note.notes}</p> : null}
      {note.followUpOpen ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-control bg-warning-soft px-3 py-2">
          <span className="text-13 font-semibold text-warning">Follow-up needed</span>
          <Button size="sm" variant="secondary" onClick={() => void clearFollowUp()}>Mark done</Button>
        </div>
      ) : null}
      <CorrectNoteDrawer open={editing} note={note} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged(); }} />
    </li>
  );
}

function CorrectNoteDrawer({ open, note, onClose, onSaved }: { open: boolean; note: TrainingNote; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [focus, setFocus] = useState<string[]>(note.trainingFocus);
  const [text, setText] = useState(note.notes ?? "");
  const [followUp, setFollowUp] = useState(note.followUpRequired);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setFocus(note.trainingFocus); setText(note.notes ?? ""); setFollowUp(note.followUpRequired); setReason(""); setError(null);
  }, [open, note]);

  async function save() {
    setSaving(true);
    const r = await getCoachingModule().correctNote.execute({ noteId: note.id, memberId: note.memberId, trainingFocus: focus, notes: text, followUpRequired: followUp, reason });
    setSaving(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    toast.show("Correction saved. The original stays in the audit log.");
    onSaved();
  }

  return (
    <Drawer open={open} onClose={onClose} title="Correct training note" subtitle="The original version is kept in the audit log."
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button isLoading={saving} disabled={focus.length === 0} onClick={() => void save()}>Save correction</Button></div>}>
      <div className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FocusPicker value={focus} onChange={setFocus} />
        <TextAreaField label="Coach note" value={text} maxLength={NOTE_MAX_LENGTH} rows={3} dir="auto" onChange={(e) => setText(e.target.value)} />
        <VoiceNoteButton disabled={saving} onText={(t) => setText((n) => appendSpokenText(n, t))} />
        <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} /><span className="text-sm">Needs follow-up</span></label>
        <TextField label="Reason for the correction" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Drawer>
  );
}
