"use client";

import { useState } from "react";
import Link from "next/link";
import type { MemberAnnouncement } from "@9thround/challenges";
import { formatDate } from "../challenges/presentation";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/ui/status-badge";

const KIND = {
  offer: { label: "Offer", tone: "brand" },
  news: { label: "News", tone: "info" },
  competition: { label: "New competition", tone: "success" },
} as const;

const ACTION_CLASS = "inline-flex items-center rounded-control bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover";

type CardContent = Pick<
  MemberAnnouncement,
  "kind" | "title" | "body" | "partnerName" | "discountCode" | "linkUrl" | "imageUrl" | "challengeId" | "expiresAt"
>;

/** One message as a member sees it. Also the live preview on the staff page. */
export function AnnouncementCard({ item, isNew = false }: { item: CardContent; isNew?: boolean }) {
  const [copied, setCopied] = useState(false);
  const kind = KIND[item.kind];
  return (
    <article className="overflow-hidden rounded-card border border-line bg-surface shadow-sm" data-testid="announcement">
      {item.imageUrl ? (
        // Plain <img>: the picture lives on the Supabase storage host, and next/image would need that host configured per environment.
        <img src={item.imageUrl} alt="" className="max-h-64 w-full object-cover" />
      ) : null}
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={kind.label} tone={kind.tone} />
          {isNew ? <span className="text-xs font-semibold text-brand-bright">New</span> : null}
          {item.partnerName ? <span dir="auto" className="text-13 text-muted">{item.partnerName}</span> : null}
        </div>
        <div>
          <h3 dir="auto" className="font-semibold text-ink">{item.title}</h3>
          {item.body ? <p dir="auto" className="mt-1 whitespace-pre-line text-sm text-ink-2">{item.body}</p> : null}
        </div>
        {item.discountCode ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong bg-subtle px-3 py-2">
            <span className="break-all font-mono text-base font-bold text-ink">{item.discountCode}</span>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(item.discountCode!).then(
                  () => setCopied(true),
                  () => undefined,
                )
              }
            >
              {copied ? "Copied" : "Copy code"}
            </Button>
          </div>
        ) : null}
        {item.kind === "competition" && item.challengeId ? (
          <Link href={`/join/${item.challengeId}`} className={ACTION_CLASS}>
            See and join
          </Link>
        ) : item.linkUrl ? (
          <a href={item.linkUrl} target="_blank" rel="noreferrer" className={ACTION_CLASS}>
            Open link
          </a>
        ) : null}
        {item.expiresAt ? (
          <p className="text-xs text-muted">
            {item.kind === "competition" ? "Join before" : "Ends"} {formatDate(item.expiresAt)}
          </p>
        ) : null}
      </div>
    </article>
  );
}
