/**
 * Public types of Leo's realtime voice engine (shared contract with the voice UI).
 *
 * ONE BRAIN, MULTIPLE INTERFACES: the voice layer only listens, speaks, detects turns and barge-in.
 * Every organization question or action goes to the text agent through `askLeoFromVoice` (Leo chat store), so
 * voice and text share one conversation, one history and the same confirmation cards.
 */

export type VoiceState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'user_speaking'
  | 'thinking'
  | 'acting'
  | 'speaking'
  | 'interrupted'
  | 'reconnecting'
  | 'error';

export type VoiceEngineKind = 'gemini_live' | 'browser';

/**
 * Error codes in `VoiceSnapshot.error`.
 *
 * Fatal (state `error`): mic_denied, mic_unavailable, unsupported, insecure_context, disabled,
 * not_configured, rate_limit, provider_error, quota, connection_lost, speech_unavailable, unknown.
 *
 * Informational (the session keeps running on the browser engine): `fallback:<reason>`, where reason
 * is one of quota | rate_limit | provider_error | not_configured | network | unsupported | setup_timeout.
 * The UI can show "Voice abhi basic mode mein hai" once.
 */
export type VoiceErrorCode =
  | 'mic_denied'
  | 'mic_unavailable'
  | 'unsupported'
  | 'insecure_context'
  | 'disabled'
  | 'not_configured'
  | 'rate_limit'
  | 'provider_error'
  | 'quota'
  | 'network'
  | 'connection_lost'
  | 'speech_unavailable'
  | 'setup_timeout'
  | 'unknown'
  | `fallback:${string}`;

export interface VoiceError {
  code: VoiceErrorCode | string;
  message: string;
}

export interface VoiceSnapshot {
  state: VoiceState;
  engine: VoiceEngineKind | null;
  muted: boolean;
  pushToTalk: boolean;
  pttHeld: boolean;
  /** Live caption of what the user is saying (current turn). */
  partialUser: string;
  /** Live caption of what Leo is saying (current turn). */
  partialLeo: string;
  error: VoiceError | null;
  /** Last measured end-of-user-turn -> first audio of Leo's answer, in ms. */
  lastLatencyMs: number | null;
  deviceId: string | null;
}

export interface VoiceLevels {
  /** Smoothed 0..1 level of the REAL microphone signal. */
  input: number;
  /** Smoothed 0..1 level of the REAL playback signal (simulated from speech boundaries on the browser engine). */
  output: number;
}

export type VoiceStartEngine = 'auto' | 'gemini_live' | 'browser';

export interface LeoVoiceApi {
  snapshot: VoiceSnapshot;
  supported: { gemini: boolean; browser: boolean };
  /** Call it directly from the user's tap (the audio context must be created inside the gesture). */
  start(opts?: { engine?: VoiceStartEngine }): Promise<void>;
  stop(): void;
  setMuted(m: boolean): void;
  setPushToTalk(on: boolean): void;
  pttDown(): void;
  pttUp(): void;
  /** Stop Leo speaking now (barge-in from a button). */
  interrupt(): void;
  /** Cheap: meant to be called every animation frame. */
  getLevels(): VoiceLevels;
  listInputs(): Promise<MediaDeviceInfo[]>;
  selectInput(deviceId: string): Promise<void>;
}

/** What `askLeoFromVoice` resolves with (@/components/assistant/leo/store). */
export interface AskLeoVoiceResult {
  /** Leo's final reply (markdown, as shown in the chat). */
  reply: string;
  /** A confirmation card is now waiting in the chat. */
  pendingCard: { summary: string } | null;
  /** A card was executed (or failed) by this request, e.g. after "haan confirm kar do". */
  executed: { ok: boolean; message: string } | null;
}

export type AskLeoFn = (text: string, signal: AbortSignal) => Promise<AskLeoVoiceResult>;

/**
 * Abort reason an engine passes when the voice model drops an ask_leo call that is still running
 * (Gemini's `toolCallCancellation`, often background noise or a "hello?" while a slow report runs) or a
 * newer request supersedes it. The chat answer is NOT stopped: it keeps running in the chat, and a repeat
 * of the same question joins it (askLeoFromVoice) instead of starting again. A different new request
 * stops it, with a clear notice instead of a bare "Stopped.".
 */
export const VOICE_ABORT_DETACH = 'leo_voice_detach';
