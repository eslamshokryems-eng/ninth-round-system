"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ALERT_CATEGORIES,
  ALERT_CATEGORY_LABEL,
  ALERT_SOURCE_LABEL,
  ALERT_TEXT_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  TRAINING_FOCUS,
  TRAINING_FOCUS_LABEL,
  appendSpokenText,
  cardTone,
  type AlertSource,
  type CheckInCard,
  type CardTone,
  type TrainingAlert,
  type TrainingFocus,
} from "@9thround/coaching";
import { getCoachingModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { Button } from "../../components/ui/button";
import { Drawer } from "../../components/ui/drawer";
import { TextAreaField } from "../../components/ui/text-field";
import { DateField } from "../../components/ui/date-field";
import { Alert } from "../../components/ui/alert";
import { AlertTriangle, Check, ChevronRight, ClipboardList } from "../../components/ui/icons";
import { formatMonthYear, formatTime, relativeDays } from "./format";
import { newRequestId } from "./note-drafts";
import { VoiceNoteButton } from "./voice-note";

export const TONE_STYLE: Record<CardTone, { bar: string; chip: string; label: string }> = {
  alert: { bar: "bg-danger", chip: "bg-danger-soft text-danger", label: "Active alert" },
  follow_up: { bar: "bg-warning", chip: "bg-warning-soft text-warning", label: "Follow-up" },
  clear: { bar: "bg-success", chip: "bg-success-soft text-success", label: "No alerts" },
};

export function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-xs font-semibold ${className}`}>{children}</span>;
}

export function SourceChip({ source }: { source: "reception" | "coach" }) {
  return <Chip className={source === "coach" ? "bg-info-soft text-info" : "bg-subtle text-ink-2"}>{source === "coach" ? "Coach check-in" : "Reception"}</Chip>;
}

/**
 * One member on the station list. The top of the card opens the profile; its one brief line (member since · visit
 * count · last focus) and the alert chips are what a coach needs in five seconds. Below it, a quick note saves in
 * one tap with today's workout or "same as last time".
 */
export function CheckInCardRow({ card, timeZone, quickNote }: {
  card: CheckInCard;
  timeZone: string;
  quickNote?: { dailyFocus: TrainingFocus[] | null; onSaved: (checkInId: string) => void } | null;
}) {
  const tone = cardTone(card);
  const t = TONE_STYLE[tone];
  const lastFocus = card.visits.latestFocus.map((f) => TRAINING_FOCUS_LABEL[f] ?? f).join(", ");
  return (
    <div className="relative flex overflow-hidden rounded-card border border-line bg-surface shadow-xs">
      <span className={`w-1.5 flex-shrink-0 ${t.bar}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <Link href={`/smart-coach/members/${card.memberId}`}
          className="group flex min-h-[72px] items-center gap-3 px-4 py-3 transition-colors hover:bg-subtle/60 active:bg-subtle">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-base font-semibold text-ink">{card.memberName}</p>
              <span className="text-xs text-muted">{card.memberCode}</span>
              <span className="text-xs font-semibold tabular-nums text-ink-2">{formatTime(card.checkedInAt, timeZone)}</span>
              {card.source === "coach" ? <SourceChip source="coach" /> : null}
            </div>
            <p className="mt-0.5 truncate text-13 text-muted">
              {card.memberSince ? <>Since {formatMonthYear(card.memberSince)} · </> : null}
              {card.visits.totalVisits} visit{card.visits.totalVisits === 1 ? "" : "s"}
              {" · "}{lastFocus ? <>Last: <span className="font-medium text-ink-2">{lastFocus}</span></> : "No notes yet"}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {card.activeAlerts.map((a, i) => (
                <Chip key={i} className="bg-danger-soft text-danger"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{ALERT_CATEGORY_LABEL[a.category] ?? a.category}</Chip>
              ))}
              {card.followUpOpen ? <Chip className="bg-warning-soft text-warning">Follow-up</Chip> : null}
              {card.hasNoteToday ? <Chip className="bg-success-soft text-success"><Check className="h-3 w-3" aria-hidden="true" />Note added</Chip> : null}
            </div>
          </div>
          <ChevronRight className="h-5 w-5 flex-shrink-0 text-muted group-hover:text-ink" aria-hidden="true" />
        </Link>
        {quickNote && !card.hasNoteToday ? <QuickNote card={card} dailyFocus={quickNote.dailyFocus} onSaved={quickNote.onSaved} /> : null}
      </div>
    </div>
  );
}

