"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { MemberExportRow, MemberSearchResult } from "@9thround/reception";
import { BULK_LIMIT, type SavedMemberSegment } from "@9thround/reception";
import { WhatsAppQueue, type QueueMember } from "../../../src/features/members-list/whatsapp-queue";
import { NotifyDialog } from "../../../src/features/members-list/notify-dialog";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { deriveMembershipStatus } from "../../../src/lib/membership-status";
import { Button } from "../../../src/components/ui/button";
import { TextField } from "../../../src/components/ui/text-field";
import { SelectField } from "../../../src/components/ui/select-field";
import { PageHeader } from "../../../src/components/ui/page-header";
import { FilterBar } from "../../../src/components/ui/filter-bar";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { StatusBadge, membershipStatusTone } from "../../../src/components/ui/status-badge";
import { SkeletonTable } from "../../../src/components/ui/loading-skeleton";
import { addDaysIso, formatDate, isIsoDate } from "../../../src/lib/dates";
import { Snowflake } from "../../../src/components/ui/icons";
import { bonusLabel } from "@9thround/shared-kernel";
import { checkInErrorText } from "../../../src/features/membership-freeze/check-in-error";
import { DateField } from "../../../src/components/ui/date-field";
import { ExportExcelButton } from "../../../src/components/ui/export-excel-button";
import { usePermission } from "../../../src/lib/use-permission";
import { useAuthStore } from "../../../src/features/auth/store";
import type { ExportColumn } from "../../../src/lib/export-xlsx";

const deriveStatus = deriveMembershipStatus;

const PAGE_SIZE = 15;

type StatusFilter = "all" | "Active" | "Expiring Soon" | "Expired" | "Frozen" | "Balance due" | "Transferred" | "No membership";

const STATUS_FILTER_OPTIONS: StatusFilter[] = ["all", "Active", "Expiring Soon", "Expired", "Frozen", "Balance due", "Transferred", "No membership"];

/** Bulk WhatsApp and notifications: same roles as can_message_members_in_bulk() (20261229000006). Reception gets single-row WhatsApp. */
const CAN_BULK = new Set(["branch_manager", "super_admin", "sales_employee"]);
const CAN_WHATSAPP = new Set(["branch_manager", "super_admin", "sales_employee", "reception"]);

function memberStatus(member: MemberSearchResult) {
  return deriveStatus(member.activeMembershipStatus, member.activeMembershipEndDate, member.frozenUntil ?? null);
}

/** The page's Status + Expiration filters — one function so the table and Export to Excel can never disagree. */
function matchesFilters(member: MemberSearchResult, statusFilter: StatusFilter, fromDate: string, toDate: string): boolean {
  if (statusFilter === "Balance due") {
    if (!member.balanceDue || member.balanceDue <= 0) return false;
  } else if (statusFilter !== "all") {
    const status = memberStatus(member).text;
    if (status !== statusFilter) return false;
  }
  if (fromDate || toDate) {
    // Both the DB's end_date and <input type="date">'s value are plain
    // "YYYY-MM-DD" strings, so comparing them lexicographically covers
    // a full local calendar day with no Date object / timezone involved.
    const endDate = member.activeMembershipEndDate;
    if (!endDate) return false;
    if (fromDate && endDate < fromDate) return false;
    if (toDate && endDate > toDate) return false;
  }
  return true;
}

const GENDER_LABEL: Record<string, string> = { male: "Male", female: "Female", unspecified: "Unspecified" };

