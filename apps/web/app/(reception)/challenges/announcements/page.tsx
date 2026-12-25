"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ANNOUNCEMENT_IMAGE_TYPES,
  MAX_ANNOUNCEMENT_BODY_LENGTH,
  MAX_ANNOUNCEMENT_TITLE_LENGTH,
  type ChallengeBranchOption,
  type ChallengeListItem,
  type SendableAnnouncementKind,
  type SentAnnouncement,
} from "@9thround/challenges";
import { AnnouncementCard } from "../../../../src/features/announcements/announcement-card";
import { useAuthStore } from "../../../../src/features/auth/store";
import { formatDate, formatDateTime } from "../../../../src/features/challenges/presentation";
import { getChallengesModule } from "../../../../src/lib/composition-root";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { ConfirmDialog } from "../../../../src/components/ui/confirm-dialog";
import { EmptyState } from "../../../../src/components/ui/empty-state";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { SectionHeader } from "../../../../src/components/ui/section-header";
import { SelectField } from "../../../../src/components/ui/select-field";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextAreaField, TextField } from "../../../../src/components/ui/text-field";

const EMPTY = {
  kind: "offer" as SendableAnnouncementKind,
  title: "",
  body: "",
  partnerName: "",
  discountCode: "",
  linkUrl: "",
  challengeId: "",
  branchId: "",
  endsOn: "",
};
const plural = (count: number) => `${count} member${count === 1 ? "" : "s"}`;

/**
 * Offers and news for members, sent to the bell in their own account.
 * Branch Manager (own branch) and Super Admin. The database decides who may
 * send and who receives: an offer reaches only members who agreed to offers.
 */
