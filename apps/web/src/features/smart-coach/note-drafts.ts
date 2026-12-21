/**
 * Unsent post-session notes are kept on the device per coach and member, with the request id the save will use. If the
 * connection drops mid-save, the coach taps Save again and the server returns the note it may already have stored
 * (same request id) instead of creating a second one. A draft is removed only after a confirmed save.
 */
export interface NoteDraft {
  trainingFocus: string[];
  notes: string;
  followUpRequired: boolean;
  clientRequestId: string;
  updatedAt: number;
}

const PREFIX = "smartCoach.noteDraft.v1:";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const key = (coachId: string, memberId: string) => `${PREFIX}${coachId}:${memberId}`;

export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

export function readDraft(coachId: string, memberId: string): NoteDraft | null {
  try {
    const raw = window.localStorage.getItem(key(coachId, memberId));
    if (!raw) return null;
    const d = JSON.parse(raw) as NoteDraft;
    if (!d.clientRequestId || Date.now() - (d.updatedAt ?? 0) > MAX_AGE_MS) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeDraft(coachId: string, memberId: string, draft: NoteDraft): void {
  try {
    window.localStorage.setItem(key(coachId, memberId), JSON.stringify(draft));
  } catch {
    /* storage unavailable */
  }
}

export function clearDraft(coachId: string, memberId: string): void {
  try {
    window.localStorage.removeItem(key(coachId, memberId));
  } catch {
    /* ignore */
  }
}
