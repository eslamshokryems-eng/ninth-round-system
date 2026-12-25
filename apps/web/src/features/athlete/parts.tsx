"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Avatar } from "../../components/ui/avatar";
import { Button } from "../../components/ui/button";
import { copy, moment } from "./copy";
import type { JoinOutcome } from "./member-data";
import { podium } from "./standings";
import { roundState, segmentFills } from "./rounds";
import { isOld, type Query } from "./use-query";

/** Small pieces the member screens are built from. */

export const LINK_CLASS = "inline-flex min-h-11 items-center font-semibold text-brand-bright hover:underline";
const ACTION_CLASS = "flex min-h-[52px] w-full items-center justify-center rounded-[10px] px-5 py-3 text-center text-[17px] font-semibold transition-colors";

/** The one main action of a screen, as a link. */
export function ActionLink({ href, quiet = false, children }: { href: string; quiet?: boolean; children: ReactNode }) {
  return (
    <Link href={href} className={`${ACTION_CLASS} ${quiet ? "border border-line-strong text-ink hover:bg-subtle" : "bg-brand text-white hover:bg-brand-hover active:bg-brand-active"}`}>
      {children}
    </Link>
  );
}

export function ActionButton({ isLoading, onClick, children }: { isLoading: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button isLoading={isLoading} onClick={onClick} className="min-h-[52px] w-full !rounded-[10px] !text-[17px]">
      {children}
    </Button>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 dir="auto" className="mb-5 break-words font-display text-[42px] uppercase leading-[1.12]">{children}</h1>;
}

export function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="mt-8" data-testid={testId}>
      <h2 className="mb-3 font-display text-[22px] uppercase leading-tight">{title}</h2>
      {children}
    </section>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className="rounded-[10px] border border-line bg-surface p-[18px] md:p-[22px]">{children}</div>;
}

export function PanelTitle({ children }: { children: ReactNode }) {
  return <h2 dir="auto" className="min-w-0 break-words font-display text-[26px] uppercase leading-[1.15]">{children}</h2>;
}

