import { describe, expect, it } from "vitest";
import { appendSpokenText, voiceErrorFromCode, voiceErrorMessage, VOICE_NOTE_LANG } from "./voice-note";
import { NOTE_MAX_LENGTH } from "./smart-coach";

describe("voice notes", () => {
  it("uses Egyptian Arabic", () => {
    expect(VOICE_NOTE_LANG).toBe("ar-EG");
  });

  it("appends spoken text with one space", () => {
    expect(appendSpokenText("", "محتاج يشتغل على الدفاع")).toBe("محتاج يشتغل على الدفاع");
    expect(appendSpokenText("Good session.", "  ركبته   تعبانة ")).toBe("Good session. ركبته تعبانة");
    expect(appendSpokenText("Good session.   ", "تمام")).toBe("Good session. تمام");
  });

  it("keeps line breaks the coach typed", () => {
    expect(appendSpokenText("Line one\n", "سطر")).toBe("Line one\n سطر");
  });

  it("ignores empty speech", () => {
    expect(appendSpokenText("note", "   ")).toBe("note");
  });

  it("never goes past the note limit", () => {
    const long = "ا".repeat(NOTE_MAX_LENGTH - 2);
    const out = appendSpokenText(long, "كلام كتير");
    expect(out.length).toBe(NOTE_MAX_LENGTH);
    expect(appendSpokenText("abc", "defgh", 5)).toBe("abc d");
  });

  it("maps browser errors to plain messages", () => {
    expect(voiceErrorFromCode("not-allowed")).toBe("not_allowed");
    expect(voiceErrorFromCode("service-not-allowed")).toBe("not_allowed");
    expect(voiceErrorFromCode("audio-capture")).toBe("no_microphone");
    expect(voiceErrorFromCode("network")).toBe("network");
    expect(voiceErrorFromCode("no-speech")).toBe("no_speech");
    expect(voiceErrorFromCode("language-not-supported")).toBe("unsupported_language");
    expect(voiceErrorFromCode("aborted")).toBe("aborted");
    expect(voiceErrorFromCode("whatever")).toBe("unknown");
    expect(voiceErrorFromCode(undefined)).toBe("unknown");
    expect(voiceErrorMessage("aborted")).toBeNull();
    for (const e of ["not_allowed", "no_microphone", "network", "no_speech", "unsupported_language", "unknown"] as const) {
      expect(voiceErrorMessage(e)).toBeTruthy();
    }
  });
});
