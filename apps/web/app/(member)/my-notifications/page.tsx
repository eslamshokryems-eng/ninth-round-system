"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnnouncementCard } from "../../../src/features/announcements/announcement-card";
import { useMemberAnnouncements } from "../../../src/features/announcements/member-announcements";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { PageHeader } from "../../../src/components/ui/page-header";

/** Everything the gym has sent this member that still applies. Opening the page counts as having seen it. */
export default function MyNotificationsPage() {
  const { items, hasFailed, reload, markRead } = useMemberAnnouncements();
  // Seen on this visit: keeps its "New" mark until the member leaves the page.
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const unread = items?.filter((item) => !item.isRead).map((item) => item.id) ?? [];
    if (unread.length === 0) return;
    setNewIds((current) => new Set([...current, ...unread]));
    void markRead(unread);
  }, [items, markRead]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Competitions, news and offers for you"
        action={
          <Link href="/my-challenges" className="text-sm text-brand underline">
            Back
          </Link>
        }
      />
      {items === null ? (
        hasFailed ? (
          <EmptyState message="Could not load your notifications." variant="error" actionLabel="Try again" onAction={() => void reload()} />
        ) : (
          <p className="py-8 text-center text-sm text-muted">Loading…</p>
        )
      ) : items.length === 0 ? (
        <EmptyState message="Nothing new right now." />
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <AnnouncementCard key={item.id} item={item} isNew={newIds.has(item.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
