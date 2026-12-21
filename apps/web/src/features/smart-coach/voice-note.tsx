"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VOICE_NOTE_LANG, voiceErrorFromCode, voiceErrorMessage } from "@9thround/coaching";
import { Mic, MicOff, Square } from "../../components/ui/icons";

/**
 * Voice notes with the browser's own speech recognition (Web Speech API): Chrome on the floor computer, Safari on an
 * iPad. No extra service or cost. The app records nothing: the browser turns speech into text and we only keep the
 * text the coach saves. In Chrome the browser itself sends the audio to Google's speech service to do this.
 */

interface RecognitionAlternative { transcript: string }
interface RecognitionResult { isFinal: boolean; length: number; [index: number]: RecognitionAlternative }
interface RecognitionEvent { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } }
interface RecognitionErrorEvent { error: string }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

/** The browser's recognizer, or null where there is none (Firefox, older browsers, server render). */
export function speechRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Stop listening on its own after this long, so a forgotten mic never stays open. */
const MAX_LISTEN_MS = 90_000;

export function useVoiceNote(onText: (text: string) => void) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  // Decided after mount so the server render and the first client render match.
  useEffect(() => { setSupported(speechRecognitionCtor() !== null); }, []);

  const clearTimer = () => { if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; } };

  const stop = useCallback(() => { recRef.current?.stop(); }, []);

  const start = useCallback(() => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor || recRef.current) return;
    const rec = new Ctor();
    rec.lang = VOICE_NOTE_LANG;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let pending = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const text = result?.[0]?.transcript ?? "";
        if (result?.isFinal) onTextRef.current(text);
        else pending += text;
      }
      setInterim(pending.trim());
    };
    rec.onerror = (e) => { setError(voiceErrorMessage(voiceErrorFromCode(e.error))); };
    rec.onend = () => {
      clearTimer();
      recRef.current = null;
      setListening(false);
      setInterim("");
    };
    setError(null);
    setInterim("");
    try {
      rec.start();
    } catch {
      setError(voiceErrorMessage("unknown"));
      return;
    }
    recRef.current = rec;
    setListening(true);
    clearTimer();
    timerRef.current = setTimeout(() => rec.stop(), MAX_LISTEN_MS);
  }, []);

  useEffect(() => () => { clearTimer(); recRef.current?.abort(); recRef.current = null; }, []);

  return { supported, listening, interim, error, start, stop };
}

/**
 * Mic button for a note field. Tap to speak, tap again to stop; the words go into the note for the coach to check.
 * Where the browser can't do it, it says so (or, compact on a card, it stays out of the way).
 */
export function VoiceNoteButton({ onText, disabled, compact }: { onText: (text: string) => void; disabled?: boolean; compact?: boolean }) {
  const { supported, listening, interim, error, start, stop } = useVoiceNote(onText);

  useEffect(() => { if (disabled && listening) stop(); }, [disabled, listening, stop]);

  if (supported === null) return null;
  if (!supported) {
    if (compact) return null;
    return (
      <p className="flex items-start gap-2 text-13 text-muted">
        <MicOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Voice notes need Chrome or Safari. On a phone or tablet you can also tap the mic on the keyboard.</span>
      </p>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={disabled} onClick={listening ? stop : start} aria-pressed={listening}
          aria-label={listening ? "Stop voice note" : "Speak note in Arabic"}
          className={`inline-flex items-center justify-center gap-2 rounded-control border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            compact ? "min-h-8 px-3 text-13" : "min-h-11 px-4 text-sm"} ${
            listening ? "border-danger bg-danger text-white" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}>
          {listening ? <Square className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
          {listening ? "Stop" : "Speak note"}
        </button>
        {listening ? (
          <span className="flex min-w-0 items-center gap-2 text-13 text-ink-2" aria-live="polite">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-danger" aria-hidden="true" />
            <span dir="auto" className="truncate">{interim || "Listening… speak in Arabic"}</span>
          </span>
        ) : null}
      </div>
      {error ? <p className="text-13 text-danger" role="alert">{error}</p> : null}
    </div>
  );
}