/** Save a note from the card itself: focus pre-selected from today's workout, or one tap "same as last time". */
function QuickNote({ card, dailyFocus, onSaved }: { card: CheckInCard; dailyFocus: TrainingFocus[] | null; onSaved: (checkInId: string) => void }) {
  const [focus, setFocus] = useState<TrainingFocus[]>(dailyFocus ?? []);
  const [touched, setTouched] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(newRequestId);
  const last = card.visits.latestFocus;

  useEffect(() => { if (!touched) setFocus(dailyFocus ?? []); }, [dailyFocus, touched]);

  async function save(trainingFocus: TrainingFocus[]) {
    if (trainingFocus.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    const r = await getCoachingModule().addNote.execute({
      memberId: card.memberId, trainingFocus, notes: text.trim(), followUpRequired: false, clientRequestId: requestId, checkInId: card.checkInId,
    });
    setBusy(false);
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    onSaved(card.checkInId);
  }

  return (
    <div className="border-t border-line bg-subtle/40 px-4 py-2.5">
      <div role="group" aria-label={`Quick note for ${card.memberName}`} className="flex flex-wrap items-center gap-1.5">
        {TRAINING_FOCUS.map((f) => {
          const on = focus.includes(f);
          return (
            <button key={f} type="button" aria-pressed={on} disabled={busy}
              onClick={() => { setTouched(true); setFocus(on ? focus.filter((x) => x !== f) : [...focus, f]); }}
              className={`min-h-9 rounded-pill border px-3 text-13 font-semibold transition-colors disabled:opacity-50 ${
                on ? "border-brand bg-brand text-white" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}>
              {TRAINING_FOCUS_LABEL[f]}
            </button>
          );
        })}
      </div>
      {text ? (
        <textarea dir="auto" rows={2} value={text} maxLength={NOTE_MAX_LENGTH} disabled={busy} aria-label={`Note for ${card.memberName}`}
          onChange={(e) => setText(e.target.value)} className="ui-field mt-2 min-h-[56px] w-full text-sm" />
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <VoiceNoteButton compact disabled={busy} onText={(t) => setText((n) => appendSpokenText(n, t))} />
        <Button size="sm" isLoading={busy} disabled={focus.length === 0} onClick={() => void save(focus)}>
          <Check className="h-4 w-4" aria-hidden="true" />Save note
        </Button>
        {last.length ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save(last)}>Same as last time</Button>
        ) : null}
        {error ? <span className="text-13 text-danger">{error}</span> : null}
      </div>
    </div>
  );
}

export function FocusPicker({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Training focus" className="flex flex-wrap gap-2">
      {TRAINING_FOCUS.map((f) => {
        const on = value.includes(f);
        return (
          <button key={f} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== f) : [...value, f])}
            className={`min-h-11 rounded-pill border px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${
              on ? "border-brand bg-brand text-white" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}>
            {TRAINING_FOCUS_LABEL[f]}
          </button>
        );
      })}
    </div>
  );
}

export function SectionTitle({ title, count, action, tone }: { title: string; count?: number; action?: React.ReactNode; tone?: "danger" | "warning" }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className={`flex items-center gap-2 text-sm font-bold uppercase tracking-[0.08em] ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-ink"}`}>
        {title}
        {count !== undefined ? <span className="rounded-pill bg-subtle px-2 py-0.5 text-xs text-ink-2">{count}</span> : null}
      </h2>
      {action}
    </div>
  );
}

export function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="flex items-center gap-2 rounded-control border border-dashed border-line px-3 py-4 text-sm text-muted"><ClipboardList className="h-4 w-4" aria-hidden="true" />{children}</p>;
}

