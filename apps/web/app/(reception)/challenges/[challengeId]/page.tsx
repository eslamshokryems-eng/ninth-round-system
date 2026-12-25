"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type {
  ChallengeDetail,
  ChallengeLeaderboardEntry,
  ChallengeParticipantRow,
  ChallengeResultRow, ChallengeResultReviewRow } from "@9thround/challenges";
import type { TrainerSummary } from "@9thround/reception";
import { useAuthStore } from "../../../../src/features/auth/store";
import { getChallengesModule, getReceptionModule } from "../../../../src/lib/composition-root";
import { Avatar } from "../../../../src/components/ui/avatar";
import { Card } from "../../../../src/components/ui/card";
import { Button } from "../../../../src/components/ui/button";
import { TextField } from "../../../../src/components/ui/text-field";
import { SelectField } from "../../../../src/components/ui/select-field";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { ConfirmDialog } from "../../../../src/components/ui/confirm-dialog";
import { QrCodeImage } from "../../../../src/components/ui/qr-code";
import { SectionHeader } from "../../../../src/components/ui/section-header";
import { EmptyState } from "../../../../src/components/ui/empty-state";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { SkeletonTable } from "../../../../src/components/ui/loading-skeleton";
import {
  canManageChallengeLifecycle,
  challengeStatusActionLabel,
  challengeStatusNeedsConfirmation,
  nextChallengeStatus,
  canReviewResults,
  challengeStatusTone,
  formatDate,
  formatDateTime,
  humanize,
  isRegistrationOpen,
  participantStatusTone,
  resultStatusTone,
  scopeLabel,
  toDateTimeLocalValue,
} from "../../../../src/features/challenges/presentation";

/** How often an open page picks up new athletes and results. */
const REFRESH_MS = 15_000;

/**
 * One competition: its rules, its roster, the review desk and the
 * standings.
 *
 * Every action here calls the module's use case, which calls the RPC that
 * owns the rule — this page never decides whether something is allowed,
 * it only avoids offering buttons the server would certainly refuse, and
 * surfaces the server's own message when it does refuse. That is why a
 * failed action shows the database's wording rather than a generic
 * "something went wrong".
 */
