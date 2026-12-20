/**
 * Words the Leo voice UI shows (ported from the hotel app, copy rewritten for Technova). Pure: no React.
 * No em dashes in any of these strings.
 */
import type { VoiceSnapshot, VoiceState } from "@/lib/voice/types";
import type { LeoState } from "./LeoMark";

/** Where an admin sets up Leo Voice (the card on the AI settings page has this anchor). */
export const VOICE_SETTINGS_PATH = "/settings/ai#leo-voice";
export const GEMINI_KEY_URL = "https://aistudio.google.com/apikey";

export const VOICE_STATE_LABEL: Record<VoiceState, string> = {
  idle: "Voice is off",
  connecting: "Connecting…",
  listening: "Listening",
  user_speaking: "You are speaking",
  thinking: "Thinking",
  acting: "Working on it",
  speaking: "Speaking",
  interrupted: "Stopped, go ahead",
  reconnecting: "Reconnecting…",
  error: "Voice could not start",
};

/** Short launcher caption per voice state (the badge is small, so are the words). */
export const LAUNCHER_VOICE_CAPTION: Partial<Record<VoiceState, string>> = {
  listening: "Listening",
  user_speaking: "Listening",
  interrupted: "Listening",
  thinking: "Thinking",
  acting: "Working",
  speaking: "Speaking",
  connecting: "Connecting",
  reconnecting: "Connecting",
};
export const LAUNCHER_VOICE_FALLBACK = "Voice on";

/** A voice session is open (or failed and is waiting for the user): the voice dock is on screen. */
export function isVoiceActive(state: VoiceState): boolean {
  return state !== "idle";
}

/** A session is open and working (not failed): drives the launcher's gold "live" dot. */
export function isVoiceLive(state: VoiceState): boolean {
  return state !== "idle" && state !== "error";
}

/** The lion badge's own animation for a voice state. */
export function leoMarkStateFor(state: VoiceState): LeoState {
  switch (state) {
    case "thinking":
    case "acting":
    case "connecting":
    case "reconnecting":
      return "thinking";
    case "speaking":
      return "speaking";
    case "listening":
    case "user_speaking":
    case "interrupted":
      return "listening";
    case "error":
      return "still";
    default:
      return "idle";
  }
}

/** The line under the orb: the engine state, refined by mute / push-to-talk. */
export function voiceStatusLine(s: Pick<VoiceSnapshot, "state" | "muted" | "pushToTalk" | "pttHeld">): string {
  if (s.state === "error" || s.state === "connecting" || s.state === "reconnecting") return VOICE_STATE_LABEL[s.state];
  if (s.muted && (s.state === "listening" || s.state === "interrupted")) return "Mic is muted";
  if (s.pushToTalk && !s.pttHeld && s.state === "listening") return "Hold the button to talk";
  return VOICE_STATE_LABEL[s.state];
}

export type VoiceErrorKind = "mic_denied" | "no_mic" | "unsupported" | "insecure" | "not_configured" | "disabled" | "quota" | "network" | "other";

export interface VoiceErrorCopy {
  kind: VoiceErrorKind;
  title: string;
  body: string;
}

const ERROR_KIND: Record<string, VoiceErrorKind> = {
  mic_denied: "mic_denied",
  permission_denied: "mic_denied",
  "not-allowed": "mic_denied",
  notallowederror: "mic_denied",
  "service-not-allowed": "mic_denied",
  no_mic: "no_mic",
  mic_unavailable: "no_mic",
  "audio-capture": "no_mic",
  notfounderror: "no_mic",
  not_found: "no_mic",
  unsupported: "unsupported",
  not_supported: "unsupported",
  "language-not-supported": "unsupported",
  speech_unavailable: "unsupported",
  insecure_context: "insecure",
  not_configured: "not_configured",
  disabled: "disabled",
  voice_disabled: "disabled",
  voice_off: "disabled",
  quota: "quota",
  rate_limit: "quota",
  resource_exhausted: "quota",
  network: "network",
  provider_error: "network",
  upstream: "network",
  connection: "network",
  connection_lost: "network",
  setup_timeout: "network",
};

/**
 * `fallback:<reason>` (engine): Live voice could not start or dropped, and the session keeps running on
 * the free browser engine. Returns the one-line note to show, or null for any other code.
 */
export function voiceFallbackNote(err: { code: string } | null | undefined): string | null {
  if (!err || !err.code.startsWith("fallback:")) return null;
  return "Live voice could not start, so voice is in basic mode for now.";
}

/**
 * A "disabled" error that is about voice only: the owner turned Leo voice off while text AI stays on (the server's
 * VOICE_OFF / the controller's status check say "Voice for Leo is turned off ..."), or an explicit voice_disabled code.
 */
function isVoiceOnlyOff(err: { code: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code.toLowerCase();
  if (code === "voice_disabled" || code === "voice_off") return true;
  return /\bvoice\b/i.test(err.message ?? "");
}

/** A clear message (and what to do instead) for an engine error code. */
export function voiceErrorCopy(err: { code: string; message?: string } | null | undefined): VoiceErrorCopy {
  const kind = (err && ERROR_KIND[err.code.toLowerCase()]) || "other";
  switch (kind) {
    case "mic_denied":
      return { kind, title: "Microphone permission was not given", body: "Allow the microphone in your browser's address bar and try again. Until then you can type your question." };
    case "no_mic":
      return { kind, title: "No microphone found", body: "Plug in a microphone or headset and try again, or type your question." };
    case "unsupported":
      return { kind, title: "Voice does not work in this browser", body: "This browser has no speech recognition (Firefox, for example). Open Chrome or Edge, or type your question." };
    case "insecure":
      return { kind, title: "Voice needs a secure page", body: "The microphone only works on HTTPS (or localhost). Open the app from an https:// address, or type your question." };
    case "not_configured":
      return { kind, title: "Leo Voice is not set up", body: "Live voice needs a Gemini key. Until then, type your question." };
    case "disabled":
      // the same code covers "only voice is off" (text chat still works) and "the whole assistant is off"
      if (isVoiceOnlyOff(err)) {
        return { kind, title: "Leo voice is turned off", body: `${err?.message?.trim() || "An admin has turned Leo voice off for this organization."} You can still type to Leo.` };
      }
      return { kind, title: "The assistant is turned off", body: "An admin has turned Assistant Leo off for this organization." };
    case "quota":
      return { kind, title: "Live voice is busy right now", body: "The free limit seems to be used up. Try the basic browser voice, or type your question." };
    case "network":
      return { kind, title: "Could not connect", body: "Check your internet connection and try again, or type your question." };
    default:
      return { kind, title: "Voice could not start", body: err?.message?.trim() || "Try again, or type your question." };
  }
}

/** "0.8s" style latency hint. */
export function formatLatency(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)}s`;
}