export function Skeleton({ className }: { className: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-[10px] bg-subtle motion-reduce:animate-none ${className}`} />;
}

/** Says that something is loading to a screen reader, and holds its place for everyone else. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{copy.loading}</span>
      {children}
    </div>
  );
}

export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed border-line-strong px-[18px] py-[22px] text-ink-2">
      <p className="text-lg font-semibold text-ink">{title}</p>
      <p className="mt-1">{text}</p>
      {children}
    </div>
  );
}

/** A read that failed with nothing to show. Never rendered as zero or as empty. */
export function Failed({ what, onRetry }: { what: string; onRetry: () => Promise<void> }) {
  return (
    <div role="alert" className="rounded-[10px] border border-line-strong px-[18px] py-4">
      <p className="mb-3">{copy.failed(what)}</p>
      <Button variant="secondary" size="lg" onClick={() => void onRetry()}>
        {copy.retry}
      </Button>
    </div>
  );
}

/** One read's place on the screen: loading, failed with nothing to show, or its content. */
export function Loaded<T>({ query, what, skeleton, children }: { query: Query<T>; what: string; skeleton: ReactNode; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.failed) return <Failed what={what} onRetry={query.reload} />;
  return <Loading>{skeleton}</Loading>;
}

/** Above standings that could not be refreshed: how old they are. Nothing when they are up to date. */
export function LastUpdated({ query }: { query: Query<unknown> }) {
  if (!isOld(query) || !query.updatedAt) return null;
  return (
    <p role="status" data-testid="last-updated" className="mb-3 rounded-[10px] border border-warning/50 bg-warning-soft px-4 py-2.5 text-ink">
      {copy.notRefreshed(moment(query.updatedAt))}
    </p>
  );
}

export function Notice({ outcome }: { outcome: JoinOutcome | null }) {
  if (!outcome) return null;
  return (
    <p dir="auto" role={outcome.ok ? "status" : "alert"} className={`mb-4 rounded-[10px] border px-4 py-3 ${outcome.ok ? "border-success/50 bg-success-soft text-ink" : "border-danger/50 bg-danger-soft text-ink"}`}>
      {outcome.message}
    </p>
  );
}

/**
 * The signature: a competition's run as nine boxing rounds, filled up to now.
 * It shows time passed, not the member's effort, and the label says so.
 */
export function RoundBar({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  const { progress, label, detail } = roundState(startsAt, endsAt, new Date());
  return (
    <div className="mt-4" data-testid="round-bar">
      <div role="img" aria-label={detail ? `${label}, ${detail}` : label} className="athlete-round grid grid-cols-9 gap-1 px-1">
        {segmentFills(progress).map((fill, i) => (
          <i key={i} className="block -skew-x-[14deg] h-3 overflow-hidden bg-line">
            <b className="block h-full bg-brand" style={{ width: `${fill * 100}%`, ["--round" as string]: i }} />
          </i>
        ))}
      </div>
      <p aria-hidden="true" className="mt-2 flex items-baseline justify-between gap-3">
        <span className="font-display text-lg uppercase">{label}</span>
        <span className="text-sm text-muted">{detail}</span>
      </p>
    </div>
  );
}

export interface StandingRow {
  participantProfileId: string;
  displayName: string;
  rank: number;
  /** What to show at the end of the row; null shows nothing. */
  value: string | null;
  /** A second line only the member sees about themselves (their points). */
  note?: string | null;
}

function Face({ row, isMe, photo, large = false }: { row: StandingRow; isMe: boolean; photo: string | null; large?: boolean }) {
  // Members cannot see each other's photos, so only their own row can have one.
  return <Avatar name={row.displayName} photo={isMe ? photo : null} size={large ? "xl" : "row"} />;
}

export function StandingsList({ rows, profileId, photo }: { rows: readonly StandingRow[]; profileId: string; photo: string | null }) {
  return (
    <ol className="border-t border-line">
      {rows.map((row) => {
        const isMe = row.participantProfileId === profileId;
        return (
          <li
            key={row.participantProfileId}
            data-testid={isMe ? "my-row" : undefined}
            className={`flex min-h-[60px] items-center gap-3 border-b border-line px-3 py-2.5 ${isMe ? "rounded border-s-4 border-s-brand bg-subtle !ps-2" : ""}`}
          >
            <span className="w-9 flex-shrink-0 font-display text-[22px] tabular-nums">{row.rank}</span>
            <Face row={row} isMe={isMe} photo={photo} />
            <span className="min-w-0 flex-1 break-words">
              <bdi>{row.displayName}</bdi>
              {isMe ? <span className="ms-1.5 text-sm text-muted">{copy.you}</span> : null}
              {row.note ? <span className="block text-sm text-muted">{row.note}</span> : null}
            </span>
            {row.value ? <span className="flex-shrink-0 tabular-nums">{row.value}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

const STEP = { 1: "bg-brand pb-7 pt-6 text-[60px] text-white", 2: "bg-subtle pb-4 pt-4 text-[44px]", 3: "bg-subtle pb-2 pt-2 text-[44px]" } as const;

/** Ranks 1 to 3. Height and colour follow the RANK, so a tie stands level. */
export function Podium({ rows, profileId, photo }: { rows: readonly StandingRow[]; profileId: string; photo: string | null }) {
  const top = podium(rows);
  if (top.length === 0) return null;
  // Second on the left, first in the middle, third on the right; read out in rank order.
  const place = ["order-2", "order-1", "order-3"];
  return (
    <ol data-testid="podium" className="mb-5 grid grid-cols-3 items-end gap-1.5 text-center">
      {top.map((row, i) => {
        const isMe = row.participantProfileId === profileId;
        return (
          <li key={row.participantProfileId} className={`min-w-0 ${place[i]}`}>
            <span className="flex justify-center"><Face row={row} isMe={isMe} photo={photo} large /></span>
            <p className="my-2 break-words font-semibold leading-tight">
              <bdi>{row.displayName}</bdi>
              {isMe ? <span className="block text-sm font-normal text-muted">{row.note ? `${copy.you} · ${row.note}` : copy.you}</span> : null}
            </p>
            <div data-testid="podium-step" className={`font-display leading-none tabular-nums ${STEP[row.rank as 1 | 2 | 3]}`}>
              {row.rank}
              {row.value ? <span className="mt-1.5 block px-1 font-[family-name:var(--font-barlow)] text-sm leading-snug">{row.value}</span> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
