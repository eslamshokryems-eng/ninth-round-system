"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TrainerPlayer, TrainerSummary } from "@9thround/reception";
import { useAuthStore } from "../../../src/features/auth/store";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { deriveMembershipStatus } from "../../../src/lib/membership-status";
import { Card } from "../../../src/components/ui/card";
import { SelectField } from "../../../src/components/ui/select-field";
import { TextField } from "../../../src/components/ui/text-field";
import { StatCard } from "../../../src/components/ui/stat-card";
import { PageHeader } from "../../../src/components/ui/page-header";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { StatusBadge, membershipStatusTone } from "../../../src/components/ui/status-badge";
import { SkeletonTable } from "../../../src/components/ui/loading-skeleton";
import { formatDate } from "../../../src/lib/dates";
import { Users } from "../../../src/components/ui/icons";

type SortMode = "soonest" | "latest" | "name";


/**
 * Trainers (view-only) — reads the existing coach assignment
 * (memberships.coach_id, set at registration/renewal) and the existing
 * membership dates/status. This page creates no new assignment data; the
 * registration/renewal flow remains the only place a coach is assigned.
 */
export default function TrainersPage() {
  const branchId = useAuthStore((state) => state.branchId);

  const [trainers, setTrainers] = useState<TrainerSummary[]>([]);
  const [isLoadingTrainers, setIsLoadingTrainers] = useState(true);
  const [trainersError, setTrainersError] = useState<string | null>(null);

  const [selectedTrainerId, setSelectedTrainerId] = useState<string>("");
  const [players, setPlayers] = useState<TrainerPlayer[]>([]);
  const [isLoadingPlayers, setIsLoadingPlayers] = useState(false);
  const [playersError, setPlayersError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("soonest");

  const loadTrainers = useCallback(async () => {
    if (!branchId) return;
    setIsLoadingTrainers(true);
    setTrainersError(null);
    const result = await getReceptionModule().listTrainers.execute(branchId);
    setIsLoadingTrainers(false);
    if (result.isErr) {
      setTrainersError("Could not load trainers.");
      return;
    }
    setTrainers(result.value);
  }, [branchId]);

  useEffect(() => {
    void loadTrainers();
  }, [loadTrainers]);

  const loadPlayers = useCallback(async () => {
    if (!branchId || !selectedTrainerId) {
      setPlayers([]);
      return;
    }
    setIsLoadingPlayers(true);
    setPlayersError(null);
    const result = await getReceptionModule().listTrainerPlayers.execute({ branchId, trainerId: selectedTrainerId });
    setIsLoadingPlayers(false);
    if (result.isErr) {
      setPlayersError("Could not load this trainer's players.");
      return;
    }
    setPlayers(result.value);
  }, [branchId, selectedTrainerId]);

  useEffect(() => {
    void loadPlayers();
  }, [loadPlayers]);

  useEffect(() => {
    setSearch("");
  }, [selectedTrainerId]);

  const selectedTrainer = trainers.find((t) => t.trainerId === selectedTrainerId) ?? null;

  const filteredPlayers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = query
      ? players.filter(
          (p) => p.memberFullName.toLowerCase().includes(query) || p.memberCode.toLowerCase().includes(query),
        )
      : players;

    const sorted = [...filtered];
    if (sortMode === "soonest") sorted.sort((a, b) => a.endDate.localeCompare(b.endDate));
    else if (sortMode === "latest") sorted.sort((a, b) => b.endDate.localeCompare(a.endDate));
    else sorted.sort((a, b) => a.memberFullName.localeCompare(b.memberFullName));
    return sorted;
  }, [players, search, sortMode]);

  const summary = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    for (const player of players) {
      const status = deriveMembershipStatus(player.status, player.endDate).text;
      if (status === "Expiring Soon") expiringSoon += 1;
      else if (status === "Expired") expired += 1;
      else active += 1;
    }
    return { total: players.length, active, expiringSoon, expired };
  }, [players]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Trainers" subtitle="View-only — coach assignments happen at registration or renewal." />

      <Card>
        <SelectField
          label="Select Trainer"
          value={selectedTrainerId}
          onChange={(event) => setSelectedTrainerId(event.target.value)}
        >
          <option value="">— Choose a trainer —</option>
          {trainers.map((trainer) => (
            <option key={trainer.trainerId} value={trainer.trainerId}>
              {trainer.fullName} ({trainer.playerCount} {trainer.playerCount === 1 ? "player" : "players"})
            </option>
          ))}
        </SelectField>
      </Card>

      {!selectedTrainerId ? (
        isLoadingTrainers ? (
          <p className="text-muted">Loading…</p>
        ) : trainersError ? (
          <EmptyState variant="error" message={trainersError} actionLabel="Try Again" onAction={() => void loadTrainers()} />
        ) : trainers.length === 0 ? (
          <EmptyState message="No trainers found for this branch." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {trainers.map((trainer) => (
              <button
                key={trainer.trainerId}
                type="button"
                onClick={() => setSelectedTrainerId(trainer.trainerId)}
                className="rounded-card border border-line bg-surface p-5 text-left transition-colors hover:border-gold/40"
              >
                <p className="text-lg font-semibold text-ink">{trainer.fullName}</p>
                <p className="mt-1 text-sm text-muted">
                  {trainer.playerCount} {trainer.playerCount === 1 ? "Player" : "Players"}
                </p>
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold text-ink">{selectedTrainer?.fullName ?? "—"}</h2>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Total Players" icon={Users} value={summary.total} />
            <StatCard label="Active" value={summary.active} tone="success" />
            <StatCard label="Expiring Soon" value={summary.expiringSoon} tone="warning" />
            <StatCard label="Expired" value={summary.expired} tone="danger" />
          </div>

          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TextField
                  label="Search"
                  placeholder="Player name or member code"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <div className="sm:w-56">
                <SelectField
                  label="Sort by"
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value as SortMode)}
                >
                  <option value="soonest">Expiring soonest</option>
                  <option value="latest">Latest expiration</option>
                  <option value="name">Player name</option>
                </SelectField>
              </div>
            </div>
          </Card>

          {isLoadingPlayers ? (
            <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-sm">
              <table className="ui-table w-full text-left text-sm">
                <tbody>
                  <SkeletonTable rows={4} columns={4} />
                </tbody>
              </table>
            </div>
          ) : playersError ? (
            <EmptyState variant="error" message={playersError} actionLabel="Try Again" onAction={() => void loadPlayers()} />
          ) : filteredPlayers.length === 0 ? (
            <EmptyState
              message={
                players.length === 0
                  ? "No players are currently assigned to this trainer."
                  : "No players match your search."
              }
              actionLabel={players.length > 0 && search ? "Clear Search" : undefined}
              onAction={players.length > 0 && search ? () => setSearch("") : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-sm">
              <table className="ui-table w-full text-left text-sm">
                <thead className="bg-surface text-xs uppercase text-muted">
                  <tr>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-4 py-3">Start Date</th>
                    <th className="px-4 py-3">Expiration</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlayers.map((player) => {
                    const status = deriveMembershipStatus(player.status, player.endDate);
                    return (
                      <tr key={player.membershipId} className="border-t border-line">
                        <td className="px-4 py-3 text-ink">{player.memberFullName}</td>
                        <td className="px-4 py-3 text-muted">{formatDate(player.startDate)}</td>
                        <td className="px-4 py-3 text-muted">{formatDate(player.endDate)}</td>
                        <td className="px-4 py-3">
                          <StatusBadge label={status.text} tone={membershipStatusTone(status.text)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