const EXPORT_COLUMNS: ExportColumn<MemberExportRow>[] = [
  { header: "Member Code", value: (m) => m.memberCode, width: 12 },
  { header: "Name", value: (m) => m.fullName, width: 28 },
  { header: "Phone", value: (m) => m.phone, width: 16 },
  { header: "Gender", value: (m) => (m.gender ? GENDER_LABEL[m.gender] ?? m.gender : ""), width: 12 },
  { header: "Membership Type", value: (m) => m.membershipTypeName ?? "", width: 20 },
  { header: "Start Date", value: (m) => m.membershipStartDate, type: "date" },
  { header: "End Date", value: (m) => m.activeMembershipEndDate, type: "date" },
  { header: "Membership Status", value: (m) => memberStatus(m).text, width: 18 },
  { header: "Frozen Until", value: (m) => m.frozenUntil ?? null, type: "date" },
  { header: "Freeze Days Left", value: (m) => m.freezeDaysLeft ?? null, width: 14 },
  { header: "Price", value: (m) => m.currentPrice ?? null, width: 12 },
  { header: "Paid Price", value: (m) => m.currentFinalPrice ?? null, width: 12 },
  { header: "Bonus", value: (m) => bonusLabel(m.currentBonusDays ?? 0) ?? "", width: 12 },
  { header: "Balance Due", value: (m) => m.balanceDue ?? null, width: 12 },
  { header: "Branch", value: (m) => m.branchName ?? "", width: 18 },
];