export default function AnnouncementsPage() {
  const role = useAuthStore((state) => state.role);
  const status = useAuthStore((state) => state.status);
  const maySend = role === "branch_manager" || role === "super_admin";

  const [form, setForm] = useState(EMPTY);
  const [image, setImage] = useState<File | null>(null);
  const [imageKey, setImageKey] = useState(0);
  const [reach, setReach] = useState<number | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [sent, setSent] = useState<SentAnnouncement[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [stopping, setStopping] = useState<SentAnnouncement | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const [challenges, setChallenges] = useState<ChallengeListItem[]>([]);
  const [branches, setBranches] = useState<ChallengeBranchOption[]>([]);

  const update = (key: keyof typeof EMPTY, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const loadSent = useCallback(async () => {
    const result = await getChallengesModule().announcements.listSent();
    setListError(result.isErr ? result.error.message : null);
    if (result.isOk) setSent(result.value);
  }, []);

  useEffect(() => {
    if (!maySend) return;
    void loadSent();
    void getChallengesModule()
      .listChallenges.execute()
      .then((result) => result.isOk && setChallenges(result.value.filter((c) => c.status !== "draft" && c.status !== "published")));
    void getChallengesModule()
      .listChallengeBranches.execute()
      .then((result) => result.isOk && setBranches(result.value));
  }, [maySend, loadSent]);

  const audience = useMemo(
    () => ({ kind: form.kind, challengeId: form.challengeId || null, branchId: form.branchId || null }),
    [form.kind, form.challengeId, form.branchId],
  );
  useEffect(() => {
    if (!maySend) return;
    let isStale = false;
    setReach(null);
    void getChallengesModule()
      .announcements.countReach(audience)
      .then((result) => {
        if (!isStale && result.isOk) setReach(result.value);
      });
    return () => {
      isStale = true;
    };
  }, [maySend, audience]);

  const imagePreview = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);

  const sentThisWeek = sent?.filter((row) => row.kind !== "competition" && Date.now() - new Date(row.createdAt).getTime() < 7 * 86_400_000).length ?? 0;
  /** The end of the chosen day on this computer's clock. */
  const expiresAt = form.endsOn ? new Date(`${form.endsOn}T23:59:59`).toISOString() : null;

  if (status === "hydrating") return null;
  if (!maySend) {
    return (
      <div className="space-y-6">
        <PageHeader title="Offers & notifications" subtitle="Competitions" />
        <Card className="p-4 text-sm text-muted">Only a Branch Manager or Super Admin can send offers and news.</Card>
      </div>
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIsConfirming(true);
  }

  async function send() {
    setIsSending(true);
    const { announcements } = getChallengesModule();
    const upload = image ? await announcements.uploadImage(image) : null;
    const result = upload?.isErr
      ? upload
      : await announcements.publish({
          ...audience,
          title: form.title,
          body: form.body,
          partnerName: form.partnerName,
          discountCode: form.discountCode,
          linkUrl: form.linkUrl,
          imagePath: upload?.isOk ? upload.value : null,
          expiresAt,
        });
    setIsSending(false);
    setIsConfirming(false);
    if (result.isErr) {
      setError(result.error.message);
      return;
    }
    setNotice(`"${form.title.trim()}" was sent.`);
    setForm(EMPTY);
    setImage(null);
    setImageKey((key) => key + 1);
    await loadSent();
  }

  async function stop() {
    if (!stopping) return;
    setIsStopping(true);
    const result = await getChallengesModule().announcements.withdraw(stopping.id);
    setIsStopping(false);
    setStopping(null);
    if (result.isErr) setListError(result.error.message);
    else await loadSent();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Offers & notifications"
        subtitle="Send to the bell in your members' accounts"
        action={
          <Link href="/challenges" className="text-sm text-gold underline">
            Back to Competitions
          </Link>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <SectionHeader title="New message" subtitle="Opening a competition for registration is announced by itself; no need to write it here." />
          <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <SelectField label="Type" value={form.kind} onChange={(e) => update("kind", e.target.value)}>
                <option value="offer">Offer or discount</option>
                <option value="news">Gym news</option>
              </SelectField>
              <p className="text-xs text-muted">
                {form.kind === "offer" ? "Only members who agreed to receive offers." : "Every member. Use it for gym news, not for discounts."}
              </p>
            </div>
            <TextField label="Title" dir="auto" value={form.title} onChange={(e) => update("title", e.target.value)} minLength={2} maxLength={MAX_ANNOUNCEMENT_TITLE_LENGTH} placeholder="20% off sports food" required />
            <TextAreaField label="Message" dir="auto" value={form.body} onChange={(e) => update("body", e.target.value)} maxLength={MAX_ANNOUNCEMENT_BODY_LENGTH} rows={4} />
            {form.kind === "offer" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Place (optional)" dir="auto" value={form.partnerName} onChange={(e) => update("partnerName", e.target.value)} maxLength={80} placeholder="Where the discount works" />
                <TextField label="Discount code (optional)" value={form.discountCode} onChange={(e) => update("discountCode", e.target.value)} maxLength={40} placeholder="9ROUND20" />
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Link (optional)" type="url" pattern="https://.*" title="Starts with https://" value={form.linkUrl} onChange={(e) => update("linkUrl", e.target.value)} maxLength={500} placeholder="https://" />
              <TextField label="Last day (optional)" type="date" value={form.endsOn} onChange={(e) => update("endsOn", e.target.value)} hint="It disappears after this day." />
            </div>
            <TextField
              key={imageKey}
              label="Picture (optional)"
              type="file"
              accept={Object.keys(ANNOUNCEMENT_IMAGE_TYPES).join(",")}
              hint="JPG, PNG or WebP, up to 3 MB."
              onChange={(e) => setImage(e.target.files?.[0] ?? null)}
            />
            <SelectField label="Send to" value={form.challengeId} onChange={(e) => update("challengeId", e.target.value)}>
              <option value="">All members</option>
              {challenges.map((challenge) => (
                <option key={challenge.id} value={challenge.id}>
                  Athletes in {challenge.title}
                </option>
              ))}
            </SelectField>
            {role === "super_admin" && branches.length > 1 ? (
              <SelectField label="Branch" value={form.branchId} onChange={(e) => update("branchId", e.target.value)}>
                <option value="">All branches</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </SelectField>
            ) : null}

            <p className="text-sm text-ink-2" data-testid="reach">
              {reach === null ? "Counting members…" : reach === 0 ? "Nobody matches yet. Members who join later will still see it." : `Reaches ${plural(reach)} now.`}
            </p>
            {sentThisWeek >= 2 ? (
              <p className="text-sm text-warning">You already sent {sentThisWeek} messages this week. Too many and members stop reading them.</p>
            ) : null}
            {error ? <p className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" role="alert">{error}</p> : null}
            {notice ? <p className="rounded-lg border border-success/40 bg-success/5 p-3 text-sm text-success" role="status">{notice}</p> : null}
            <Button type="submit">Send</Button>
          </form>
        </Card>

        <div className="space-y-2">
          <p className="text-13 font-medium text-muted">What members see</p>
          <AnnouncementCard
            item={{
              kind: form.kind,
              title: form.title || "Title",
              body: form.body,
              partnerName: form.partnerName || null,
              discountCode: form.discountCode || null,
              linkUrl: form.linkUrl || null,
              imageUrl: imagePreview,
              challengeId: null,
              expiresAt,
            }}
          />
        </div>
      </div>

      <Card>
        <SectionHeader title="Sent" subtitle="How many members each message is for, and how many have seen it" />
        <div className="mt-4">
          {listError ? <EmptyState message={listError} variant="error" actionLabel="Try again" onAction={() => void loadSent()} /> : null}
          {!listError && sent?.length === 0 ? <EmptyState message="Nothing sent yet." /> : null}
          <ul className="divide-y divide-line">
            {sent?.map((row) => {
              const hasEnded = row.withdrawnAt !== null || (row.expiresAt !== null && new Date(row.expiresAt) <= new Date());
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="sent-row">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span dir="auto" className="font-medium text-ink">{row.title}</span>
                      <StatusBadge
                        label={row.withdrawnAt ? "Stopped" : hasEnded ? "Ended" : row.kind === "competition" ? "Automatic" : row.kind === "offer" ? "Offer" : "News"}
                        tone={hasEnded ? "neutral" : row.kind === "competition" ? "success" : row.kind === "offer" ? "brand" : "info"}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {formatDateTime(row.createdAt)}
                      {row.audience ? ` · athletes in ${row.audience}` : ""}
                      {row.expiresAt && !hasEnded ? ` · until ${formatDate(row.expiresAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-sm text-ink-2">
                      Seen by <strong>{row.seen}</strong> of {row.reach}
                    </span>
                    {hasEnded ? null : (
                      <Button variant="ghost" aria-label={`Stop ${row.title}`} onClick={() => setStopping(row)}>
                        Stop
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Card>

      <ConfirmDialog
        open={isConfirming}
        title={`Send to ${reach === null ? "members" : plural(reach)}?`}
        description="It appears in their accounts straight away. You can stop it later, but not edit it."
        confirmLabel="Send now"
        isLoading={isSending}
        onConfirm={() => void send()}
        onCancel={() => setIsConfirming(false)}
      />
      <ConfirmDialog
        open={stopping !== null}
        title={`Stop "${stopping?.title ?? ""}"?`}
        description="It disappears from every member's account."
        confirmLabel="Stop it"
        tone="danger"
        isLoading={isStopping}
        onConfirm={() => void stop()}
        onCancel={() => setStopping(null)}
      />
    </div>
  );
}
