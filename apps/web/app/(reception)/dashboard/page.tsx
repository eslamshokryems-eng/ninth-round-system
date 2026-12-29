"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { DashboardStats, ExpiringMembership, GuestVisit, RecentCheckInEntry, TodayCheckInEntry } from "@9thround/reception";
import { useAuthStore } from "../../../src/features/auth/store";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { StatCard } from "../../../src/components/ui/stat-card";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { PageHeader } from "../../../src/components/ui/page-header";
import { SectionHeader } from "../../../src/components/ui/section-header";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../src/components/ui/loading-skeleton";
import { CheckInTrendChart } from "../../../src/components/check-in-trend-chart";
import { DashboardCheckInBox } from "../../../src/components/dashboard-check-in-box";
import { formatDate, formatTime, todayIso } from "../../../src/lib/dates";
import { tabClass } from "../../../src/components/ui/tabs";
import { BarChart3, CalendarClock, IdCard, ScanLine, UserPlus, Users, Wallet, XCircle } from "../../../src/components/ui/icons";

const canSeeRevenue = (role: string | null) => role === "branch_manager" || role === "super_admin";
const CAN_CHECK_IN = new Set(["reception", "branch_manager", "super_admin"]);

function MembersIcon() {
  return <Users className="h-5 w-5" aria-hidden="true" />;
}

function CheckInIcon() {
  return <ScanLine className="h-5 w-5" aria-hidden="true" />;
}

function CalendarIcon() {
  return <CalendarClock className="h-5 w-5" aria-hidden="true" />;
}

function WalletIcon() {
  return <Wallet className="h-5 w-5" aria-hidden="true" />;
}

function AddMemberIcon() {
  return <UserPlus className="h-5 w-5" aria-hidden="true" />;
}

function MembershipIcon() {
  return <IdCard className="h-5 w-5" aria-hidden="true" />;
}

function ReportsIcon() {
  return <BarChart3 className="h-5 w-5" aria-hidden="true" />;
}

function ExpiredIcon() {
  return <XCircle className="h-5 w-5" aria-hidden="true" />;
}

interface QuickAction {
  href: string;
  label: string;
  icon: () => JSX.Element;
}

/**
 * The Dashboard — real-time check-in scanner, a today-by-hour trend
 * (bucketed client-side from listToday(), no new query beyond a plain
 * check_ins read), recent check-ins, expiring memberships, and quick
 * actions, all on top of the app's existing dark theme and role-visibility
 * rules (money stays branch_manager/super_admin-only, matching Payroll and
 * the stat cards below).
 */
