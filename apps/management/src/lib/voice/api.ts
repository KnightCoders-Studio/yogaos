/**
 * Realtime voice layer of Assistant Leo: fetch client for /assistant/status and /assistant/voice/session (YogaOS API).
 *
 * The voice layer only listens, speaks and detects turns; every business question or action goes
 * through the text agent (/api/ai/chat) via `askLeoFromVoice`. These endpoints only report whether voice
 * is available, mint the short-lived single-use Gemini Live token, manage the organization's voice
 * settings and take latency metrics. The organization's Gemini key never reaches the browser.
 *
 * Same-origin requests with the session cookie. Non-GET requests always carry a JSON body (the `route()`
 * CSRF rule). Errors come back as `{error, code, reason?}` (a `Retry-After` header on 429); the generic
 * `apiFetch` drops `code`, `reason` and `Retry-After`, and the voice engine branches on them, so this
 * client reads them itself. Nothing is retried automatically: every token mint counts against the rate limit.
 */

import type { LeoStatus } from '@yogaos/contracts';
import { API_BASE, leoFetch } from '@/lib/leo/client';

const ASSISTANT = '/assistant';

export type VoiceEngineKind = 'gemini_live' | 'browser';
export type VadSensitivity = 'low' | 'high';
export type VoiceLanguage = 'hi-IN' | 'en-IN';

export interface VoiceVadSettings {
  start_sensitivity: VadSensitivity;
  end_sensitivity: VadSensitivity;
  silence_ms: number;
  prefix_padding_ms: number;
}

export interface VoiceStatus {
  enabled: boolean;
  configured: boolean;
  /** "browser" when voice is enabled but no Gemini voice key is configured. */
  engine: VoiceEngineKind;
  can_manage: boolean;
  model: string | null;
  voice: string | null;
  /** The language Leo prefers when the user's language is unclear. */
  language?: VoiceLanguage | string;
  push_to_talk_default: boolean;
  vad: VoiceVadSettings;
}

export interface VoiceSession {
  engine: 'gemini_live';
  /** Ephemeral token name (`auth_tokens/...`): single use, expires fast. Never logged. */
  token: string;
  expires_at: string;
  /** The socket must be opened before this instant. */
  new_session_expires_at: string;
  model: string;
  voice?: string;
  /** Live WebSocket endpoint (BidiGenerateContentConstrained). The token is appended as `access_token` when absent. */
  ws_url: string;
  /** The first message to send on the socket (`{setup: ...}` or the bare setup object). May be minimal under a locked token. */
  setup: Record<string, unknown> | null;
  session_id: string;
  /** The server declared ask_leo as NON_BLOCKING for this model (tool responses carry `scheduling`). */
  async_tool?: boolean;
  resumed?: boolean;
}

export interface VoiceSettings {
  enabled: boolean;
  has_key: boolean;
  key_hint: string | null;
  model: string;
  voice: string;
  language: string;
  push_to_talk_default: boolean;
  vad: VoiceVadSettings;
  store_transcripts: boolean;
  /** Where the active key comes from: the organization's own saved key, its Gemini AI provider, the server env, or none. */
  key_source?: 'org' | 'provider' | 'env' | null;
  /** Allowed voice names and languages, and the server defaults (additive fields). */
  voices?: string[];
  languages?: string[];
  model_default?: string;
  voice_default?: string;
  model_is_default?: boolean;
  voice_is_default?: boolean;
  encryption_available?: boolean;
}

export type VoiceSettingsPatch = Partial<
  Omit<
    VoiceSettings,
    | 'has_key'
    | 'key_hint'
    | 'vad'
    | 'key_source'
    | 'voices'
    | 'languages'
    | 'model_default'
    | 'voice_default'
    | 'model_is_default'
    | 'voice_is_default'
    | 'encryption_available'
    | 'model'
    | 'voice'
  >
> & {
  /** null or "" clears the override (follow the server default again). */
  model?: string | null;
  voice?: string | null;
  vad?: Partial<VoiceVadSettings>;
  /** Set or replace the voice key (stored encrypted server-side). */
  api_key?: string;
  /** Remove the stored voice key. */
  clear_key?: boolean;
};

export interface VoiceTestResult {
  ok: boolean;
  latency_ms: number;
  error: string | null;
  model?: string | null;
  reason?: string;
}

export type VoiceMetricType =
  | 'speech_start_to_end'
  | 'end_of_turn_to_first_audio'
  | 'answer_to_first_audio'
  | 'ask_leo_ms'
  | 'interruption_to_silence_ms'
  | 'reconnect'
  | 'fallback'
  | 'error'
  | 'session_start'
  | 'session_end';

export interface VoiceMetricEvent {
  type: VoiceMetricType | string;
  /** ms since the voice session started (client clock). */
  at_ms: number;
  value_ms: number | null;
  /** A short code (never transcript text). */
  detail: string | null;
}

