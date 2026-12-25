"use client";

import { useEffect, useState } from "react";
import { AnnouncementCard } from "../../../src/features/announcements/announcement-card";
import { useMemberAnnouncements } from "../../../src/features/announcements/member-announcements";
import { copy } from "../../../src/features/athlete/copy";
import { useMemberData } from "../../../src/features/athlete/member-data";
import { Empty, Failed, Loading, PageTitle, Skeleton } from "../../../src/features/athlete/parts";

/** Everything the gym has sent this member that still applies. Opening the page counts as having seen it. */
export default function MyNotificationsPage() {
  const { items, hasFailed, reload, markRead } = useMemberAnnouncements();
  const { isMember } = useMemberData();
  // Seen on this visit: keeps its "New" mark until the member leaves the page.
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const unread = items?.filter((item) => !item.isRead).map((item) => item.id) ?? [];
    if (unread.length === 0) return;
    setNewIds((current) => new Set([...current, ...unread]));
    void markRead(unread);
  }, [items, markRead]);

  return (
    <div className="mx-auto max-w-[760px]">
      <PageTitle>{copy.notificationsPage.title}</PageTitle>
      {items === null ? (
        hasFailed ? (
          <Failed what={copy.notificationsPage.what} onRetry={reload} />
        ) : isMember ? (
          <Loading>
            <Skeleton className="h-[200px]" />
          </Loading>
        ) : (
          <Empty {...copy.notificationsPage.empty} />
        )
      ) : items.length === 0 ? (
        <Empty {...copy.notificationsPage.empty} />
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