export default function DashboardPage() {
  const role = useAuthStore((state) => state.role);
  const branchId = useAuthStore((state) => state.branchId);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(true);

  const [todayCheckIns, setTodayCheckIns] = useState<TodayCheckInEntry[]>([]);
  const [isLoadingTrend, setIsLoadingTrend] = useState(true);

  const [recentCheckIns, setRecentCheckIns] = useState<RecentCheckInEntry[]>([]);
  const [isLoadingRecent, setIsLoadingRecent] = useState(true);

  const [recentTab, setRecentTab] = useState<"members" | "guests">("members");
  const [todayGuests, setTodayGuests] = useState<GuestVisit[]>([]);

  const [expiring, setExpiring] = useState<ExpiringMembership[]>([]);
  const [isLoadingExpiring, setIsLoadingExpiring] = useState(true);

  const loadStats = useCallback(async () => {
    setIsLoadingStats(true);
    const result = await getReceptionModule().getDashboardStats.execute();
    if (result.isOk) setStats(result.value);
    setIsLoadingStats(false);
  }, []);

  const loadTrend = useCallback(async () => {
    setIsLoadingTrend(true);
    const result = await getReceptionModule().getTodayCheckIns.execute();
    if (result.isOk) setTodayCheckIns(result.value);
    setIsLoadingTrend(false);
  }, []);

  const loadRecent = useCallback(async () => {
    setIsLoadingRecent(true);
    const result = await getReceptionModule().listRecentCheckIns.execute();
    if (result.isOk) setRecentCheckIns(result.value);
    if (branchId) {
      const guests = await getReceptionModule().guestVisits.listForDay(branchId, todayIso());
      if (guests.isOk) setTodayGuests(guests.value);
    }
    setIsLoadingRecent(false);
  }, [branchId]);

  const loadExpiring = useCallback(async () => {
    if (!branchId) return;
    setIsLoadingExpiring(true);
    const result = await getReceptionModule().listExpiringMemberships.execute(branchId);
    if (result.isOk) setExpiring(result.value.slice(0, 5));
    setIsLoadingExpiring(false);
  }, [branchId]);

  useEffect(() => {
    void loadStats();
    void loadTrend();
    void loadRecent();
    void loadExpiring();
  }, [loadStats, loadTrend, loadRecent, loadExpiring]);

  function handleCheckedIn() {
    void loadTrend();
    void loadRecent();
    void loadStats();
  }

  const quickActions: QuickAction[] = [
    { href: "/members/new", label: "Add Member", icon: AddMemberIcon },
    { href: "/members", label: "Members", icon: MembersIcon },
    { href: "/memberships", label: "Memberships", icon: MembershipIcon },
    { href: "/reports", label: "Reports", icon: ReportsIcon },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Dashboard" subtitle="Today's activity at a glance." />

      {isLoadingStats ? (
        <SkeletonCardRow count={canSeeRevenue(role) ? 6 : 5} />
      ) : stats ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <StatCard
            label="Today's Check-Ins"
            value={isLoadingTrend ? "…" : todayCheckIns.length}
            tone="success"
            icon={CheckInIcon}
          />
          <StatCard label="Active Members" value={stats.activeMembers} icon={MembersIcon} />
          <StatCard
            label="Expiring Soon"
            value={stats.expiringThisWeek}
            tone="warning"
            hint="Next 7 days"
            icon={CalendarIcon}
          />
          <StatCard
            label="Expired Memberships"
            value={stats.expiredMemberships}
            tone="danger"
            icon={ExpiredIcon}
          />
          {canSeeRevenue(role) ? (
            <>
              <StatCard
                label="Today's Revenue"
                value={`${stats.dailyRevenue.toLocaleString()} EGP`}
                tone="brand"
                icon={WalletIcon}
              />
              <StatCard
                label="This Month's Revenue"
                value={`${stats.monthlyRevenue.toLocaleString()} EGP`}
                tone="brand"
                icon={WalletIcon}
              />
            </>
          ) : (
            <StatCard label="New Members Today" value={stats.newMembersToday} tone="info" icon={AddMemberIcon} />
          )}
        </div>
      ) : (
        <EmptyState variant="error" message="Could not load dashboard data." actionLabel="Try Again" onAction={loadStats} />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {role && CAN_CHECK_IN.has(role) ? (
            <Card>
              <DashboardCheckInBox onCheckedIn={handleCheckedIn} />
            </Card>
          ) : null}

          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-ink">Check-In Overview</h2>
                <p className="text-sm text-muted">Today, by hour</p>
              </div>
              <p className="text-2xl font-semibold tabular-nums text-ink">{isLoadingTrend ? "…" : todayCheckIns.length}</p>
            </div>
            {isLoadingTrend ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : (
              <CheckInTrendChart checkIns={todayCheckIns} />
            )}
          </Card>
        </div>

        <Card>
          <SectionHeader
            title="Recent Check-Ins"
            action={
              <Link href="/members" className="text-xs font-medium text-brand hover:text-brand-hover">
                View all
              </Link>
            }
          />
          <div role="tablist" aria-label="Recent check-ins" className="mb-3 flex gap-5 border-b border-line">
            <button type="button" role="tab" aria-selected={recentTab === "members"} className={tabClass(recentTab === "members")} onClick={() => setRecentTab("members")}>
              Members ({recentCheckIns.length})
            </button>
            <button type="button" role="tab" aria-selected={recentTab === "guests"} className={tabClass(recentTab === "guests")} onClick={() => setRecentTab("guests")} data-testid="recent-guests-tab">
              Guests ({todayGuests.length})
            </button>
          </div>
          {recentTab === "guests" ? (
            todayGuests.length === 0 ? (
              <EmptyState message="No guests yet today." />
            ) : (
              <ul className="divide-y divide-line">
                {todayGuests.slice(0, 8).map((g) => (
                  <li key={g.visitId} className="flex items-center gap-3 py-2.5">
                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-info-soft text-xs font-semibold text-info">
                      {g.guestName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">{g.guestName}</p>
                      <p className="text-xs text-muted">
                        {formatTime(new Date(g.visitedAt))}
                        {g.hostName ? ` · guest of ${g.hostName}` : g.visitType === "free_trial" ? " · free trial" : " · day pass"}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : isLoadingRecent ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : recentCheckIns.length === 0 ? (
            <EmptyState message="No check-ins yet today." />
          ) : (
            <ul className="divide-y divide-line">
              {recentCheckIns.slice(0, 8).map((entry) => (
                <li key={entry.checkInId} className="flex items-center gap-3 py-2.5">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                    {entry.memberName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/members/${entry.memberId}`}
                      className="block truncate text-sm font-medium text-ink hover:text-brand"
                    >
                      {entry.memberName}
                    </Link>
                    <p className="text-xs text-muted">{formatTime(entry.checkedInAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <SectionHeader
            title="Memberships Expiring Soon"
            action={
              <Link href="/expiring" className="text-xs font-medium text-brand hover:text-brand-hover">
                View all
              </Link>
            }
          />
          {isLoadingExpiring ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : expiring.length === 0 ? (
            <EmptyState message="No memberships expiring in the next 7 days." />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table w-full text-left text-sm">
                <thead className="text-xs uppercase text-muted">
                  <tr>
                    <th className="py-2 pr-4">Member</th>
                    <th className="py-2 pr-4">Membership #</th>
                    <th className="py-2 pr-4">Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {expiring.map((membership) => (
                    <tr key={membership.membershipId} className="border-t border-line">
                      <td className="py-2 pr-4">
                        <Link href={`/members/${membership.memberId}`} className="font-medium text-ink hover:text-brand">
                          {membership.memberFullName}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 text-muted">{membership.membershipNumber}</td>
                      <td className="py-2 pr-4 text-muted">{formatDate(membership.endDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-sm font-semibold text-ink">Quick Actions</h2>
          <div className="grid grid-cols-2 gap-3">
            {quickActions.map((action) => (
              <Link key={action.href} href={action.href}>
                <Button variant="secondary" className="w-full flex-col gap-1.5 py-4 text-xs">
                  <action.icon />
                  {action.label}
                </Button>
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
