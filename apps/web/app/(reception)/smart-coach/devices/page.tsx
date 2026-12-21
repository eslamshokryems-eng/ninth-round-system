"use client";

import { useCallback, useEffect, useState } from "react";
import type { StationListItem } from "@9thround/coaching";
import { getCoachingModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { useSmartCoach } from "../../../../src/features/smart-coach/smart-coach-context";
import { clearPairedStation, readPairedStation, savePairedStation, type PairedStation } from "../../../../src/features/smart-coach/station-device";
import { EmptyLine, SectionTitle } from "../../../../src/features/smart-coach/components";
import { formatDateTime, formatTime } from "../../../../src/features/smart-coach/format";
import { Card } from "../../../../src/components/ui/card";
import { Button } from "../../../../src/components/ui/button";
import { Alert } from "../../../../src/components/ui/alert";
import { ConfirmDialog } from "../../../../src/components/ui/confirm-dialog";
import { LoadingState } from "../../../../src/components/ui/loading-state";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextField } from "../../../../src/components/ui/text-field";
import { useToast } from "../../../../src/components/ui/toast";
import { MonitorSmartphone } from "../../../../src/components/ui/icons";

/**
 * Coach stations (device management). Any number of shared devices per branch: a monitor today, tablets later.
 * "Pair this device" stores the station's one-time token in this browser only; the server keeps its hash.
 */
export default function DevicesPage() {
  const { snapshot, reload } = useSmartCoach();
  const toast = useToast();
  const [stations, setStations] = useState<StationListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [paired, setPaired] = useState<PairedStation | null>(null);
  const [repairing, setRepairing] = useState<StationListItem | null>(null);

  const load = useCallback(async () => {
    const r = await getCoachingModule().repo.listStations();
    if (r.isErr) { setError(translateErrorCode(r.error.code)); return; }
    setError(null);
    setStations(r.value);
  }, []);

  useEffect(() => { setPaired(readPairedStation()); void load(); }, [load]);

  if (!snapshot) return <LoadingState />;
  if (!snapshot.can.manageDevices) return <Alert tone="info">Only a Branch Manager or Super Admin manages coach stations.</Alert>;
  const tz = snapshot.settings.timezone;

  async function register() {
    setBusy(true);
    const r = await getCoachingModule().repo.registerStation(name.trim());
    setBusy(false);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    savePairedStation(r.value);
    setPaired(r.value);
    setName("");
    toast.show(`${r.value.deviceName} registered and paired with this device.`);
    void load();
    void reload();
  }

  async function pairHere(st: StationListItem) {
    setBusy(true);
    const r = await getCoachingModule().repo.resetStationToken(st.id);
    setBusy(false);
    setRepairing(null);
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    savePairedStation(r.value);
    setPaired(r.value);
    toast.show(`This device is now ${r.value.deviceName}. Any other browser paired with it must be paired again.`);
    void load();
    void reload();
  }

  async function toggle(st: StationListItem) {
    const r = await getCoachingModule().repo.setStationStatus(st.id, st.status === "active" ? "disabled" : "active");
    if (r.isErr) { toast.show(translateErrorCode(r.error.code), "error"); return; }
    void load();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <MonitorSmartphone className="h-6 w-6 text-muted" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold text-ink">{paired ? `This device is paired as ${paired.deviceName} (${paired.deviceCode})` : "This device is not paired"}</p>
            <p className="text-muted">Pairing stays when coaches sign in and out. Unpairing only affects this browser.</p>
          </div>
        </div>
        {paired ? <Button variant="secondary" onClick={() => { clearPairedStation(); setPaired(null); void reload(); }}>Unpair this device</Button> : null}
      </Card>

      <Card className="space-y-3">
        <SectionTitle title="Register a new station" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1"><TextField label="Device name" placeholder="e.g. Floor monitor, Coach tablet 1" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
          <Button isLoading={busy} disabled={!name.trim()} onClick={() => void register()}>Register &amp; pair this device</Button>
        </div>
        <p className="text-xs text-muted">Do this on the device itself (the floor computer or the tablet).</p>
      </Card>

      <section>
        <SectionTitle title="Stations" count={stations?.length ?? 0} />
        {!stations ? <LoadingState /> : stations.length === 0 ? <EmptyLine>No stations yet.</EmptyLine> : (
          <div className="space-y-2">
            {stations.map((st) => (
              <Card key={st.id} className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{st.deviceName} <span className="text-sm font-normal text-muted">{st.deviceCode}</span>{paired?.stationId === st.id ? <span className="ml-2 text-xs font-semibold text-brand">this device</span> : null}</p>
                  <p className="text-13 text-muted">
                    Last activity {st.lastSeenAt ? `${formatDateTime(st.lastSeenAt, tz)}${st.lastSeenByName ? ` (${st.lastSeenByName})` : ""}` : "never"}
                    {st.activeShift ? ` · ${st.activeShift.coachName} on shift since ${formatTime(st.activeShift.startedAt, tz)}` : " · no active shift"}
                    {st.pendingHandover ? ` · handover pending from ${st.pendingHandover.outgoingCoachName}` : ""}
                  </p>
                </div>
                <StatusBadge label={st.status === "active" ? "Active" : "Disabled"} tone={st.status === "active" ? "success" : "neutral"} />
                <Button size="sm" variant="secondary" onClick={() => setRepairing(st)}>Pair this device</Button>
                <Button size="sm" variant={st.status === "active" ? "danger" : "secondary"} onClick={() => void toggle(st)}>{st.status === "active" ? "Disable" : "Enable"}</Button>
              </Card>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog open={!!repairing} title={`Pair this device as ${repairing?.deviceName ?? ""}?`} isLoading={busy}
        description="A new pairing key is issued. Any other browser paired with this station stops being recognised and must be paired again."
        confirmLabel="Pair" onConfirm={() => repairing && void pairHere(repairing)} onCancel={() => setRepairing(null)} />
    </div>
  );
}
