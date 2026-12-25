"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { MAX_DISPLAY_NAME_LENGTH, MIN_DISPLAY_NAME_LENGTH, type ChallengeResultRow } from "@9thround/challenges";
import { getChallengesModule, getIdentityModule } from "../../../src/lib/composition-root";
import { Button } from "../../../src/components/ui/button";
import { StatusBadge } from "../../../src/components/ui/status-badge";
import { TextField } from "../../../src/components/ui/text-field";
import { AnnouncementCard } from "../../../src/features/announcements/announcement-card";
import { useMemberAnnouncements } from "../../../src/features/announcements/member-announcements";
import { copy, day } from "../../../src/features/athlete/copy";
import { FRONT_DESK_WHATSAPP } from "../../../src/features/athlete/front-desk";
import { useMemberData, useReviewNote } from "../../../src/features/athlete/member-data";
import { ActionLink, Empty, Loaded, Notice, PageTitle, Section, Skeleton } from "../../../src/features/athlete/parts";
import { formatResult } from "../../../src/features/athlete/standings";
import { useQuery } from "../../../src/features/athlete/use-query";
import { resultStatusTone } from "../../../src/features/challenges/presentation";
import { MyPhoto } from "../../../src/features/member-photo/my-photo";

const ROW_CLASS = "flex min-h-[60px] w-full items-center justify-between gap-3 border-b border-line text-start";

export default function MePage() {
  const { isMember, fullName, fightName } = useMemberData();
  return (
    <div className="mx-auto max-w-[760px]">
      <PageTitle>{fightName.data || fullName || copy.tabs.me}</PageTitle>
      {isMember ? <MyPhoto name={fightName.data || fullName} /> : null}
      <Suspense>
        <FightName />
      </Suspense>
      <Record />
      {isMember ? <Offers /> : null}
      <div className="mt-8 border-t border-line">
        {FRONT_DESK_WHATSAPP ? (
          <a href={`https://wa.me/${FRONT_DESK_WHATSAPP}`} target="_blank" rel="noreferrer" className={ROW_CLASS}>
            {copy.me.frontDesk}
            <span className="text-sm text-muted">{copy.me.whatsapp}</span>
          </a>
        ) : null}
        <button type="button" className={`${ROW_CLASS} text-brand-bright`} onClick={() => void getIdentityModule().signOut()}>
          {copy.me.signOut}
        </button>
      </div>
    </div>
  );
}

