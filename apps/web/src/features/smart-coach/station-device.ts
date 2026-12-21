/**
 * Which Coach Station this browser is. Pairing (Smart Coach → Coach stations) stores the station id and the token the
 * server showed once; the server keeps only the token's SHA-256. Signing out or switching coach never clears this, so
 * the device stays the same station across shifts. Clearing it only unpairs this browser.
 */
export interface PairedStation {
  stationId: string;
  token: string;
  deviceName: string;
  deviceCode: string;
}

const KEY = "smartCoach.station.v1";

export function readPairedStation(): PairedStation | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<PairedStation>;
    if (!v.stationId || !v.token) return null;
    return { stationId: v.stationId, token: v.token, deviceName: v.deviceName ?? "", deviceCode: v.deviceCode ?? "" };
  } catch {
    return null;
  }
}

export function savePairedStation(station: PairedStation): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(station));
  } catch {
    /* storage unavailable: the device simply stays unpaired */
  }
}

export function clearPairedStation(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