export default function ChallengeDetailPage() {
  const params = useParams<{ challengeId: string }>();
  const challengeId = params?.challengeId ?? "";
  const role = useAuthStore((state) => state.role);
  const profileId = useAuthStore((state) => state.profileId);
  const branchId = useAuthStore((state) => state.branchId);

  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [participants, setParticipants] = useState<ChallengeParticipantRow[]>([]);
  const [photos, setPhotos] = useState<ReadonlyMap<string, string>>(new Map());
  const [photoToRemove, setPhotoToRemove] = useState<ChallengeParticipantRow | null>(null);
  const [results, setResults] = useState<ChallengeResultRow[]>([]);
  const [reviews, setReviews] = useState<ChallengeResultReviewRow[]>([]);
  const [leaderboard, setLeaderboard] = useState<ChallengeLeaderboardEntry[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const mayReview = canReviewResults(role, detail?.scope ?? "BRANCH");
  const [approvedCoachIds, setApprovedCoachIds] = useState<string[]>([]);
  const [rosterSearch, setRosterSearch] = useState("");
  const isCompetitionCoach = role === "coach" && !!profileId && approvedCoachIds.includes(profileId);
  const [confirmingStatus, setConfirmingStatus] = useState(false);
  const [statusReason, setStatusReason] = useState("");

  const load = useCallback(async (options?: { quiet: boolean }) => {
    if (!challengeId) return;
    const quiet = options?.quiet ?? false;
    if (!quiet) {
      setIsLoading(true);
      setLoadError(null);
    }
    const challengesModule = getChallengesModule();
    const [detailResult, participantsResult, resultsResult, leaderboardResult, reviewsResult, coachesResult] = await Promise.all([
      challengesModule.getChallengeDetail.execute(challengeId),
      challengesModule.listChallengeParticipants.execute(challengeId),
      challengesModule.listChallengeResults.execute(challengeId),
      challengesModule.getChallengeLeaderboard.execute(challengeId),
      challengesModule.listChallengeResultReviews.execute(challengeId),
      challengesModule.listChallengeCoaches.execute(challengeId),
    ]);

    // A failed background refresh keeps what is on the screen.
    if (quiet && [detailResult, participantsResult, resultsResult, leaderboardResult, reviewsResult, coachesResult].some((r) => r.isErr)) return;
    if (detailResult.isErr) {
      setLoadError(detailResult.error.message);
      setIsLoading(false);
      return;
    }
    setDetail(detailResult.value);
    setParticipants(participantsResult.isOk ? participantsResult.value : []);
    setResults(resultsResult.isOk ? resultsResult.value : []);
    setReviews(reviewsResult.isOk ? reviewsResult.value : []);
    setLeaderboard(leaderboardResult.isOk ? leaderboardResult.value : []);
    setApprovedCoachIds(coachesResult.isOk ? coachesResult.value : []);
    setIsLoading(false);
  }, [challengeId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Photos are fetched when the roster changes, not on every refresh.
  const rosterKey = participants.map((p) => p.participantProfileId).sort().join();
  useEffect(() => {
    if (!rosterKey) return;
    void getChallengesModule()
      .memberPhotos.listFor(rosterKey.split(","))
      .then((result) => {
        if (result.isOk) setPhotos(result.value);
      });
  }, [rosterKey]);

  // Athletes enter from their own phones and coaches record results at the
  // same time, so the page keeps itself up to date.
  const isIdle = busyKey === null && !isLoading;
  useEffect(() => {
    if (!isIdle) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load({ quiet: true });
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isIdle, load]);

  // The coaches who may be put on this competition's list: those of its own
  // branch(es), or every branch when it is open to all.
  const [coachOptions, setCoachOptions] = useState<TrainerSummary[]>([]);
  const mayManage = detail !== null && canManageChallengeLifecycle(role, detail, branchId);
  const coachBranchKey = detail === null ? "" : detail.scope === "GLOBAL" ? "all" : [detail.branchId, ...detail.openBranchIds].filter(Boolean).join(",");
  useEffect(() => {
    if (!mayManage || coachBranchKey === "") return;
    let isStale = false;
    void (async () => {
      let ids = coachBranchKey.split(",");
      if (coachBranchKey === "all") {
        const branches = await getChallengesModule().listChallengeBranches.execute();
        ids = branches.isOk ? branches.value.map((branch) => branch.id) : [];
      }
      const lists = await Promise.all(ids.map((id) => getReceptionModule().listTrainers.execute(id)));
      const byId = new Map(lists.flatMap((list) => (list.isOk ? list.value : [])).map((coach) => [coach.trainerId, coach]));
      if (!isStale) setCoachOptions([...byId.values()].sort((a, b) => a.fullName.localeCompare(b.fullName)));
    })();
    return () => {
      isStale = true;
    };
  }, [mayManage, coachBranchKey]);

  const visibleParticipants = useMemo(() => {
    const wanted = rosterSearch.trim().toLowerCase();
    return wanted === "" ? participants : participants.filter((p) => (p.displayName ?? "").toLowerCase().includes(wanted));
  }, [participants, rosterSearch]);

  const pendingResults = useMemo(() => results.filter((r) => r.status === "pending"), [results]);
  const pendingCorrections = useMemo(() => results.filter((r) => r.status === "correction_pending"), [results]);

  async function run(key: string, action: () => Promise<{ isErr: boolean; error?: { message: string } }>, successText: string) {
    setBusyKey(key);
    setActionError(null);
    setActionNotice(null);
    const result = await action();
    setBusyKey(null);
    if (result.isErr) {
      setActionError(result.error?.message ?? "The action was refused.");
      return;
    }
    setActionNotice(successText);
    await load();
  }

  async function removePhoto(participant: ChallengeParticipantRow) {
    const id = participant.participantProfileId;
    await run(
      "remove-photo",
      async () => {
        const result = await getChallengesModule().memberPhotos.removeFor(id);
        if (result.isOk) setPhotos((current) => new Map([...current].filter(([key]) => key !== id)));
        return result;
      },
      "Photo removed.",
    );
    setPhotoToRemove(null);
  }

  /** Mirrors may_record_challenge_result(); the database decides. */
  function mayRecordFor(participant: ChallengeParticipantRow): boolean {
    return role === "coach" && (isCompetitionCoach || participant.designatedCoachId === profileId);
  }

  async function openToMembers(challenge: ChallengeDetail) {
    const { setChallengeStatus } = getChallengesModule();
    if (challenge.status === "draft") {
      const published = await setChallengeStatus.execute({
        challengeId: challenge.id,
        currentStatus: "draft",
        nextStatus: "published",
        reason: "",
      });
      if (published.isErr) {
        await load();
        return published;
      }
    }
    const opened = await setChallengeStatus.execute({
      challengeId: challenge.id,
      currentStatus: "published",
      nextStatus: "registration_open",
      reason: "",
    });
    // Show the step that did succeed, so the button continues from there.
    if (opened.isErr) await load();
    return opened;
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Competition" subtitle="Loading…" />
        <Card className="p-5">
          <table className="w-full">
            <tbody>
              {/* SkeletonTable emits bare <tr> rows, so it has to sit
                  inside a table — putting it straight in a <div> is a
                  hydration error. */}
              <SkeletonTable rows={5} columns={4} />
            </tbody>
          </table>
        </Card>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Competition" />
        <Card className="p-5">
          <EmptyState message={loadError} variant="error" actionLabel="Try again" onAction={() => void load()} />
        </Card>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-6">
        <PageHeader title="Competition" />
        <Card className="p-5">
          <EmptyState message="This competition does not exist, or it is a draft you do not have access to." />
        </Card>
        <Link href="/challenges" className="text-sm text-gold underline">
          Back to competitions
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.title}
        subtitle={`${humanize(detail.category)} · ${scopeLabel(detail.scope)}`}
        action={<StatusBadge label={humanize(detail.status)} tone={challengeStatusTone(detail.status)} />}
      />

      <Link href="/challenges" className="inline-block text-sm text-gold underline">
        ← All competitions
      </Link>

      {actionNotice ? (
        <Card className="border-success/40 bg-success/5 p-4 text-sm text-success" role="status">
          {actionNotice}
        </Card>
      ) : null}
      {actionError ? (
        <Card className="border-danger/40 bg-danger/5 p-4 text-sm text-danger" role="alert">
          {actionError}
        </Card>
      ) : null}

      {/* ---------------- Lifecycle ---------------- */}
      {detail && canManageChallengeLifecycle(role, detail, branchId) && nextChallengeStatus(detail.status) ? (
        (() => {
          const next = nextChallengeStatus(detail.status)!;
          const needsConfirm = challengeStatusNeedsConfirmation(next);
          // Draft and Published look the same to a member (nothing to join), so
          // both are one button: it takes the remaining steps in order. If the
          // second step fails, the competition stays Published and the same
          // button finishes the job.
          if (next === "published" || next === "registration_open") {
            const registrationOver = new Date(detail.registrationEndAt).getTime() <= Date.now();
            return (
              <Card className="border-danger/40 p-5" data-testid="lifecycle-card">
                <SectionHeader
                  title="Members cannot join yet"
                  subtitle={
                    registrationOver
                      ? `Registration closed on ${formatDateTime(detail.registrationEndAt)}, so nobody could join. Create a new competition with a later closing date.`
                      : "Open it when the details below are right. The eligibility rules are fixed from then on."
                  }
                />
                {registrationOver ? null : (
                  <Button
                    className="mt-4"
                    isLoading={busyKey === "status"}
                    onClick={() =>
                      void run("status", () => openToMembers(detail), "Members can now see this competition and join it.")
                    }
                  >
                    Open to members
                  </Button>
                )}
              </Card>
            );
          }
          return (
            <Card className="p-5" data-testid="lifecycle-card">
              <SectionHeader
                title="Lifecycle"
                subtitle={`Currently ${humanize(detail.status)}. The next step is ${humanize(next)}; a competition only moves forward, one step at a time.`}
              />
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-xs text-muted">
                  Note (optional)
                  <input
                    className="rounded-md border border-white/10 bg-bg px-3 py-2 text-sm text-fg"
                    value={statusReason}
                    onChange={(event) => setStatusReason(event.target.value)}
                    placeholder="Why now? Recorded in the audit log."
                  />
                </label>
                {needsConfirm && !confirmingStatus ? (
                  <Button onClick={() => setConfirmingStatus(true)}>{challengeStatusActionLabel(next)}</Button>
                ) : (
                  <>
                    <Button
                      isLoading={busyKey === "status"}
                      onClick={() =>
                        void run(
                          "status",
                          () =>
                            getChallengesModule().setChallengeStatus.execute({
                              challengeId: detail.id,
                              currentStatus: detail.status,
                              nextStatus: next,
                              reason: statusReason,
                            }),
                          `Competition is now ${humanize(next)}.`,
                        ).then(() => {
                          setConfirmingStatus(false);
                          setStatusReason("");
                        })
                      }
                    >
                      {needsConfirm ? `Confirm: ${challengeStatusActionLabel(next)}` : challengeStatusActionLabel(next)}
                    </Button>
                    {needsConfirm ? (
                      <Button variant="ghost" onClick={() => setConfirmingStatus(false)}>
                        Cancel
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
              {needsConfirm ? (
                <p className="mt-3 text-xs text-muted">
                  {next === "active" && "Starting lets coaches record results. New athletes can still join until the registration closing date."}
                  {next === "completed" && "Completing the competition finalises the standings and recomputes every athlete's points. It cannot be reopened."}
                  {next === "archived" && "Archiving is final and removes the competition from the active lists."}
                </p>
              ) : null}
            </Card>
          );
        })()
      ) : null}

      {/* ---------------- Eligibility rules (before registration only) ---------------- */}
      {detail && canManageChallengeLifecycle(role, detail, branchId) && (detail.status === "draft" || detail.status === "published") ? (
        <EligibilityRulesCard
          rules={detail.eligibilityRules}
          busyKey={busyKey}
          onAdd={(ruleType, age) => {
            const other = detail.eligibilityRules.find((r) => r.ruleType !== ruleType);
            const otherAge = other && typeof other.value.age === "number" ? other.value.age : null;
            return run(
              "rule-add",
              () => getChallengesModule().addChallengeEligibilityRule.execute({ challengeId: detail.id, ruleType, age, otherAge }),
              "Eligibility rule added.",
            );
          }}
          onRemove={(ruleId) =>
            run(`rule-remove-${ruleId}`, () => getChallengesModule().removeChallengeEligibilityRule.execute(ruleId), "Eligibility rule removed.")
          }
        />
      ) : null}

      {/* ---------------- Rules & dates ---------------- */}
      <Card className="p-5">
        <SectionHeader title="Details" />
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Measurement</dt>
            <dd className="text-fg">
              {humanize(detail.measurementType)} in {detail.measurementUnit} ·{" "}
              {detail.scoringDirection === "HIGHER_IS_BETTER" ? "higher is better" : "lower is better"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Points multiplier</dt>
            <dd className="text-fg">
              ×{detail.weight} <span className="text-muted">· place points are multiplied by this</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Registration</dt>
            <dd className="text-fg">
              {formatDate(detail.registrationStartAt)} – {formatDate(detail.registrationEndAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Runs</dt>
            <dd className="text-fg">
              {formatDate(detail.startsAt)} – {formatDate(detail.endsAt)}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs uppercase tracking-wide text-muted">Who can join</dt>
            <dd className="text-fg">
              {detail.eligibilityRules.length === 0
                ? "Everyone (no age limit)"
                : detail.eligibilityRules
                    .map((rule) => `${humanize(rule.ruleType)}: ${String((rule.value as { age?: number }).age ?? "—")}`)
                    .join(" · ")}
            </dd>
          </div>
        </dl>
        {detail.description ? <p className="mt-4 text-sm text-muted">{detail.description}</p> : null}
      </Card>

      {/* ---------------- Join link + coaches ---------------- */}
      {isRegistrationOpen(detail) ? <JoinLinkCard challengeId={detail.id} title={detail.title} /> : null}
      {mayManage && detail.status !== "archived" ? (
        <Card className="p-5" data-testid="coaches-card">
          <SectionHeader
            title="Competition coaches"
            subtitle="Only these coaches can record results. Any of them can record any athlete."
          />
          {coachOptions.length === 0 ? (
            <EmptyState message="No active coaches in this branch." />
          ) : (
            <ul className="divide-y divide-line">
              {coachOptions.map((coach) => {
                const isApproved = approvedCoachIds.includes(coach.trainerId);
                return (
                  <li key={coach.trainerId} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-sm text-ink">
                      {coach.fullName}
                      {isApproved ? <span className="ml-2 text-xs font-semibold text-success">Approved</span> : null}
                    </span>
                    <Button
                      variant={isApproved ? "ghost" : "secondary"}
                      isLoading={busyKey === `coach-${coach.trainerId}`}
                      aria-label={`${isApproved ? "Remove" : "Approve"} ${coach.fullName}`}
                      onClick={() =>
                        void run(
                          `coach-${coach.trainerId}`,
                          () =>
                            getChallengesModule().setChallengeCoach.execute({
                              challengeId: detail.id,
                              coachId: coach.trainerId,
                              approved: !isApproved,
                            }),
                          isApproved ? `${coach.fullName} can no longer record results here.` : `${coach.fullName} can now record results here.`,
                        )
                      }
                    >
                      {isApproved ? "Remove" : "Approve"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : null}

      {/* ---------------- Results to approve ---------------- */}
      <Card className="p-5">
        <SectionHeader
          title="Results to approve"
          subtitle={
            mayReview
              ? `${pendingResults.length} result(s) and ${pendingCorrections.length} correction(s) waiting. A coach's result counts only after you approve it.`
              : detail.scope === "GLOBAL"
                ? "Only a Branch Manager or Super Admin may review results in an all-branch competition."
                : "Your role cannot review results."
          }
        />
        <div className="mt-4 space-y-3">
          {pendingResults.length === 0 && pendingCorrections.length === 0 ? (
            <EmptyState message="Nothing is awaiting review." />
          ) : (
            [...pendingResults, ...pendingCorrections].map((row) => {
              const isCorrection = row.status === "correction_pending";
              const isOwnSubmission = row.enteredByProfileId === profileId;
              return (
                <div key={row.id} className="rounded-lg border border-white/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center">
                      <span className="mr-3">
                        <Avatar name={row.displayName} photo={photos.get(row.participantProfileId) ?? null} />
                      </span>
                      <span className="font-medium text-fg">{row.displayName ?? "Unnamed athlete"}</span>
                      <span className="ml-2 text-sm text-muted">
                        {row.resultValue} {row.measurementUnit}
                      </span>
                      <StatusBadge label={humanize(row.status)} tone={resultStatusTone(row.status)} />
                      {row.correctsResultId === null && results.some((r) => r.participantProfileId === row.participantProfileId && r.correctsResultId === null && r.status === "rejected") ? (
                        <span className="ml-2 text-xs text-warning" data-testid="resubmission-tag">Resubmitted after a rejection</span>
                      ) : null}
                    </div>
                    <span className="text-xs text-muted">{formatDateTime(row.performedAt)}</span>
                  </div>

                  {isOwnSubmission ? (
                    <p className="mt-2 text-xs text-warning">
                      You submitted this result, so you cannot review it — someone else must decide.
                    </p>
                  ) : mayReview ? (
                    <ReviewControls
                      busyKey={busyKey}
                      resultId={row.id}
                      isCorrection={isCorrection}
                      onApprove={(notes) =>
                        run(
                          `approve-${row.id}`,
                          () =>
                            isCorrection
                              ? getChallengesModule().approveChallengeResultCorrection.execute({
                                  resultId: row.id,
                                  notes,
                                  reviewerProfileId: profileId ?? "",
                                  correctionRequestedByProfileId: row.enteredByProfileId,
                                })
                              : getChallengesModule().approveChallengeResult.execute({
                                  resultId: row.id,
                                  notes,
                                  reviewerProfileId: profileId ?? "",
                                  resultAuthorProfileId: row.enteredByProfileId,
                                }),
                          "Approved. Points and standings were recomputed.",
                        )
                      }
                      onReject={(notes) =>
                        run(
                          `reject-${row.id}`,
                          () =>
                            isCorrection
                              ? getChallengesModule().rejectChallengeResultCorrection.execute({
                                  resultId: row.id,
                                  notes,
                                  reviewerProfileId: profileId ?? "",
                                  correctionRequestedByProfileId: row.enteredByProfileId,
                                })
                              : getChallengesModule().rejectChallengeResult.execute({
                                  resultId: row.id,
                                  notes,
                                  reviewerProfileId: profileId ?? "",
                                  resultAuthorProfileId: row.enteredByProfileId,
                                }),
                          "Rejected. The reason was recorded.",
                        )
                      }
                    />
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* ---------------- Roster ---------------- */}
      <Card className="p-5">
        <SectionHeader title="Participants" subtitle={`${participants.length} on the roster`} />
        {role === "coach" && !isCompetitionCoach && !participants.some((p) => p.designatedCoachId === profileId) ? (
          <p className="text-sm text-warning" data-testid="not-a-competition-coach">
            You are not on this competition&apos;s coach list, so you cannot record results. Ask your manager to add you.
          </p>
        ) : null}
        {participants.length > 5 ? (
          <TextField label="Find an athlete" value={rosterSearch} onChange={(e) => setRosterSearch(e.target.value)} placeholder="Athlete name" />
        ) : null}
        <div className="mt-4">
          {participants.length === 0 ? (
            <EmptyState message="Nobody has joined yet." />
          ) : (
            <ul className="divide-y divide-white/10">
              {visibleParticipants.map((participant) => (
                <li key={participant.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={participant.displayName} photo={photos.get(participant.participantProfileId) ?? null} />
                      <div className="min-w-0">
                        <span className="font-medium text-fg">{participant.displayName ?? "No display name yet"}</span>
                        <StatusBadge label={humanize(participant.status)} tone={participantStatusTone(participant.status)} />
                        {participant.eligibilityReason ? (
                          <p className="mt-1 text-xs text-muted">{participant.eligibilityReason}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {(role === "branch_manager" || role === "super_admin") && photos.has(participant.participantProfileId) ? (
                        <Button variant="ghost" size="sm" aria-label={`Remove the photo of ${participant.displayName ?? "this athlete"}`} onClick={() => setPhotoToRemove(participant)}>
                          Remove photo
                        </Button>
                      ) : null}
                      <span className="text-xs text-muted">joined {formatDate(participant.requestedAt)}</span>
                    </div>
                  </div>

                  {participant.status === "approved" ? (
                    <ResultForm
                      resultState={resultStateFor(participant.participantProfileId, results, reviews)}
                      participant={participant}
                      busyKey={busyKey}
                      canSubmitForThem={
                        (detail.status === "active" || detail.status === "completed") &&
                        mayRecordFor(participant) &&
                        resultStateFor(participant.participantProfileId, results, reviews).kind !== "live"
                      }
                      onSubmitResult={(value, unit, performedAt) =>
                        run(
                          `submit-${participant.id}`,
                          () =>
                            getChallengesModule().submitChallengeResult.execute({
                              challengeId: detail.id,
                              participantProfileId: participant.participantProfileId,
                              resultValue: value,
                              measurementUnit: unit,
                              performedAt,
                              enteredByProfileId: profileId ?? "",
                              designatedCoachId: participant.designatedCoachId,
                              isApprovedCoach: isCompetitionCoach,
                            }),
                          "Result submitted. It is now awaiting review.",
                        )
                      }
                      measurementUnit={detail.measurementUnit}
                    />
                  ) : null}

                  {mayRecordFor(participant)
                    ? (() => {
                        const current = results.find(
                          (r) => r.participantProfileId === participant.participantProfileId && r.status === "approved" && r.supersededByResultId === null,
                        );
                        const pending = results.find(
                          (r) => r.participantProfileId === participant.participantProfileId && r.status === "correction_pending",
                        );
                        const pendingOriginal = results.find(
                          (r) => r.participantProfileId === participant.participantProfileId && r.status === "pending" && r.correctsResultId === null,
                        );
                        if (pendingOriginal) {
                          return (
                            <p className="mt-2 text-xs text-warning" data-testid="result-pending-note">
                              The result of {pendingOriginal.resultValue} {pendingOriginal.measurementUnit} is awaiting review.
                            </p>
                          );
                        }
                        if (pending) {
                          return (
                            <p className="mt-2 text-xs text-warning" data-testid="correction-pending-note">
                              A correction to {pending.resultValue} {pending.measurementUnit} is awaiting review.
                            </p>
                          );
                        }
                        if (!current) return null;
                        return (
                          <CorrectionRequest
                            current={current}
                            busy={busyKey === `correct-${current.id}`}
                            onRequest={(value, performedAt) =>
                              run(
                                `correct-${current.id}`,
                                () =>
                                  getChallengesModule().requestChallengeResultCorrection.execute({
                                    correctsResultId: current.id,
                                    resultValue: value,
                                    measurementUnit: current.measurementUnit,
                                    performedAt,
                                    requestedByProfileId: profileId ?? "",
                                    designatedCoachId: participant.designatedCoachId,
                                    isApprovedCoach: isCompetitionCoach,
                                  }),
                                "Correction requested. It replaces the current result only if someone else approves it.",
                              )
                            }
                          />
                        );
                      })()
                    : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {/* ---------------- Standings ---------------- */}
      <Card className="p-5">
        <SectionHeader title="Standings" subtitle="Approved results only, ranked. Points = place points × the points multiplier."
          action={
            detail.status === "active" || detail.status === "completed" || detail.status === "archived" ? (
              <Link href={`/challenges/${detail.id}/screen`} target="_blank" className="text-sm font-semibold text-brand underline">
                Show on screen
              </Link>
            ) : undefined
          }
        />
        <div className="mt-4">
          {leaderboard.length === 0 ? (
            <EmptyState message="No approved results yet, so there is nothing to rank." />
          ) : (
            <ol className="divide-y divide-white/10">
              {leaderboard.map((entry) => (
                <li key={entry.resultId} className="flex items-center justify-between py-2">
                  <span className="flex items-center gap-3">
                    <span className="w-8 text-right font-mono text-gold">{entry.overallRank}</span>
                    <span className="text-fg">{entry.displayName}</span>
                  </span>
                  <span className="text-sm text-muted">
                    {entry.resultValue} {detail.measurementUnit}
                    {entry.points === null ? null : <span className="ml-3 font-semibold text-fg">{entry.points} pts</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </Card>
      <ConfirmDialog
        open={photoToRemove !== null}
        title={`Remove the photo of ${photoToRemove?.displayName ?? "this athlete"}?`}
        description="It disappears from here and from the gym's screen. The member can add another one."
        confirmLabel="Remove it"
        tone="danger"
        isLoading={busyKey === "remove-photo"}
        onConfirm={() => {
          if (photoToRemove) void removePhoto(photoToRemove);
        }}
        onCancel={() => setPhotoToRemove(null)}
      />
    </div>
  );
}

/** Approve/reject with the notes field the reject path requires. */
function ReviewControls({
  resultId,
  isCorrection,
  busyKey,
  onApprove,
  onReject,
}: {
  resultId: string;
  isCorrection: boolean;
  busyKey: string | null;
  onApprove: (notes: string | null) => void;
  onReject: (notes: string) => void;
}) {
  const [notes, setNotes] = useState("");
  const approveBusy = busyKey === `approve-${resultId}`;
  const rejectBusy = busyKey === `reject-${resultId}`;

  return (
    <div className="mt-3 space-y-2">
      <TextField
        id={`review-note-${resultId}`}
        label={isCorrection ? "Review note (required to reject a correction)" : "Review note (required to reject)"}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Why are you rejecting this?"
      />
      <div className="flex gap-2">
        <Button type="button" isLoading={approveBusy} onClick={() => onApprove(notes.trim() === "" ? null : notes.trim())}>
          Approve
        </Button>
        <Button
          type="button"
          variant="danger"
          isLoading={rejectBusy}
          disabled={notes.trim() === ""}
          onClick={() => onReject(notes.trim())}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

/** The result form a competition coach gets for one athlete. */
function ResultForm({
  resultState,
  participant,
  busyKey,
  canSubmitForThem,
  onSubmitResult,
  measurementUnit,
}: {
  resultState: ResultState;
  participant: ChallengeParticipantRow;
  busyKey: string | null;
  canSubmitForThem: boolean;
  onSubmitResult: (value: number, unit: string, performedAt: string) => void;
  measurementUnit: string;
}) {
  const [value, setValue] = useState("");
  const [performedAt, setPerformedAt] = useState(() => toDateTimeLocalValue(new Date()));
  const submitBusy = busyKey === `submit-${participant.id}`;
  if (!canSubmitForThem) return null;

  return (
    <div className="mt-3 space-y-3 rounded-lg bg-subtle p-3">
      {resultState.kind === "rejected" ? (
        <div className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm" data-testid="rejection-note">
          <p className="text-danger">
            The result of {resultState.value} {measurementUnit} was rejected
            {resultState.notes ? <>: <span className="text-fg">“{resultState.notes}”</span></> : "."}
          </p>
          <p className="mt-1 text-xs text-muted">Submit a corrected result below. The rejected one stays on record.</p>
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <TextField
          id={`result-value-${participant.id}`}
          label={`Result (${measurementUnit})`}
          type="number"
          step="any"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <TextField
          id={`result-performed-${participant.id}`}
          label="Performed at"
          type="datetime-local"
          value={performedAt}
          onChange={(e) => setPerformedAt(e.target.value)}
        />
        <Button
          type="button"
          isLoading={submitBusy}
          disabled={value.trim() === "" || !Number.isFinite(Number(value))}
          onClick={() => onSubmitResult(Number(value), measurementUnit, new Date(performedAt).toISOString())}
        >
          {resultState.kind === "rejected" ? "Resubmit result" : "Submit result"}
        </Button>
      </div>
    </div>
  );
}

/** Add / remove min_age and max_age rules while the competition is still before registration. */
function EligibilityRulesCard({
  rules,
  busyKey,
  onAdd,
  onRemove,
}: {
  rules: { id: string; ruleType: "min_age" | "max_age"; value: Record<string, unknown> }[];
  busyKey: string | null;
  onAdd: (ruleType: "min_age" | "max_age", age: number) => Promise<void>;
  onRemove: (ruleId: string) => Promise<void>;
}) {
  const [ruleType, setRuleType] = useState<"min_age" | "max_age">("min_age");
  const [age, setAge] = useState("");
  const taken = new Set(rules.map((r) => r.ruleType));
  const available = (["min_age", "max_age"] as const).filter((type) => !taken.has(type));
  const effectiveType = available.includes(ruleType) ? ruleType : (available[0] ?? ruleType);
  const parsedAge = Number(age);
  const ageValid = age.trim() !== "" && Number.isInteger(parsedAge) && parsedAge >= 0 && parsedAge <= 120;

  return (
    <Card className="p-5" data-testid="eligibility-card">
      <SectionHeader
        title="Eligibility rules"
        subtitle="Rules can only be changed before registration opens, so every athlete is judged under the rules they joined under."
      />
      <ul className="mt-4 divide-y divide-white/10">
        {rules.length === 0 ? <li className="py-2 text-sm text-muted">No rules — open to everyone.</li> : null}
        {rules.map((rule) => (
          <li key={rule.id} className="flex items-center justify-between py-2 text-sm">
            <span className="text-fg">
              {rule.ruleType === "min_age" ? "Minimum age" : "Maximum age"}: {String(rule.value.age ?? "—")}
            </span>
            <Button variant="ghost" isLoading={busyKey === `rule-remove-${rule.id}`} onClick={() => void onRemove(rule.id)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      {available.length > 0 ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <SelectField label="Rule" value={effectiveType} onChange={(e) => setRuleType(e.target.value as "min_age" | "max_age")}>
            {available.map((type) => (
              <option key={type} value={type}>
                {type === "min_age" ? "Minimum age" : "Maximum age"}
              </option>
            ))}
          </SelectField>
          <TextField label="Age" type="number" value={age} onChange={(e) => setAge(e.target.value)} placeholder="16" />
          <Button
            isLoading={busyKey === "rule-add"}
            disabled={!ageValid}
            onClick={() => void onAdd(effectiveType, parsedAge).then(() => setAge(""))}
          >
            Add rule
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">Both a minimum and a maximum age are set. Remove one to change it.</p>
      )}
    </Card>
  );
}

/** A coach proposes a replacement for an approved result. It never edits it: someone else must approve the new row. */
function CorrectionRequest({
  current,
  busy,
  onRequest,
}: {
  current: { id: string; resultValue: number; measurementUnit: string; performedAt: string };
  busy: boolean;
  onRequest: (value: number, performedAt: string) => void;
}) {
  const [value, setValue] = useState("");
  const [performedAt, setPerformedAt] = useState(() => toDateTimeLocalValue(new Date()));
  return (
    <div className="mt-3 grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" data-testid="correction-form">
      <TextField
        id={`correct-value-${current.id}`}
        label={`Correct approved result (now ${current.resultValue} ${current.measurementUnit})`}
        type="number"
        step="any"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <TextField id={`correct-performed-${current.id}`} label="Performed at" type="datetime-local" value={performedAt} onChange={(e) => setPerformedAt(e.target.value)} />
      <Button
        type="button"
        variant="secondary"
        isLoading={busy}
        disabled={value.trim() === "" || !Number.isFinite(Number(value))}
        onClick={() => onRequest(Number(value), new Date(performedAt).toISOString())}
      >
        Request correction
      </Button>
    </div>
  );
}

type ResultState =
  | { kind: "none" }
  | { kind: "live" }
  | { kind: "rejected"; value: number; notes: string | null };

/**
 * Where an athlete stands in the ORIGINAL-result chain, which decides what the
 * coach is offered: nothing yet (first submission), a live original pending or
 * approved (no new original is possible — corrections only), or only a
 * rejected one (a corrected resubmission is allowed, and the reason is shown).
 * The database makes the same decision; this only avoids offering a form it
 * would refuse.
 */
function resultStateFor(participantProfileId: string, results: ChallengeResultRow[], reviews: ChallengeResultReviewRow[]): ResultState {
  const originals = results.filter((r) => r.participantProfileId === participantProfileId && r.correctsResultId === null);
  if (originals.some((r) => r.status === "pending" || r.status === "approved")) return { kind: "live" };
  const rejected = originals.filter((r) => r.status === "rejected").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!rejected) return { kind: "none" };
  const review = reviews.filter((v) => v.resultId === rejected.id && v.decision === "rejected").at(-1);
  return { kind: "rejected", value: rejected.resultValue, notes: review?.notes ?? null };
}

/** The link an athlete opens to create their account and enter, with its QR code. */
function JoinLinkCard({ challengeId, title }: { challengeId: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/join/${challengeId}`;
  return (
    <Card className="p-5" data-testid="join-link-card">
      <SectionHeader title="Join link" subtitle="Athletes scan it or open it, create their own account and enter straight away." />
      <div className="flex flex-wrap items-center gap-5">
        <QrCodeImage value={link} size={160} alt={`QR code to join ${title}`} />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="break-all text-sm text-ink">{link}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(link).then(
                  () => setCopied(true),
                  () => window.prompt("Copy this link", link),
                )
              }
            >
              {copied ? "Copied" : "Copy link"}
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${title}\n${link}`)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-control px-3 py-2 text-sm font-semibold text-brand underline"
            >
              Share on WhatsApp
            </a>
          </div>
        </div>
      </div>
    </Card>
  );
}
