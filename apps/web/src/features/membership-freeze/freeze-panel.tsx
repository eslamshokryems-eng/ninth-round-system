"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addDaysToIso,
  currentFreeze,
  freezeReturnDate,
  freezeState,
  freezeTimesUsed,
  isWithinAllowance,
  openFreeze,
  type MembershipFreeze,
  type MembershipHistoryEntry,
} from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate, isIsoDate, todayIso } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { DateField } from "../../components/ui/date-field";
import { TextField } from "../../components/ui/text-field";
import { StatusBadge, type StatusTone } from "../../components/ui/status-badge";
import { Snowflake } from "../../components/ui/icons";

/** Who may freeze / end / cancel (freeze_membership() checks the same, plus the branch). */
export const CAN_FREEZE = new Set(["reception", "branch_manager", "super_admin"]);
/** Above the allowance, past start dates, past end dates and the allowance itself. */
export const CAN_OVERRIDE_FREEZE = new Set(["branch_manager", "super_admin"]);

const QUICK_DAYS = [7, 14, 30];

const STATE_LABEL: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: "Frozen now", tone: "info" },
  scheduled: { label: "Scheduled", tone: "warning" },
  finished: { label: "Finished", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export interface FreezePanelProps {
  memberId: string;
  membership: MembershipHistoryEntry;
  role: string | null;
  /** Reload the member (end date changed). The page keeps `notice` on screen across the reload. */
  onChanged: (notice: string) => void;
  /** Check the member in right after "End freeze and check in". */
  onCheckIn: () => Promise<void>;
}

/** Member page: freeze balance, Freeze dialog, the running / scheduled freeze, and the freeze history. */
export function FreezePanel({ memberId, membership, role, onChanged, onCheckIn }: FreezePanelProps) {
  const today = todayIso();
  const canFreeze = !!role && CAN_FREEZE.has(role);
  const canOverride = !!role && CAN_OVERRIDE_FREEZE.has(role);

  const [freezes, setFreezes] = useState<MembershipFreeze[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [startDate, setStartDate] = useState(today);
  const [daysText, setDaysText] = useState("14");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [isEditingAllowance, setIsEditingAllowance] = useState(false);
  const [allowDaysText, setAllowDaysText] = useState("");
  const [allowTimesText, setAllowTimesText] = useState("");
  const [allowReason, setAllowReason] = useState("");

  const load = useCallback(async () => {
    const result = await getReceptionModule().membershipFreezes.listForMember(memberId);
    if (result.isErr) {
      setLoadError(translateErrorCode(result.error.code));
      return;
    }
    setLoadError(null);
    setFreezes(result.value);
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  const own = useMemo(() => freezes.filter((f) => f.membershipId === membership.membershipId), [freezes, membership.membershipId]);
  const allowance = {
    daysAllowed: membership.freezeDaysAllowed ?? 0,
    timesAllowed: membership.freezeTimesAllowed ?? 0,
    daysUsed: membership.freezeDaysUsed ?? 0,
  };
  const timesUsed = freezeTimesUsed(own);
  const daysLeft = Math.max(0, allowance.daysAllowed - allowance.daysUsed);
  const running = currentFreeze(own, today);
  const open = openFreeze(own, today);

  const days = Number(daysText);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= 365;
  const startValid = isIsoDate(startDate);
  const within = daysValid && startValid && isWithinAllowance(allowance, timesUsed, days, startDate, today);
  const needsManager = daysValid && startValid && !within;
  const newEnd = daysValid ? addDaysToIso(membership.endDate, days) : null;
  const canSave = canFreeze && daysValid && startValid && (!needsManager || (canOverride && reason.trim().length > 0));

  async function run(action: () => Promise<{ isErr: boolean; error?: { code: string } }>, done: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await action();
    setBusy(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error?.code ?? "FREEZE_FAILED"));
      return false;
    }
    setMessage(done);
    void load();
    onChanged(done);
    return true;
  }

  async function handleFreeze() {
    if (!canSave || !newEnd) return;
    const ok = await run(
      () => getReceptionModule().membershipFreezes.freeze({ membershipId: membership.membershipId, startDate, days, reason: reason.trim() || null }),
      `Frozen for ${days} day${days === 1 ? "" : "s"} from ${formatDate(startDate)}. New end date: ${formatDate(newEnd)}.`,
    );
    if (ok) {
      setIsOpen(false);
      setReason("");
    }
  }

  async function handleEnd(andCheckIn: boolean) {
    if (!running) return;
    const ok = await run(() => getReceptionModule().membershipFreezes.unfreeze(running.freezeId, null), "Freeze ended. Unused days were taken off the end date.");
    if (ok && andCheckIn) await onCheckIn();
  }

  async function handleCancelScheduled() {
    if (!open || open.startDate <= today) return;
    await run(() => getReceptionModule().membershipFreezes.cancel(open.freezeId), "Scheduled freeze cancelled.");
  }

  async function handleSaveAllowance() {
    const d = Number(allowDaysText);
    const t = Number(allowTimesText);
    const ok = await run(
      () => getReceptionModule().membershipFreezes.setAllowance({ membershipId: membership.membershipId, days: d, times: t, reason: allowReason.trim() || null }),
      "Freeze allowance saved.",
    );
    if (ok) setIsEditingAllowance(false);
  }

  return (
    <Card className="space-y-4" data-testid="freeze-panel">
      <div className="flex flex-wrap items-center gap-3">
        <Snowflake className="h-4 w-4 text-info" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-ink">Freeze</h2>
        <span className="text-sm text-muted" data-testid="freeze-balance">
          {daysLeft} of {allowance.daysAllowed} days left · {timesUsed} of {allowance.timesAllowed} freezes used
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {canOverride ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAllowDaysText(String(allowance.daysAllowed));
                setAllowTimesText(String(allowance.timesAllowed));
                setAllowReason("");
                setIsEditingAllowance((v) => !v);
              }}
            >
              Edit allowance
            </Button>
          ) : null}
          {canFreeze && !open ? (
            <Button variant="secondary" size="sm" onClick={() => setIsOpen((v) => !v)} data-testid="freeze-open">
              {isOpen ? "Cancel" : "Freeze"}
            </Button>
          ) : null}
        </div>
      </div>

      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}

      {running ? (
        <div className="flex flex-wrap items-center gap-3 rounded-card bg-info-soft px-3 py-2 text-sm text-info" data-testid="freeze-running">
          <span>
            Frozen since {formatDate(running.startDate)} — back on {formatDate(freezeReturnDate(running))}.
          </span>
          {canFreeze ? (
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void handleEnd(false)} isLoading={busy}>
                End freeze today
              </Button>
              <Button size="sm" onClick={() => void handleEnd(true)} isLoading={busy} data-testid="freeze-end-check-in">
                End freeze and check in
              </Button>
            </div>
          ) : null}
        </div>
      ) : open ? (
        <div className="flex flex-wrap items-center gap-3 rounded-card bg-warning-soft px-3 py-2 text-sm text-warning">
          <span>
            Freeze scheduled: {formatDate(open.startDate)} for {open.plannedDays} days (back on {formatDate(freezeReturnDate(open))}).
          </span>
          {canFreeze ? (
            <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void handleCancelScheduled()} isLoading={busy}>
              Cancel scheduled freeze
            </Button>
          ) : null}
        </div>
      ) : null}

      {isOpen ? (
        <div className="space-y-3 border-t border-line pt-4" data-testid="freeze-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <DateField
              label="Start date"
              testId="freeze-start"
              required
              value={startDate}
              onChange={setStartDate}
              quickPicks={[{ label: "Today", value: today }]}
            />
            <div className="space-y-2">
              <TextField label="Days" type="number" min={1} max={365} value={daysText} onChange={(e) => setDaysText(e.target.value)} data-testid="freeze-days" />
              <div className="flex gap-2">
                {QUICK_DAYS.map((d) => (
                  <Button key={d} type="button" size="sm" variant={daysText === String(d) ? "primary" : "secondary"} onClick={() => setDaysText(String(d))}>
                    {d} days
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <TextField
            label={needsManager ? "Reason (required)" : "Reason"}
            placeholder="Travel, exams, injury…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {newEnd ? (
            <p className="text-sm text-muted" data-testid="freeze-preview">
              New end date: <span className="font-medium text-ink">{formatDate(newEnd)}</span> (was {formatDate(membership.endDate)})
            </p>
          ) : null}
          {needsManager ? (
            <p className="text-sm text-warning">
              {canOverride
                ? "Above the allowance or a past start date: your approval is recorded with the reason."
                : "This is above the allowance (or starts in the past). A branch manager has to do this one."}
            </p>
          ) : null}
          <Button onClick={() => void handleFreeze()} isLoading={busy} disabled={!canSave} data-testid="freeze-save">
            Freeze membership
          </Button>
        </div>
      ) : null}

      {isEditingAllowance ? (
        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-4">
          <TextField label="Days allowed" type="number" min={0} max={365} value={allowDaysText} onChange={(e) => setAllowDaysText(e.target.value)} />
          <TextField label="Freezes allowed" type="number" min={0} max={20} value={allowTimesText} onChange={(e) => setAllowTimesText(e.target.value)} />
          <TextField label="Reason" value={allowReason} onChange={(e) => setAllowReason(e.target.value)} />
          <div className="self-end">
            <Button onClick={() => void handleSaveAllowance()} isLoading={busy}>
              Save allowance
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {message ? <p className="text-sm text-gold">{message}</p> : null}

      {own.length > 0 ? (
        <div className="overflow-x-auto border-t border-line pt-3">
          <table className="ui-table w-full text-left text-sm" data-testid="freeze-history">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">From</th>
                <th className="px-3 py-2">Back on</th>
                <th className="px-3 py-2">Days</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">By</th>
              </tr>
            </thead>
            <tbody>
              {own.map((f) => {
                const state = STATE_LABEL[freezeState(f, today)] ?? { label: "—", tone: "neutral" as StatusTone };
                return (
                  <tr key={f.freezeId} className="border-t border-line">
                    <td className="px-3 py-2">{formatDate(f.startDate)}</td>
                    <td className="px-3 py-2">{f.cancelledAt ? "—" : formatDate(freezeReturnDate(f))}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {f.actualDays !== null ? `${f.actualDays} of ${f.plannedDays}` : f.plannedDays}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge label={f.overAllowance ? `${state.label} · approved` : state.label} tone={state.tone} />
                    </td>
                    <td className="px-3 py-2 text-muted">{f.reason ?? "—"}</td>
                    <td className="px-3 py-2 text-muted">{f.createdByName ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}