export function LastSeen({ iso }: { iso: string | null }) {
  return <span>{relativeDays(iso)}</span>;
}

/**
 * Report or edit a training alert. Wording keeps it a coach's record of what the member said, never a diagnosis.
 */
export function AlertFormDrawer({ open, onClose, memberId, editing, onSaved }: {
  open: boolean;
  onClose: () => void;
  memberId: string;
  editing: TrainingAlert | null;
  onSaved: (alert: TrainingAlert) => void;
}) {
  const [category, setCategory] = useState<string>("knee");
  const [description, setDescription] = useState("");
  const [precautions, setPrecautions] = useState("");
  const [source, setSource] = useState<AlertSource>("member_reported");
  const [reviewDate, setReviewDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCategory(editing?.category ?? "knee");
    setDescription(editing?.description ?? "");
    setPrecautions(editing?.trainingPrecautions ?? "");
    setSource(editing?.source ?? "member_reported");
    setReviewDate(editing?.reviewDate ?? "");
    setError(null);
  }, [open, editing]);

  async function save() {
    setSaving(true);
    setError(null);
    const input = { category, description, trainingPrecautions: precautions, source, reviewDate: reviewDate || null };
    const coaching = getCoachingModule();
    const result = editing
      ? await coaching.updateAlert.execute({ ...input, alertId: editing.id })
      : await coaching.reportAlert.execute({ ...input, memberId });
    setSaving(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return;
    }
    onSaved(result.value);
    onClose();
  }

  return (
    <Drawer open={open} onClose={onClose} title={editing ? "Update training alert" : "Report a training limitation"}
      subtitle="Record what the member told you. This is not a medical diagnosis and does not prescribe treatment."
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button isLoading={saving} onClick={() => void save()}>{editing ? "Save changes" : "Save alert"}</Button></div>}>
      <div className="space-y-5">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div>
          <p className="mb-2 text-13 font-medium text-ink-2">Body area</p>
          <div className="flex flex-wrap gap-2">
            {ALERT_CATEGORIES.map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
                className={`min-h-11 rounded-pill border px-4 text-sm font-semibold ${category === c ? "border-danger bg-danger text-white" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}>
                {ALERT_CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </div>
        <TextAreaField label="What did the member report?" value={description} maxLength={ALERT_TEXT_MAX_LENGTH} rows={3}
          onChange={(e) => setDescription(e.target.value)} hint="e.g. Pain in the right knee on deep squats since last week." />
        <TextAreaField label="Training precautions (optional)" value={precautions} maxLength={ALERT_TEXT_MAX_LENGTH} rows={2}
          onChange={(e) => setPrecautions(e.target.value)} hint="e.g. No jumping lunges; keep squats shallow." />
        <fieldset>
          <legend className="mb-2 text-13 font-medium text-ink-2">Source</legend>
          <div className="flex flex-wrap gap-2">
            {(["member_reported", "clinician_diagnosed"] as AlertSource[]).map((s) => (
              <button key={s} type="button" aria-pressed={source === s} onClick={() => setSource(s)}
                className={`min-h-11 rounded-control border px-4 text-sm font-medium ${source === s ? "border-ink bg-ink text-white" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}>
                {ALERT_SOURCE_LABEL[s]}
              </button>
            ))}
          </div>
        </fieldset>
        <DateField label="Review date (optional)" value={reviewDate} onChange={setReviewDate} hint="On this day it shows as a follow-up on the station." />
      </div>
    </Drawer>
  );
}