/** Members (Phase 5) — the full member list by default, live search by name/phone/member ID once you type; real data only. */
export default function MembersPage() {
  const [allMembers, setAllMembers] = useState<(MemberSearchResult & { branchName?: string | null })[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<QueueMember[] | null>(null);
  const [notifyIds, setNotifyIds] = useState<string[] | null>(null);
  const [segments, setSegments] = useState<SavedMemberSegment[]>([]);
  const [segmentName, setSegmentName] = useState("");
  const [isNamingSegment, setIsNamingSegment] = useState(false);
  const [segmentError, setSegmentError] = useState<string | null>(null);
  const [isLoadingAll, setIsLoadingAll] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // raw = what is typed in the date boxes; the filter only uses complete, valid dates
  const [fromDateRaw, setFromDate] = useState("");
  const [toDateRaw, setToDate] = useState("");
  const fromDate = isIsoDate(fromDateRaw) ? fromDateRaw : "";
  const toDate = isIsoDate(toDateRaw) ? toDateRaw : "";
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [checkInFeedback, setCheckInFeedback] = useState<{ memberId: string; text: string; isError: boolean } | null>(
    null,
  );
  const [page, setPage] = useState(1);

  const loadAll = useCallback(async () => {
    setIsLoadingAll(true);
    setLoadError(null);
    // Every member (paged by the repository), so the chip counts, "select all in this filter" and the table agree.
    const result = await getReceptionModule().exportMembers.execute({ query: null });
    setIsLoadingAll(false);
    if (result.isErr) {
      setLoadError(translateErrorCode(result.error.code));
      return;
    }
    setAllMembers(result.value);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runSearch = useCallback(async (value: string) => {
    setQuery(value);
    setPage(1);
    setSearchError(null);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setIsSearching(true);
    const result = await getReceptionModule().searchMembers.execute({ query: value });
    setIsSearching(false);
    if (result.isErr) {
      setSearchError(translateErrorCode(result.error.code));
      return;
    }
    setResults(result.value);
  }, []);

  const isFiltering = query.trim().length >= 2;
  const baseRows = isFiltering ? results : allMembers;
  const rows = useMemo(() => {
    return baseRows.filter((member) => matchesFilters(member, statusFilter, fromDate, toDate));
  }, [baseRows, statusFilter, fromDate, toDate]);
  // Same function and same rows as the table, so a chip's count is always the number of rows it shows.
  const chipCounts = useMemo(() => {
    const counts = new Map<StatusFilter, number>();
    for (const option of STATUS_FILTER_OPTIONS) {
      counts.set(option, baseRows.filter((member) => matchesFilters(member, option, fromDate, toDate)).length);
    }
    return counts;
  }, [baseRows, fromDate, toDate]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagedRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const hasActiveFilters = statusFilter !== "all" || fromDate !== "" || toDate !== "";

  function clearFilters() {
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  async function handleCheckIn(memberId: string) {
    setCheckInFeedback(null);
    const result = await getReceptionModule().checkInMember.execute(memberId);
    if (result.isErr) {
      setCheckInFeedback({ memberId, text: checkInErrorText(result.error), isError: true });
      return;
    }
    const name = rows.find((m) => m.memberId === memberId)?.fullName ?? "Member";
    setCheckInFeedback({
      memberId,
      text: result.value.alreadyCheckedIn ? `${name} is already checked in today.` : `${name} checked in.`,
      isError: false,
    });
  }

  const role = useAuthStore((state) => state.role);
  const canBulk = !!role && CAN_BULK.has(role);
  const canWhatsApp = !!role && CAN_WHATSAPP.has(role);
  const showPrices = !!role && role !== "coach";

  const loadSegments = useCallback(async () => {
    const r = await getReceptionModule().memberContacts.listSegments();
    if (r.isOk) setSegments(r.value);
  }, []);
  useEffect(() => {
    if (role && role !== "coach") void loadSegments();
  }, [role, loadSegments]);

  // A changed filter or search drops rows that are no longer shown from the selection.
  useEffect(() => {
    const visible = new Set(rows.map((m) => m.memberId));
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  function toQueueMember(m: MemberSearchResult & { branchName?: string | null }): QueueMember {
    return { memberId: m.memberId, fullName: m.fullName, phone: m.phone, endDate: m.activeMembershipEndDate, branch: m.branchName ?? null };
  }
  const selectedRows = rows.filter((m) => selected.has(m.memberId));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function applySegment(segment: SavedMemberSegment) {
    const f = segment.filters;
    const status = typeof f.status === "string" && (STATUS_FILTER_OPTIONS as string[]).includes(f.status) ? (f.status as StatusFilter) : "all";
    setStatusFilter(status);
    setFromDate(typeof f.from === "string" ? f.from : "");
    setToDate(typeof f.to === "string" ? f.to : "");
    void runSearch(typeof f.query === "string" ? f.query : "");
    setPage(1);
  }

  async function saveSegment() {
    setSegmentError(null);
    const r = await getReceptionModule().memberContacts.saveSegment(segmentName.trim(), {
      status: statusFilter,
      from: fromDate || null,
      to: toDate || null,
      query: query.trim() || null,
    });
    if (r.isErr) {
      setSegmentError(translateErrorCode(r.error.code));
      return;
    }
    setIsNamingSegment(false);
    setSegmentName("");
    void loadSegments();
  }

  async function deleteSegment(id: string) {
    const r = await getReceptionModule().memberContacts.deleteSegment(id);
    if (r.isErr) setSegmentError(translateErrorCode(r.error.code));
    void loadSegments();
  }
  const canExport = usePermission("members.view") && role !== "coach";

  async function fetchExportRows(): Promise<MemberExportRow[] | { error: string }> {
    // Same search (when 2+ characters are typed) and the same Status / Expiration filters as the table, but every match —
    // not just the first 25 search results / 200 listed members.
    const result = await getReceptionModule().exportMembers.execute({ query: isFiltering ? query : null });
    if (result.isErr) return { error: translateErrorCode(result.error.code) };
    return result.value.filter((m) => matchesFilters(m, statusFilter, fromDate, toDate));
  }

  const isLoading = isFiltering ? isSearching : isLoadingAll;
  const currentError = isFiltering ? searchError : loadError;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Members"
        action={
          <Link href="/members/new">
            <Button>+ Add Member</Button>
          </Link>
        }
      />

      <FilterBar hasActiveFilters={hasActiveFilters} onClear={clearFilters}>
        <TextField
          label="Search"
          placeholder="Search by name, phone, or member ID — or leave blank to see everyone"
          value={query}
          onChange={(event) => void runSearch(event.target.value)}
          className="min-w-[16rem] flex-1"
        />
        <SelectField
          label="Status"
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as StatusFilter);
            setPage(1);
          }}
          className="w-44"
        >
          {STATUS_FILTER_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option === "all" ? "All statuses" : option}
            </option>
          ))}
        </SelectField>
        <DateField label="Expiration From" testId="exp-from" value={fromDateRaw} onChange={(v) => { setFromDate(v); setPage(1); }} />
        <DateField label="Expiration To" testId="exp-to" value={toDateRaw} onChange={(v) => { setToDate(v); setPage(1); }} />
        {canExport ? (
          <div className="ml-auto self-end">
            <ExportExcelButton page="Members" columns={EXPORT_COLUMNS} fetchRows={fetchExportRows} disabled={isLoading} />
          </div>
        ) : null}
      </FilterBar>

      <div className="mb-4 flex flex-wrap gap-2" data-testid="status-chips">
        {STATUS_FILTER_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => {
              setStatusFilter(option);
              setPage(1);
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              statusFilter === option ? "border-brand bg-brand/10 text-brand" : "border-line text-muted hover:text-ink"
            }`}
          >
            {option === "all" ? "All" : option} <span className="tabular-nums">{chipCounts.get(option) ?? 0}</span>
          </button>
        ))}
      </div>

      {role && role !== "coach" ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {segments.length > 0 ? (
            <SelectField
              label="Saved segments"
              value=""
              onChange={(e) => {
                const seg = segments.find((x) => x.id === e.target.value);
                if (seg) applySegment(seg);
              }}
              className="w-56"
            >
              <option value="">Open a saved segment…</option>
              {segments.map((seg) => (
                <option key={seg.id} value={seg.id}>
                  {seg.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          {isNamingSegment ? (
            <div className="flex items-end gap-2">
              <TextField label="Segment name" maxLength={80} value={segmentName} onChange={(e) => setSegmentName(e.target.value)} />
              <Button size="sm" disabled={!segmentName.trim()} onClick={() => void saveSegment()}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIsNamingSegment(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="secondary" className="self-end" onClick={() => setIsNamingSegment(true)}>
              Save this view
            </Button>
          )}
          {segments.length > 0 ? (
            <details className="self-end text-xs text-muted">
              <summary className="cursor-pointer">Manage</summary>
              <ul className="mt-1 space-y-1">
                {segments.map((seg) => (
                  <li key={seg.id} className="flex items-center gap-2">
                    <span className="text-ink">{seg.name}</span>
                    <button type="button" className="text-danger" onClick={() => void deleteSegment(seg.id)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {segmentError ? <p className="w-full text-xs text-danger">{segmentError}</p> : null}
        </div>
      ) : null}

      {queue ? (
        <div className="mb-4">
          <WhatsAppQueue
            members={queue}
            onClose={() => {
              setQueue(null);
              setSelected(new Set());
            }}
          />
        </div>
      ) : null}
      {notifyIds ? (
        <div className="mb-4">
          <NotifyDialog memberIds={notifyIds} onClose={() => setNotifyIds(null)} />
        </div>
      ) : null}

      {canBulk && rows.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm" data-testid="bulk-bar">
          <span className="text-muted">{selected.size} selected</span>
          {selected.size < rows.length ? (
            <button type="button" className="font-medium text-brand hover:text-brand-hover" onClick={() => setSelected(new Set(rows.map((m) => m.memberId)))}>
              Select all {rows.length} in this filter
            </button>
          ) : (
            <button type="button" className="font-medium text-muted hover:text-ink" onClick={() => setSelected(new Set())}>
              Clear selection
            </button>
          )}
          {selected.size > 0 ? (
            <>
              <Button size="sm" onClick={() => setQueue(selectedRows.map(toQueueMember))}>
                WhatsApp {Math.min(selected.size, BULK_LIMIT)}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setNotifyIds(selectedRows.map((m) => m.memberId))}>
                Notify
              </Button>
              {selected.size > BULK_LIMIT ? <span className="text-xs text-warning">Bulk sends take {BULK_LIMIT} members at most.</span> : null}
            </>
          ) : null}
        </div>
      ) : null}

      {currentError ? (
        <EmptyState
          variant="error"
          message={currentError}
          actionLabel="Try Again"
          onAction={() => (isFiltering ? void runSearch(query) : void loadAll())}
        />
      ) : isLoading ? (
        <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-sm">
          <table className="ui-table w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Member ID</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              <SkeletonTable rows={6} columns={5} />
            </tbody>
          </table>
        </div>
      ) : rows.length > 0 ? (
        <>
          <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-sm">
            <table className="ui-table w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  {canBulk ? (
                    <th className="w-8 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select this page"
                        className="h-4 w-4 accent-gold"
                        checked={pagedRows.length > 0 && pagedRows.every((m) => selected.has(m.memberId))}
                        onChange={(e) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            for (const m of pagedRows) {
                              if (e.target.checked) next.add(m.memberId);
                              else next.delete(m.memberId);
                            }
                            return next;
                          })
                        }
                      />
                    </th>
                  ) : null}
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Member ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((member) => {
                  const status = memberStatus(member);
                  const feedback = checkInFeedback?.memberId === member.memberId ? checkInFeedback : null;
                  return (
                    <tr key={member.memberId} className="border-t border-line hover:bg-surface-subtle">
                      {canBulk ? (
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${member.fullName}`}
                            className="h-4 w-4 accent-gold"
                            checked={selected.has(member.memberId)}
                            onChange={() => toggle(member.memberId)}
                          />
                        </td>
                      ) : null}
                      <td className="px-4 py-3">
                        <Link href={`/members/${member.memberId}`} className="font-medium text-ink hover:text-brand">
                          {member.fullName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted">{member.phone}</td>
                      <td className="px-4 py-3 text-muted">{member.memberCode}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            label={status.text === "Frozen" && member.frozenUntil ? `Frozen until ${formatDate(addDaysIso(member.frozenUntil, -1))}` : status.text}
                            tone={membershipStatusTone(status.text)}
                          />
                          {status.text === "Transferred" && member.transferredToMemberId ? (
                            <Link href={`/members/${member.transferredToMemberId}`} className="text-xs font-medium text-brand hover:text-brand-hover" data-testid="transferred-to">
                              to receiver →
                            </Link>
                          ) : null}
                          {member.freezeDaysLeft !== null && member.freezeDaysLeft !== undefined ? (
                            <span
                              className="inline-flex items-center gap-1 text-xs text-info"
                              title="Freeze days left on this membership"
                              data-testid="freeze-days-left"
                            >
                              <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                              {member.freezeDaysLeft} day{member.freezeDaysLeft === 1 ? "" : "s"}
                            </span>
                          ) : null}
                          {bonusLabel(member.currentBonusDays ?? 0) ? (
                            <span className="text-xs font-medium text-success" title="Free bonus time">
                              {bonusLabel(member.currentBonusDays ?? 0)}
                            </span>
                          ) : null}
                          {showPrices && member.currentFinalPrice !== null && member.currentFinalPrice !== undefined ? (
                            <span className="text-xs tabular-nums text-muted" data-testid="row-price">
                              {member.currentPrice && member.currentPrice > member.currentFinalPrice ? (
                                <span className="mr-1 line-through">{member.currentPrice.toLocaleString()}</span>
                              ) : null}
                              {member.currentFinalPrice.toLocaleString()} EGP
                            </span>
                          ) : null}
                          {member.balanceDue && member.balanceDue > 0 ? (
                            <Link
                              href={`/members/${member.memberId}`}
                              className="inline-flex items-center rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning"
                              data-testid="balance-due"
                            >
                              Balance due EGP {member.balanceDue.toLocaleString()}
                            </Link>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleCheckIn(member.memberId)}
                            className="text-xs font-medium text-brand hover:text-brand-hover"
                          >
                            Check In
                          </button>
                          <Link
                            href={`/members/${member.memberId}?action=renew`}
                            className="text-xs font-medium text-brand hover:text-brand-hover"
                          >
                            Renew
                          </Link>
                          {canWhatsApp ? (
                            <button
                              type="button"
                              onClick={() => setQueue([toQueueMember(member)])}
                              className="text-xs font-medium text-success hover:opacity-80"
                            >
                              WhatsApp
                            </button>
                          ) : null}
                        </div>
                        {feedback ? (
                          <p className={`mt-1 text-xs ${feedback.isError ? "text-danger" : "text-gold"}`}>
                            {feedback.text}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pageCount > 1 ? (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-sm text-muted">
                Page {currentPage} of {pageCount} — {rows.length} member{rows.length === 1 ? "" : "s"}
              </p>
              <div className="flex gap-3">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  disabled={currentPage >= pageCount}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : isFiltering || hasActiveFilters ? (
        <EmptyState
          message={hasActiveFilters ? "No members match these filters." : "No members found."}
          actionLabel={hasActiveFilters ? "Clear Filters" : undefined}
          onAction={hasActiveFilters ? clearFilters : undefined}
        />
      ) : (
        <EmptyState message="No members yet — click + Add Member to register the first one." />
      )}
    </div>
  );
}
