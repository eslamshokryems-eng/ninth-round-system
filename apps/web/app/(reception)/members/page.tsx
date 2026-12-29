"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { MemberExportRow, MemberSearchResult } from "@9thround/reception";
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

type StatusFilter = "all" | "Active" | "Expiring Soon" | "Expired" | "Frozen" | "No membership";

const STATUS_FILTER_OPTIONS: StatusFilter[] = ["all", "Active", "Expiring Soon", "Expired", "Frozen", "No membership"];

function memberStatus(member: MemberSearchResult) {
  return deriveStatus(member.activeMembershipStatus, member.activeMembershipEndDate, member.frozenUntil ?? null);
}

/** The page's Status + Expiration filters — one function so the table and Export to Excel can never disagree. */
function matchesFilters(member: MemberSearchResult, statusFilter: StatusFilter, fromDate: string, toDate: string): boolean {
  if (statusFilter !== "all") {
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
  const [allMembers, setAllMembers] = useState<MemberSearchResult[]>([]);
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
    const result = await getReceptionModule().listMembers.execute();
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
    setCheckInFeedback({ memberId, text: result.value.alreadyCheckedIn ? "Already checked in today." : "Checked in.", isError: false });
  }

  const role = useAuthStore((state) => state.role);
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