function FightName() {
  const { fightName, joinable } = useMemberData();
  const [isEditing, setIsEditing] = useState(useSearchParams().get("edit") === "name");
  const [draft, setDraft] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  async function save(event: FormEvent, current: string) {
    event.preventDefault();
    setError(null);
    setIsSaved(false);
    setIsSaving(true);
    const result = await getChallengesModule().setChallengeDisplayName.execute({ displayName: draft ?? current });
    if (result.isErr) {
      setError(result.error.message);
    } else {
      await fightName.reload();
      setDraft(null);
      setIsEditing(false);
      setIsSaved(true);
    }
    setIsSaving(false);
  }

  return (
    <div className="mt-6">
      <Loaded query={fightName} what={copy.me.whatName} skeleton={<Skeleton className="h-12" />}>
        {(name) => (
          <>
            {isSaved ? <Notice outcome={{ ok: true, message: copy.me.nameSaved }} /> : null}
            {name && !isEditing ? (
              <>
                <Button variant="secondary" size="lg" onClick={() => { setIsEditing(true); setIsSaved(false); }}>{copy.me.changeName}</Button>
                {isSaved && joinable.length > 0 ? <div className="mt-4"><ActionLink href="/compete">{copy.me.findCompetition}</ActionLink></div> : null}
              </>
            ) : (
              <form className="space-y-4 rounded-[10px] border border-line bg-surface p-[18px]" onSubmit={(e) => void save(e, name ?? "")}>
                <TextField
                  label={copy.me.nameLabel}
                  hint={copy.me.nameHelp}
                  value={draft ?? name ?? ""}
                  onChange={(e) => setDraft(e.target.value)}
                  minLength={MIN_DISPLAY_NAME_LENGTH}
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  placeholder={copy.me.namePlaceholder}
                  autoComplete="off"
                  dir="auto"
                  required
                />
                {error ? <Notice outcome={{ ok: false, message: error }} /> : null}
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" size="lg" isLoading={isSaving} disabled={(draft ?? name ?? "").trim() === ""}>{copy.me.saveName}</Button>
                  {name ? <Button variant="ghost" size="lg" disabled={isSaving} onClick={() => { setIsEditing(false); setDraft(null); setError(null); }}>{copy.me.cancel}</Button> : null}
                </div>
              </form>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/** Every result a coach recorded for this member, newest first. A result that a correction replaced is left out. */
function Record() {
  const { results } = useMemberData();
  return (
    <div id="record">
      <Section title={copy.me.record}>
        <Loaded query={results} what={copy.me.whatRecord} skeleton={<Skeleton className="h-[180px]" />}>
          {(rows) => {
            const current = rows.filter((row) => row.supersededByResultId === null);
            return current.length === 0 ? (
              <Empty {...copy.me.emptyRecord} />
            ) : (
              <ul className="border-t border-line">
                {current.map((row) => <RecordRow key={row.id} row={row} />)}
              </ul>
            );
          }}
        </Loaded>
      </Section>
    </div>
  );
}

function RecordRow({ row }: { row: ChallengeResultRow }) {
  const { challenges } = useMemberData();
  const challenge = challenges.data?.find((c) => c.id === row.challengeId);
  const note = useReviewNote(row.status === "rejected" ? row : null);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-3">
      <div className="min-w-0">
        <p dir="auto" className="break-words font-semibold">{row.challengeTitle ?? copy.rank.competition}</p>
        <p className="text-sm text-muted">{day(row.performedAt)}</p>
        {note ? <p dir="auto" className="text-ink-2">{copy.move.rejected.note(note)}</p> : null}
      </div>
      <div className="flex items-center gap-3">
        <span className="tabular-nums">{challenge ? formatResult(row.resultValue, challenge) : `${row.resultValue} ${row.measurementUnit}`}</span>
        <StatusBadge label={copy.resultStatus[row.status]} tone={resultStatusTone(row.status)} />
      </div>
    </li>
  );
}

function Offers() {
  const { group } = useMemberData();
  const { items, reload } = useMemberAnnouncements();
  const consent = useQuery(group, "offers", () => getChallengesModule().announcements.getOffersConsent());
  // The member's tap, shown at once; put back if the save fails.
  const [tapped, setTapped] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offers = items?.filter((item) => item.kind === "offer") ?? [];

  async function change(optIn: boolean) {
    setError(null);
    setIsSaving(true);
    setTapped(optIn);
    const result = await getChallengesModule().announcements.setOffersConsent(optIn);
    if (result.isErr) setError(result.error.message);
    else await Promise.all([consent.reload(), reload()]);
    setTapped(null);
    setIsSaving(false);
  }

  return (
    <Section title={copy.me.offers} testId="offers-card">
      <Loaded query={consent} what={copy.me.whatOffers} skeleton={<Skeleton className="h-[60px]" />}>
        {(saved) => {
          const isOn = tapped ?? saved;
          return (
            <>
              <label className="flex min-h-[60px] cursor-pointer items-center justify-between gap-4 border-y border-line">
                {copy.me.offersSwitch}
                <input
                  type="checkbox"
                  role="switch"
                  checked={isOn}
                  disabled={isSaving}
                  onChange={(e) => void change(e.target.checked)}
                  className="relative h-[30px] w-[50px] flex-shrink-0 cursor-pointer appearance-none rounded-pill bg-line-strong transition-colors before:absolute before:start-[3px] before:top-[3px] before:h-6 before:w-6 before:rounded-pill before:bg-ink before:transition-transform checked:bg-brand checked:before:translate-x-5 rtl:checked:before:-translate-x-5"
                />
              </label>
              {error ? <div className="mt-3"><Notice outcome={{ ok: false, message: error }} /></div> : null}
              {isOn && items && offers.length === 0 ? <p className="mt-3 text-ink-2">{copy.me.noOffers}</p> : null}
            </>
          );
        }}
      </Loaded>
      {offers.length > 0 ? <div className="mt-4 space-y-4">{offers.map((offer) => <AnnouncementCard key={offer.id} item={offer} />)}</div> : null}
    </Section>
  );
}
