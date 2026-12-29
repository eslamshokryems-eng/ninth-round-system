"use client";

import { useMemo, useState } from "react";
import { BULK_LIMIT, WHATSAPP_TEMPLATES, fillTemplate, whatsappLink } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { SelectField } from "../../components/ui/select-field";
import { TextAreaField } from "../../components/ui/text-field";

export interface QueueMember {
  memberId: string;
  fullName: string;
  phone: string;
  endDate: string | null;
  branch: string | null;
}

/**
 * WhatsApp send queue (no WhatsApp API): pick a template, then open each member's wa.me link with the text filled in.
 * "Sent, next" logs the message on the member (and their lead) and moves on. One member = a single-row send;
 * more than one = a bulk queue with a batch id, which the database allows for managers and sales only, 200 at most.
 */
export function WhatsAppQueue({ members, onClose }: { members: QueueMember[]; onClose: (sent: number) => void }) {
  const [templateKey, setTemplateKey] = useState(WHATSAPP_TEMPLATES[0]?.key ?? "custom");
  const [text, setText] = useState(WHATSAPP_TEMPLATES[0]?.text ?? "");
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const batchId = useMemo(() => (members.length > 1 ? crypto.randomUUID() : null), [members.length]);
  const queue = members.slice(0, BULK_LIMIT);
  const current = queue[index] ?? null;
  const message = current ? fillTemplate(text, { fullName: current.fullName, endDate: current.endDate, branch: current.branch }, formatDate) : "";
  const link = current ? whatsappLink(current.phone, message) : null;
  const done = started && index >= queue.length;

  function pickTemplate(key: string) {
    setTemplateKey(key);
    setText(WHATSAPP_TEMPLATES.find((t) => t.key === key)?.text ?? "");
  }

  function next(wasSent: boolean) {
    if (wasSent) setSent((n) => n + 1);
    else setSkipped((n) => n + 1);
    setOpened(false);
    setError(null);
    setIndex((i) => i + 1);
  }

  async function markSent() {
    if (!current) return;
    setIsSaving(true);
    const result = await getReceptionModule().memberContacts.logWhatsApp({
      memberId: current.memberId,
      templateKey,
      text: message,
      batchId,
    });
    setIsSaving(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return;
    }
    next(true);
  }

  return (
    <Card className="space-y-4 border-success/40" data-testid="whatsapp-queue">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">
          WhatsApp {queue.length === 1 ? `to ${queue[0]?.fullName}` : `queue · ${queue.length} members`}
        </h2>
        <Button size="sm" variant="ghost" onClick={() => onClose(sent)}>
          Close
        </Button>
      </div>
      {members.length > BULK_LIMIT ? (
        <p className="text-sm text-warning">Only the first {BULK_LIMIT} members are in this queue.</p>
      ) : null}

      {!started ? (
        <>
          <SelectField label="Template" value={templateKey} onChange={(e) => pickTemplate(e.target.value)}>
            {WHATSAPP_TEMPLATES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </SelectField>
          <TextAreaField
            label="Message ({first_name}, {end_date} and {branch} are filled in for each member)"
            value={text}
            maxLength={1500}
            onChange={(e) => setText(e.target.value)}
          />
          {queue[0] ? (
            <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink" data-testid="whatsapp-preview">
              {fillTemplate(text, { fullName: queue[0].fullName, endDate: queue[0].endDate, branch: queue[0].branch }, formatDate) || "…"}
            </p>
          ) : null}
          <Button disabled={!text.trim()} onClick={() => setStarted(true)}>
            Start
          </Button>
        </>
      ) : done ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-success">
            Done: {sent} sent{skipped ? `, ${skipped} skipped` : ""}.
          </p>
          <Button onClick={() => onClose(sent)}>Close</Button>
        </div>
      ) : current ? (
        <div className="space-y-3">
          <p className="text-xs text-muted">
            {index + 1} of {queue.length} · {sent} sent
          </p>
          <div className="h-1.5 w-full rounded-full bg-subtle">
            <div className="h-1.5 rounded-full bg-success" style={{ width: `${(index / queue.length) * 100}%` }} />
          </div>
          <p className="text-sm font-medium text-ink">
            {current.fullName} · {current.phone}
          </p>
          <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink">{message}</p>
          {link ? (
            <div className="flex flex-wrap gap-2">
              <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
                <Button type="button" variant={opened ? "secondary" : "primary"}>
                  Open WhatsApp
                </Button>
              </a>
              <Button type="button" variant={opened ? "primary" : "secondary"} isLoading={isSaving} onClick={() => void markSent()}>
                Sent, next
              </Button>
              <Button type="button" variant="ghost" onClick={() => next(false)}>
                Skip
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <p className="text-sm text-warning">This phone number is not a WhatsApp-ready Egyptian mobile.</p>
              <Button type="button" variant="ghost" onClick={() => next(false)}>
                Skip
              </Button>
            </div>
          )}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
