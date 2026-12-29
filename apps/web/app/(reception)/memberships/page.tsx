"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { MemberSearchResult, MembershipType } from "@9thround/reception";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { Card } from "../../../src/components/ui/card";
import { TextField } from "../../../src/components/ui/text-field";
import { Button } from "../../../src/components/ui/button";
import { useAuthStore } from "../../../src/features/auth/store";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { TransferSettingsCard } from "../../../src/features/membership-transfer/transfer-settings-card";

/** Memberships (Phase 5) — the membership type catalog (real, configurable data) plus a quick search to jump into a member's record and renew there. */
export default function MembershipsPage() {
  const [types, setTypes] = useState<MembershipType[]>([]);
  const [isLoadingTypes, setIsLoadingTypes] = useState(true);
  const role = useAuthStore((state) => state.role);
  const isSuperAdmin = role === "super_admin";
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [freezeDaysText, setFreezeDaysText] = useState("0");
  const [freezeTimesText, setFreezeTimesText] = useState("0");
  const [guestPassesText, setGuestPassesText] = useState("0");
  const [typeError, setTypeError] = useState<string | null>(null);
  const [isSavingType, setIsSavingType] = useState(false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const loadTypes = useCallback(async () => {
    const result = await getReceptionModule().listMembershipTypes.execute();
    setIsLoadingTypes(false);
    if (result.isOk) setTypes(result.value);
  }, []);

  useEffect(() => {
    void loadTypes();
  }, [loadTypes]);

  async function saveFreezeAllowance(typeId: string) {
    const days = Number(freezeDaysText);
    const times = Number(freezeTimesText);
    const passes = Number(guestPassesText);
    if (!Number.isInteger(days) || days < 0 || days > 365 || !Number.isInteger(times) || times < 0 || times > 20) {
      setTypeError("Days must be 0 to 365 and freezes 0 to 20.");
      return;
    }
    if (!Number.isInteger(passes) || passes < 0 || passes > 100) {
      setTypeError("Guest passes must be 0 to 100.");
      return;
    }
    setIsSavingType(true);
    setTypeError(null);
    const freezeResult = await getReceptionModule().updateMembershipTypeFreezeAllowance(typeId, days, times);
    const result = freezeResult.isErr ? freezeResult : await getReceptionModule().updateMembershipTypeGuestPasses(typeId, passes);
    setIsSavingType(false);
    if (result.isErr) {
      setTypeError(translateErrorCode(result.error.code));
      return;
    }
    setEditingTypeId(null);
    void loadTypes();
  }

  const runSearch = useCallback(async (value: string) => {
    setQuery(value);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setIsSearching(true);
    const result = await getReceptionModule().searchMembers.execute({ query: value });
    setIsSearching(false);
    if (result.isOk) setResults(result.value);
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <TransferSettingsCard />
      <div>
        <h1 className="mb-4 text-2xl font-semibold text-ink">Membership Types</h1>
        {isLoadingTypes ? (
          <p className="text-muted">Loading…</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {types.map((type) => (
              <Card key={type.id}>
                <p className="font-semibold text-ink">{type.name}</p>
                <p className="mt-1 text-sm text-muted">{type.durationDays} days</p>
                <p className="mt-1 text-xs text-muted" data-testid="type-freeze-allowance">
                  Freeze: {type.freezeDaysAllowed ?? 0} days, {type.freezeTimesAllowed ?? 0} time{type.freezeTimesAllowed === 1 ? "" : "s"}
                </p>
                <p className="text-xs text-muted" data-testid="type-guest-passes">
                  Guest passes: {type.guestPassesIncluded ?? 0}
                </p>
                {isSuperAdmin && editingTypeId !== type.id ? (
                  <button
                    type="button"
                    className="mt-2 text-xs font-medium text-brand hover:text-brand-hover"
                    onClick={() => {
                      setEditingTypeId(type.id);
                      setFreezeDaysText(String(type.freezeDaysAllowed ?? 0));
                      setFreezeTimesText(String(type.freezeTimesAllowed ?? 0));
                      setGuestPassesText(String(type.guestPassesIncluded ?? 0));
                      setTypeError(null);
                    }}
                  >
                    Edit freeze and guest passes
                  </button>
                ) : null}
                {editingTypeId === type.id ? (
                  <div className="mt-3 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <TextField label="Freeze days" type="number" min={0} max={365} value={freezeDaysText} onChange={(e) => setFreezeDaysText(e.target.value)} />
                      <TextField label="Freezes" type="number" min={0} max={20} value={freezeTimesText} onChange={(e) => setFreezeTimesText(e.target.value)} />
                      <TextField label="Guest passes" type="number" min={0} max={100} value={guestPassesText} onChange={(e) => setGuestPassesText(e.target.value)} />
                    </div>
                    <p className="text-xs text-muted">Applies to memberships sold from now on.</p>
                    {typeError ? <p className="text-xs text-danger">{typeError}</p> : null}
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void saveFreezeAllowance(type.id)} isLoading={isSavingType}>
                        Save
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditingTypeId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold text-ink">Renew a Membership</h2>
        <TextField
          label="Find a member to renew"
          placeholder="Search by name, phone, or member ID"
          value={query}
          onChange={(event) => void runSearch(event.target.value)}
        />
        {isSearching ? (
          <p className="mt-3 text-muted">Searching…</p>
        ) : results.length > 0 ? (
          <div className="mt-3 space-y-2">
            {results.map((member) => (
              <Link
                key={member.memberId}
                href={`/members/${member.memberId}?action=renew`}
                className="flex items-center justify-between rounded-lg border border-line bg-surface px-4 py-3 hover:border-gold/40"
              >
                <span className="text-sm font-medium text-ink">{member.fullName}</span>
                <span className="text-xs text-muted">{member.phone}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