export interface VoiceMetricsBatch {
  session_id: string;
  engine: VoiceEngineKind | string;
  events: VoiceMetricEvent[];
}

/** Error codes the voice endpoints answer with (plus `network` / `unknown` added client-side). */
export type VoiceApiErrorCode =
  | 'disabled'
  | 'not_configured'
  | 'rate_limit'
  | 'provider_error'
  | 'forbidden'
  | 'auth'
  | 'bad_request'
  | 'too_large'
  | 'network'
  | 'unknown'
  | (string & {});

export class VoiceApiError extends Error {
  readonly status: number;
  readonly code: VoiceApiErrorCode;
  readonly retryAfter: number | null;
  /** Upstream reason for provider errors (auth | quota | not_found | bad_config | upstream | timeout | network). */
  readonly reason: string | null;
  constructor(message: string, status: number, code: VoiceApiErrorCode, retryAfter: number | null = null, reason: string | null = null) {
    super(message);
    this.name = 'VoiceApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.reason = reason;
  }
}

const CODE_BY_STATUS: Record<number, VoiceApiErrorCode> = {
  400: 'bad_request',
  401: 'auth',
  403: 'forbidden',
  409: 'not_configured',
  413: 'too_large',
  422: 'bad_request',
  429: 'rate_limit',
  502: 'provider_error',
};

/** Read `{error, code, reason}` (also the older `{detail, code}` shape) from a non-2xx answer. */
export function voiceErrorFrom(status: number, data: unknown, headers?: Record<string, unknown>): VoiceApiError {
  let message = `Voice request failed (${status})`;
  let code: VoiceApiErrorCode = CODE_BY_STATUS[status] ?? (status >= 500 ? 'provider_error' : 'unknown');
  let reason: string | null = null;
  if (data && typeof data === 'object') {
    const d = data as { error?: unknown; detail?: unknown; code?: unknown; reason?: unknown };
    if (typeof d.error === 'string' && d.error) message = d.error;
    else if (typeof d.detail === 'string' && d.detail) message = d.detail;
    else if (d.detail && typeof d.detail === 'object' && !Array.isArray(d.detail)) {
      const inner = d.detail as { message?: unknown; code?: unknown };
      if (typeof inner.message === 'string' && inner.message) message = inner.message;
      if (typeof inner.code === 'string' && inner.code) code = inner.code;
    }
    if (typeof d.code === 'string' && d.code) code = d.code;
    if (typeof d.reason === 'string' && d.reason) reason = d.reason;
  }
  const ra = Number(headers?.['retry-after']);
  return new VoiceApiError(message, status, code, Number.isFinite(ra) && ra > 0 ? ra : null, reason);
}

type CallInit = { method?: string; body?: unknown; timeoutMs?: number };

/** Injectable for tests. */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Calls the YogaOS API with the staff token and unwraps `{success, data}`. */
async function call<T>(path: string, init: CallInit = {}, fetchImpl?: FetchLike): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15000);
  let res: Response;
  try {
    const req: RequestInit = {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
    };
    res = fetchImpl ? await fetchImpl(`${API_BASE}${path}`, req) : await leoFetch(path, req);
  } catch {
    throw new VoiceApiError('Network error, could not reach the server.', 0, 'network');
  } finally {
    clearTimeout(t);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (res.ok) return ((data as { data?: T })?.data ?? data) as T;
  const err = (data as { error?: { message?: string; details?: unknown } })?.error;
  throw voiceErrorFrom(res.status, { error: err?.message, reason: typeof err?.details === 'string' ? err.details : undefined }, { 'retry-after': res.headers.get('retry-after') });
}

const DEFAULT_VAD: VoiceVadSettings = { start_sensitivity: 'low', end_sensitivity: 'low', silence_ms: 600, prefix_padding_ms: 200 };

export function createVoiceApi(fetchImpl?: FetchLike) {
  return {
    /** Mapped from GET /assistant/status (voice settings live in API server env). */
    status: async (): Promise<VoiceStatus> => {
      const s = await call<LeoStatus>(`${ASSISTANT}/status`, {}, fetchImpl);
      return {
        enabled: s.voice.available,
        configured: s.voice.available,
        engine: s.voice.engine,
        can_manage: false,
        model: null,
        voice: null,
        push_to_talk_default: false,
        vad: DEFAULT_VAD,
      };
    },

    session: (resumeHandle?: string | null): Promise<VoiceSession> =>
      call<VoiceSession>(`${ASSISTANT}/voice/session`, { body: { resume_handle: resumeHandle ?? null }, timeoutMs: 15000 }, fetchImpl),

    /** Voice latency metrics are not collected in YogaOS. */
    metrics: async (_batch: VoiceMetricsBatch): Promise<void> => undefined,
  };
}

export type VoiceApi = ReturnType<typeof createVoiceApi>;

export const voiceApi: VoiceApi = createVoiceApi();
