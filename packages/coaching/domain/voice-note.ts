import { NOTE_MAX_LENGTH } from "./smart-coach";

/**
 * Voice notes: the coach speaks, the browser's own speech recognition turns it into text, and the text is added to
 * the note field for the coach to check and save. Nothing is recorded or stored; only the edited text is saved,
 * through the same addNote / correctNote use cases as a typed note.
 */

/** Egyptian Arabic first; the browser falls back to its generic Arabic model when it has no ar-EG one. */
export const VOICE_NOTE_LANG = "ar-EG";

export type VoiceNoteError = "not_allowed" | "no_microphone" | "network" | "no_speech" | "unsupported_language" | "aborted" | "unknown";

/** Map a SpeechRecognition error code (web standard) to our small set. */
export function voiceErrorFromCode(code: string | null | undefined): VoiceNoteError {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "not_allowed";
    case "audio-capture":
      return "no_microphone";
    case "network":
      return "network";
    case "no-speech":
      return "no_speech";
    case "language-not-supported":
      return "unsupported_language";
    case "aborted":
      return "aborted";
    default:
      return "unknown";
  }
}

/** Plain-language message for the coach on the floor. "aborted" is the coach's own stop and gets no message. */
export function voiceErrorMessage(error: VoiceNoteError): string | null {
  switch (error) {
    case "not_allowed":
      return "Microphone is blocked. Allow the microphone for this site in the browser, then try again.";
    case "no_microphone":
      return "No microphone found on this device.";
    case "network":
      return "Voice notes need an internet connection. Type the note instead.";
    case "no_speech":
      return "Didn't hear anything. Tap the mic and speak again.";
    case "unsupported_language":
      return "This browser can't write Arabic from voice. Type the note instead.";
    case "aborted":
      return null;
    default:
      return "Voice note stopped. Tap the mic to try again, or type the note.";
  }
}

/**
 * Add spoken text to what is already in the note: one space between them, collapsed whitespace, and never past the
 * note's length limit (the end is cut, so the coach sees exactly what will be saved).
 */
export function appendSpokenText(existing: string, spoken: string, max: number = NOTE_MAX_LENGTH): string {
  const add = spoken.replace(/\s+/g, " ").trim();
  if (!add) return existing.slice(0, max);
  const base = existing.replace(/[ \t]+$/, "");
  const joined = base ? `${base} ${add}` : add;
  return joined.slice(0, max);
}
