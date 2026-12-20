/**
 * Gemini Live engine: the browser talks DIRECTLY to Google's Live WebSocket with a short-lived,
 * single-use ephemeral token minted by our backend (POST /voice/session). The token locks the model,
 * the system instruction, the single `ask_leo` tool, the voice, VAD and transcription, so the browser
 * cannot change them; the first message is still `setup` (minimal under the lock).
 *
 * Audio: mic -> 16 kHz PCM16 (capture worklet) -> `realtimeInput.audio` every 20 ms; Leo's 24 kHz PCM16
 * -> player worklet, flushed instantly on `interrupted`, a local barge-in, a tool-call cancellation
 * and stop. Barge-in itself is the server's (START_OF_ACTIVITY_INTERRUPTS).
 *
 * ask_leo: every `toolCall` goes through `host.askLeo` (= askLeoFromVoice: the same chat, history and
 * confirmation cards as typing). `toolCallCancellation` (and a newer call) only DETACHES the chat answer
 * (VOICE_ABORT_DETACH): a slow report keeps running in the chat instead of ending as "Stopped.", a repeat of
 * the question joins it, a different request stops it (askLeoFromVoice). Card execution is idempotent by
 * action_id and never aborted. Exactly one
 * `toolResponse` per call id; cancelled ids get none; a result that arrives after the socket was
 * replaced is injected into the new connection as context instead.
 *
 * Connection: `sessionResumptionUpdate` handles are kept in memory only; `goAway` and unexpected
 * closes reconnect with a fresh token minted with the latest handle (exponential backoff, waits for
 * `online`, max retries -> `connection_lost`). Quota / provider failures -> `host.fail(fallback)`.
 */
import type { VoiceSession, voiceApi } from './api';
import { VoiceApiError } from './api';
import { AudioGraph, MicError, type AudioGraphDeps } from './audio/audioGraph';
import { bytesToBase64, pcm16Base64ToFloat, rateFromMime } from './audio/pcm';
import { EnergyVad } from './audio/vad';
import { EngineError, gateOpen, sleep, type EngineHost, type VoiceEngine } from './engine';
import { toolErrorFor, toolResultFor } from './leoResult';
import { randomSessionId } from './metrics';
import { acceptsOutput } from './voiceMachine';
import { VOICE_ABORT_DETACH, type VoiceLevels } from './types';

export const ASK_LEO = 'ask_leo';
export const DEFAULT_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
const MAX_BUFFERED_BYTES = 256 * 1024;
/** First turn of a fresh session (app-written, in parentheses): the persona answers with one short greeting. */
export const GREETING =
  '(YogaOS mein voice mode abhi shuru hua. User ko unki bhasha mein ek chhoti si line mein namaste bolo aur poochho ki kya kaam karna hai.)';

export interface GeminiEngineOptions {
  api: Pick<typeof voiceApi, 'session'>;
  ctx: AudioContext | null;
  graphDeps?: AudioGraphDeps;
  WebSocketCtor?: typeof WebSocket;
  deviceId?: string | null;
  /** Send a one-line greeting on a fresh session. */
  greet?: boolean;
  setupTimeoutMs?: number;
  maxReconnects?: number;
  backoffBaseMs?: number;
  /** Silence after the local VAD hears the user stop, before "thinking" falls back to "listening". */
  modelWaitMs?: number;
  isOnline?: () => boolean;
  /** For tests: the window to listen for online / offline on. */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
}

interface CallEntry {
  ctrl: AbortController;
  socketSeq: number;
  startedAt: number;
  request: string;
}

type LiveMessage = {
  setupComplete?: unknown;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; text?: string; thought?: boolean }> };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
    generationComplete?: boolean;
  };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> };
  toolCallCancellation?: { ids?: string[] };
  goAway?: { timeLeft?: string | { seconds?: number | string; nanos?: number } };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  voiceActivity?: { type?: string; voiceActivityType?: string };
  error?: { message?: string; code?: number; status?: string };
};

/** Parse a protobuf Duration ("10s", "1.5s", {seconds, nanos}) to ms. */
export function durationMs(v: unknown): number | null {
  if (typeof v === 'string') {
    const m = /^(\d+(?:\.\d+)?)s$/.exec(v.trim());
    return m ? Math.round(Number(m[1]) * 1000) : null;
  }
  if (v && typeof v === 'object') {
    const d = v as { seconds?: number | string; nanos?: number };
    const s = Number(d.seconds ?? 0);
    const n = Number(d.nanos ?? 0);
    if (Number.isFinite(s)) return Math.round(s * 1000 + (Number.isFinite(n) ? n / 1e6 : 0));
  }
  return null;
}

/** 3.1 flash-live (fallback model) only supports BLOCKING calls: no `scheduling` there. */
export function supportsNonBlocking(model: string): boolean {
  return !/3\.1-flash-live|2\.5-flash|live-preview/i.test(model || '');
}

/**
 * Whether ask_leo results carry `scheduling`. The server decides it when it declares the tool (NON_BLOCKING or
 * not) and returns it as `async_tool`; trust that, and only guess from the model id when it is missing.
 */
export function sessionNonBlocking(session: Pick<VoiceSession, 'model' | 'async_tool'>): boolean {
  return typeof session.async_tool === 'boolean' ? session.async_tool : supportsNonBlocking(session.model);
}

export function liveSocketUrl(session: Pick<VoiceSession, 'ws_url' | 'token'>): string {
  const base = session.ws_url || DEFAULT_WS_BASE;
  if (/[?&]access_token=/.test(base)) return base;
  return `${base}${base.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(session.token)}`;
}

export function setupMessage(session: Pick<VoiceSession, 'setup' | 'model'>): Record<string, unknown> {
  const s = session.setup;
  if (s && typeof s === 'object' && 'setup' in s) return s;
  const model = session.model?.startsWith('models/') ? session.model : `models/${session.model}`;
  if (s && typeof s === 'object' && Object.keys(s).length) return { setup: { model, ...s } };
  return { setup: { model } };
}

/** WebSocket close -> what to do. */
export function classifyClose(code: number, reason: string): { kind: 'quota' | 'invalid' | 'retry'; detail: string } {
  if (code === 1011 || /exhaust|quota|resource|rate.?limit/i.test(reason || '')) return { kind: 'quota', detail: `close_${code}` };
  if (code === 1007 || code === 1008 || code === 1003) return { kind: 'invalid', detail: `close_${code}` };
  return { kind: 'retry', detail: `close_${code}` };
}

function decode(data: unknown): LiveMessage | null {
  try {
    let text: string;
    if (typeof data === 'string') text = data;
    else if (data instanceof ArrayBuffer) text = new TextDecoder().decode(data);
    else if (ArrayBuffer.isView(data)) text = new TextDecoder().decode(data as ArrayBufferView);
    else return null;
    const msg = JSON.parse(text) as unknown;
    return msg && typeof msg === 'object' ? (msg as LiveMessage) : null;
  } catch {
    return null;
  }
}

function apiFailure(err: unknown): EngineError {
  if (err instanceof EngineError) return err;
  if (err instanceof VoiceApiError) {
    switch (err.code) {
      case 'not_configured':
        return new EngineError('not_configured', 'Gemini voice is not configured for this organization.', true);
      case 'rate_limit':
        return new EngineError('rate_limit', 'Too many voice sessions right now. Try again in a minute.', true);
      case 'provider_error':
        return new EngineError('provider_error', 'The voice service is not answering right now.', true);
      case 'disabled':
      case 'forbidden':
        return new EngineError('disabled', err.message || 'The AI assistant is turned off for this organization.', false);
      case 'network':
        return new EngineError('network', 'Network error, could not reach the server.', true);
      default:
        return new EngineError('provider_error', err.message || 'The voice session could not be started.', true);
    }
  }
  return new EngineError('unknown', (err as Error)?.message || 'The voice session could not be started.', true);
}

export class GeminiLiveEngine implements VoiceEngine {
  readonly kind = 'gemini_live' as const;
  private graph: AudioGraph;
  private ws: WebSocket | null = null;
  private pendingWs: WebSocket | null = null;
  private socketSeq = 0;
  private ready = false;
  private stopped = false;
  private reconnecting = false;
  private handle: string | null = null;
  private handleFailures = 0;
  private session: VoiceSession | null = null;
  private nonBlocking = true;
  private readonly calls = new Map<string, CallEntry>();
  private readonly seqOf = new WeakMap<WebSocket, number>();
  private readonly seenCalls = new Set<string>();
  /** Results of calls that finished after their socket was replaced, waiting for a live socket. */
  private orphanTexts: string[] = [];
  private streaming = false;
  private readonly vad = new EnergyVad();
  private heardText = false;
  private turnEndAt: number | null = null;
  private answerSentAt: number | null = null;
  private interruptedAt: number | null = null;
  private readonly flushes = new Map<number, number>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private goAwayTimer: ReturnType<typeof setInterval> | null = null;
  private readonly stopCtrl = new AbortController();
  private readonly onOnline = () => this.onlineWaiters.splice(0).forEach((r) => r());
  private onlineWaiters: Array<() => void> = [];

  constructor(
    private readonly host: EngineHost,
    private readonly opts: GeminiEngineOptions
  ) {
    this.graph = new AudioGraph(opts.ctx, opts.graphDeps);
    const silence = host.status?.vad?.silence_ms;
    if (silence) this.vad.setSilenceMs(Math.max(300, silence));
  }

  private get WS(): typeof WebSocket {
    const C = this.opts.WebSocketCtor ?? (typeof WebSocket !== 'undefined' ? WebSocket : undefined);
    if (!C) throw new EngineError('unsupported', 'WebSocket is not available.', true);
    return C;
  }

  private get win() {
    return this.opts.win !== undefined ? this.opts.win : typeof window !== 'undefined' ? window : null;
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.stopped) fn();
    }, ms);
    this.timers.add(t);
  }

  /* ───────────── lifecycle ───────────── */

  async start(): Promise<void> {
    this.win?.addEventListener('online', this.onOnline);
    let session: VoiceSession;
    try {
      const [s] = await Promise.all([
        this.opts.api.session(null).catch((e: unknown) => {
          throw apiFailure(e);
        }),
        this.graph.openMic(this.opts.deviceId ?? null).catch((e: unknown) => {
          if (e instanceof MicError) throw new EngineError(e.code, e.message, e.code === 'unsupported');
          throw e;
        }),
      ]);
      session = s;
      if (this.stopped) return;
      await this.graph.startPlayer({
        onStarted: () => undefined,
        onDrained: (final) => {
          if (final) this.host.dispatch({ type: 'playback_drained' });
        },
        onFlushed: (id) => this.onFlushed(id),
      });
      await this.graph.startCapture((pcm, level) => this.onChunk(pcm, level));
    } catch (err) {
      if (err instanceof EngineError) throw err;
      throw new EngineError('unsupported', 'Realtime audio is not available in this browser.', true);
    }
    if (this.stopped) return;
    this.host.startMetrics(session.session_id || randomSessionId('gl'));
    this.useSession(session);
    try {
      const ws = await this.openSocket(session, true);
      if (this.stopped) {
        this.closeQuietly(ws);
        return;
      }
      this.ws = ws;
      this.ready = true;
    } catch (err) {
      throw err instanceof EngineError ? err : new EngineError('provider_error', 'The voice service did not accept the session.', true);
    }
    this.host.metrics()?.record('session_start', null, session.model);
    this.host.dispatch({ type: 'connected' });
    if (this.opts.greet !== false) this.sendJson({ realtimeInput: { text: GREETING } });
  }

  private useSession(session: VoiceSession): void {
    this.session = session;
    this.nonBlocking = sessionNonBlocking(session);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.ready = false;
    this.stopCtrl.abort();
    this.onlineWaiters.splice(0).forEach((r) => r());
    this.win?.removeEventListener('online', this.onOnline);
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    if (this.waitTimer) clearTimeout(this.waitTimer);
    this.clearGoAway();
    // in-flight ask_leo requests are NOT aborted: the chat keeps the answer for the user
    this.calls.clear();
    try {
      this.graph.flush();
    } catch {
      /* ignore */
    }
    this.graph.dispose();
    for (const ws of [this.ws, this.pendingWs]) if (ws) this.closeQuietly(ws);
    this.ws = null;
    this.pendingWs = null;
  }

  private closeQuietly(ws: WebSocket): void {
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'client done');
    } catch {
      /* ignore */
    }
  }

  /** Open a socket for `session`; resolves on `setupComplete`. */
  private openSocket(session: VoiceSession, first: boolean): Promise<WebSocket> {
    return new Promise<WebSocket>((resolve, reject) => {
      const seq = ++this.socketSeq;
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new this.WS(liveSocketUrl(session));
      } catch {
        reject(new EngineError('provider_error', 'Could not open the voice connection.', true));
        return;
      }
      ws.binaryType = 'arraybuffer';
      this.pendingWs = ws;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.stopCtrl.signal.removeEventListener('abort', onStop);
        if (this.pendingWs === ws) this.pendingWs = null;
        this.closeQuietly(ws);
        reject(new EngineError('setup_timeout', 'The voice service did not answer in time.', true));
      }, this.opts.setupTimeoutMs ?? 10000);
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.stopCtrl.signal.removeEventListener('abort', onStop);
        if (this.pendingWs === ws) this.pendingWs = null;
        fn();
      };
      // stop() detaches the socket's handlers: settle now instead of waiting for the setup timeout
      const onStop = () =>
        done(() => {
          this.closeQuietly(ws);
          reject(new EngineError('unknown', 'The voice session was stopped.', false));
        });
      if (this.stopCtrl.signal.aborted) {
        onStop();
        return;
      }
      this.stopCtrl.signal.addEventListener('abort', onStop, { once: true });
      this.seqOf.set(ws, seq);
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify(setupMessage(session)));
        } catch {
          /* close follows */
        }
      };
      ws.onerror = () => undefined; // the close event carries the details
      ws.onmessage = (ev: MessageEvent) => {
        const msg = decode(ev.data);
        if (!msg) return;
        if (!settled) {
          if (msg.setupComplete !== undefined) done(() => resolve(ws));
          if (msg.sessionResumptionUpdate) this.onResumption(msg.sessionResumptionUpdate);
          return;
        }
        if (ws === this.ws) this.onMessage(msg);
      };
      ws.onclose = (ev: CloseEvent) => {
        if (!settled) {
          const c = classifyClose(ev.code, ev.reason);
          done(() =>
            reject(
              c.kind === 'quota'
                ? new EngineError('quota', 'The free voice quota is used up for now.', true)
                : first || c.kind === 'invalid'
                  ? new EngineError('provider_error', 'The voice service closed the connection.', true)
                  : new EngineError('network', 'The voice connection dropped.', true)
            )
          );
          return;
        }
        if (ws === this.ws) this.onUnexpectedClose(ev);
      };
    });
  }

  /* ───────────── reconnect ───────────── */

  private onUnexpectedClose(ev: CloseEvent): void {
    if (this.stopped) return;
    this.ready = false;
    this.streaming = false;
    this.clearGoAway(); // the close-triggered reconnect replaces the socket the goAway was about
    const c = classifyClose(ev.code, ev.reason);
    this.host.metrics()?.record('error', null, c.detail);
    if (c.kind === 'quota') {
      this.host.fail({ code: 'quota', message: 'The free voice quota is used up for now.', fallback: true });
      return;
    }
    this.host.dispatch({ type: 'reconnecting' });
    void this.reconnect('close');
  }

  private backoff(attempt: number): number {
    const base = this.opts.backoffBaseMs ?? 500;
    const ms = Math.min(8000, base * Math.pow(2, attempt));
    return ms * (0.85 + Math.random() * 0.3);
  }

  private async waitOnline(): Promise<void> {
    const online = this.opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    if (online() || this.stopped) return;
    await new Promise<void>((r) => this.onlineWaiters.push(r));
  }

  private async reconnect(reason: 'close' | 'goaway'): Promise<void> {
    if (this.reconnecting || this.stopped) return;
    this.reconnecting = true;
    this.clearGoAway();
    const max = this.opts.maxReconnects ?? 5;
    /** Extra wait asked for by the backend (Retry-After of a 429 on the mint). */
    let minWaitMs = 0;
    try {
      for (let attempt = 0; !this.stopped; attempt++) {
        if (attempt >= max) {
          this.host.fail({ code: 'connection_lost', message: 'The voice connection was lost. Tap to try again or use basic voice.', fallback: false });
          return;
        }
        const wait = Math.max(attempt === 0 ? (reason === 'close' ? 150 : 0) : this.backoff(attempt), minWaitMs);
        minWaitMs = 0;
        if (wait > 0) await sleep(wait, this.stopCtrl.signal);
        await this.waitOnline();
        if (this.stopped) return;
        // a handle that keeps failing (expired, > 2 h) is dropped: a fresh session is better than none
        const handle = this.handleFailures >= 2 ? null : this.handle;
        let minted = false;
        let retryAfter: number | null = null;
        try {
          const session = await this.opts.api.session(handle).catch((e: unknown) => {
            if (e instanceof VoiceApiError) retryAfter = e.retryAfter;
            throw apiFailure(e);
          });
          minted = true;
          if (this.stopped) return;
          const ws = await this.openSocket(session, false);
          if (this.stopped) {
            this.closeQuietly(ws);
            return;
          }
          const old = this.ws;
          this.ws = ws;
          this.ready = true;
          this.handleFailures = 0;
          this.useSession(session);
          if (old && old !== ws) this.closeQuietly(old);
          this.host.metrics()?.record('reconnect', null, `${reason}_${attempt + 1}`);
          this.host.dispatch({ type: 'connected' });
          this.flushOrphans();
          return;
        } catch (err) {
          if (this.stopped) return;
          const e = apiFailure(err);
          if (e.code === 'disabled' || e.code === 'not_configured' || e.code === 'quota') {
            this.host.fail({ code: e.code, message: e.message, fallback: e.code !== 'disabled' });
            return;
          }
          // only a socket refused / closed before setupComplete on a freshly minted resume token says
          // anything about the handle; a failed mint (rate limit, provider down, network) does not
          if (minted && handle) this.handleFailures++;
          if (e.code === 'rate_limit' && retryAfter) minWaitMs = Math.min(30000, retryAfter * 1000);
          this.host.metrics()?.record('error', null, `reconnect_${e.code}`);
        }
      }
    } finally {
      this.reconnecting = false;
    }
  }

  private onResumption(u: NonNullable<LiveMessage['sessionResumptionUpdate']>): void {
    if (u.resumable && typeof u.newHandle === 'string' && u.newHandle) this.handle = u.newHandle;
  }

  private onGoAway(g: NonNullable<LiveMessage['goAway']>): void {
    if (this.goAwayTimer || this.reconnecting) return;
    const left = durationMs(g.timeLeft) ?? 30000;
    const deadline = this.host.now() + Math.max(0, left - 4000);
    const doomed = this.ws; // the goAway is about this socket only
    // reconnect when Leo is quiet (or close to the deadline): resumption keeps the conversation
    this.goAwayTimer = setInterval(() => {
      if (this.stopped || this.ws !== doomed) {
        this.clearGoAway(); // already replaced (it closed first and the close path reconnected)
        return;
      }
      const m = this.host.machine();
      const quiet = !m.playing && !m.modelSpeaking && !m.userSpeaking && this.calls.size === 0;
      if (quiet || this.host.now() >= deadline) {
        this.clearGoAway();
        void this.reconnect('goaway');
      }
    }, 250);
  }

  private clearGoAway(): void {
    if (this.goAwayTimer) clearInterval(this.goAwayTimer);
    this.goAwayTimer = null;
  }

  /* ───────────── audio in ───────────── */

  private sendJson(obj: unknown): boolean {
    const ws = this.ws;
    if (!ws || !this.ready || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  private onChunk(pcm: ArrayBuffer, level: number): void {
    if (this.stopped) return;
    const m = this.host.machine();
    const now = this.host.now();
    const open = gateOpen(m);
    if (open) this.trackSpeech(level, now, m.playing);
    if (!open || !this.ready || !this.ws) {
      if (this.streaming && !open) this.onGateChange();
      return;
    }
    if (this.ws.bufferedAmount > MAX_BUFFERED_BYTES) return; // backpressure: drop, never queue seconds of audio
    if (this.sendJson({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: bytesToBase64(pcm) } } })) {
      this.streaming = true;
    }
  }

  /** Local VAD: speech-start / end-of-turn timing and the user_speaking / thinking hints. */
  private trackSpeech(level: number, now: number, outputActive: boolean): void {
    const ev = this.vad.update(level, now, outputActive);
    const m = this.host.machine();
    if (ev === 'start') {
      this.heardText = false;
      if (this.waitTimer) clearTimeout(this.waitTimer);
      // Gemini's server VAD decides barge-in; locally only show that the user is talking
      if (!m.playing && !m.modelSpeaking) this.host.dispatch({ type: 'user_speech_start' });
    } else if (ev === 'end') {
      const start = this.vad.speechStartedAt;
      const end = this.vad.lastSpeechEndAt ?? now;
      if (start !== null) this.host.metrics()?.record('speech_start_to_end', end - start, null);
      if (m.userSpeaking) {
        this.turnEndAt = end;
        this.host.dispatch({ type: 'user_speech_end' });
        if (this.waitTimer) clearTimeout(this.waitTimer);
        const wait = this.heardText ? (this.opts.modelWaitMs ?? 4000) : 1500;
        this.waitTimer = setTimeout(() => {
          this.waitTimer = null;
          if (!this.stopped) this.host.dispatch({ type: 'model_wait_timeout' });
        }, wait);
      }
    }
  }

  /** Mute / push-to-talk changed: when the mic closes, tell the server to flush cached audio. */
  onGateChange(): void {
    const m = this.host.machine();
    if (!gateOpen(m) && this.streaming) {
      this.streaming = false;
      this.vad.reset();
      this.sendJson({ realtimeInput: { audioStreamEnd: true } });
    }
  }

  /* ───────────── server messages ───────────── */

  private onMessage(msg: LiveMessage): void {
    if (this.stopped) return;
    if (msg.sessionResumptionUpdate) this.onResumption(msg.sessionResumptionUpdate);
    const va = msg.voiceActivity?.type ?? msg.voiceActivity?.voiceActivityType;
    if (va === 'ACTIVITY_START') {
      const m = this.host.machine();
      if (!m.playing) this.host.dispatch({ type: 'user_speech_start' });
    }
    if (msg.serverContent) this.onServerContent(msg.serverContent);
    if (msg.toolCall) this.onToolCall(msg.toolCall);
    if (msg.toolCallCancellation) this.onToolCancel(msg.toolCallCancellation.ids ?? []);
    if (msg.goAway) this.onGoAway(msg.goAway);
  }

  private onServerContent(sc: NonNullable<LiveMessage['serverContent']>): void {
    if (sc.interrupted) this.onServerInterrupted();

    const heard = sc.inputTranscription?.text;
    if (heard) {
      this.heardText = true;
      const m = this.host.machine();
      if (!m.playing && !m.modelSpeaking && !m.userSpeaking && m.calls.length === 0) this.host.dispatch({ type: 'user_speech_start' });
      this.host.dispatch({ type: 'user_text', text: heard });
    }

    const parts = sc.modelTurn?.parts ?? [];
    for (const p of parts) {
      const d = p.inlineData;
      if (!d?.data || !/^audio\//i.test(d.mimeType || 'audio/pcm')) continue;
      if (!acceptsOutput(this.host.machine())) continue; // stale audio of an interrupted answer
      const samples = pcm16Base64ToFloat(d.data);
      if (!samples.length) continue;
      this.noteFirstAudio();
      const rate = rateFromMime(d.mimeType);
      this.host.dispatch({ type: 'model_audio' });
      this.graph.play(rate === 24000 ? samples : resampleLinear(samples, rate, 24000));
    }

    const said = sc.outputTranscription?.text;
    if (said && acceptsOutput(this.host.machine())) this.host.dispatch({ type: 'model_text', text: said });

    if (sc.turnComplete) this.host.dispatch({ type: 'turn_complete' });
  }

  private noteFirstAudio(): void {
    const now = this.host.now();
    if (this.turnEndAt !== null) {
      const ms = now - this.turnEndAt;
      this.turnEndAt = null;
      this.host.metrics()?.record('end_of_turn_to_first_audio', ms, null);
      this.host.dispatch({ type: 'latency', ms });
    }
    if (this.answerSentAt !== null) {
      this.host.metrics()?.record('answer_to_first_audio', now - this.answerSentAt, null);
      this.answerSentAt = null;
    }
  }

  private onServerInterrupted(): void {
    this.interruptedAt = this.host.now();
    this.flushes.set(this.graph.flush(), this.interruptedAt);
    this.host.dispatch({ type: 'interrupted' });
    this.later(450, () => this.host.dispatch({ type: 'settle' }));
  }

  private onFlushed(id: number): void {
    const at = this.flushes.get(id);
    if (at === undefined) return;
    this.flushes.delete(id);
    this.host.metrics()?.record('interruption_to_silence_ms', this.host.now() - at, null);
  }

  interrupt(): void {
    if (this.stopped) return;
    const m = this.host.machine();
    if (!m.playing && !m.modelSpeaking) return;
    this.flushes.set(this.graph.flush(), this.host.now());
    this.host.dispatch({ type: 'local_barge_in' });
    this.later(450, () => this.host.dispatch({ type: 'settle' }));
  }

  /* ───────────── ask_leo ───────────── */

  private onToolCall(tc: NonNullable<LiveMessage['toolCall']>): void {
    const fresh = (tc.functionCalls ?? []).filter((fc) => fc.id && !this.seenCalls.has(fc.id));
    if (!fresh.length) return;
    // a new request supersedes the ones still running. The chat answer is only detached: a re-worded repeat
    // of the same question joins it, a different request stops it (askLeoFromVoice)
    for (const [id, entry] of this.calls) {
      entry.ctrl.abort(VOICE_ABORT_DETACH);
      this.calls.delete(id);
      this.host.dispatch({ type: 'tool_cancel', ids: [id] });
      this.sendToolResponse(id, { result: { status: 'answered', reply: 'Superseded by the newer request.', pending_card_summary: null, executed: null } }, 'SILENT', entry.socketSeq);
    }
    for (const fc of fresh) {
      const id = fc.id as string;
      this.seenCalls.add(id);
      if (this.seenCalls.size > 200) this.seenCalls.delete(this.seenCalls.values().next().value as string);
      if (fc.name !== ASK_LEO) {
        this.sendToolResponse(id, { error: `Unknown function ${String(fc.name)}. Only ask_leo exists.` }, null, this.socketSeqOfCurrent());
        continue;
      }
      const request = String(fc.args?.request ?? '').trim();
      if (!request) {
        this.sendToolResponse(id, { error: 'Empty request. Ask the user what they need.' }, null, this.socketSeqOfCurrent());
        continue;
      }
      this.runCall(id, request);
    }
  }

  private socketSeqOfCurrent(): number {
    return this.ws ? (this.seqOf.get(this.ws) ?? 0) : 0;
  }

  private runCall(id: string, request: string): void {
    const ctrl = new AbortController();
    const entry: CallEntry = { ctrl, socketSeq: this.socketSeqOfCurrent(), startedAt: this.host.now(), request };
    this.calls.set(id, entry);
    this.host.dispatch({ type: 'tool_call', id });
    this.host
      .askLeo(request, ctrl.signal)
      .then((result) => {
        if (ctrl.signal.aborted || this.stopped || this.calls.get(id) !== entry) return;
        this.calls.delete(id);
        this.host.metrics()?.record('ask_leo_ms', this.host.now() - entry.startedAt, null);
        this.host.dispatch({ type: 'tool_done', id });
        this.sendToolResponse(id, { result: toolResultFor(result) }, 'WHEN_IDLE', entry.socketSeq);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted || this.stopped || this.calls.get(id) !== entry) return;
        this.calls.delete(id);
        const code = (err as { code?: string })?.code || 'failed';
        this.host.metrics()?.record('error', this.host.now() - entry.startedAt, `ask_leo_${code}`);
        this.host.dispatch({ type: 'tool_done', id });
        this.sendToolResponse(id, toolErrorFor(code), null, entry.socketSeq);
      });
  }

  private onToolCancel(ids: string[]): void {
    const cancelled: string[] = [];
    for (const id of ids) {
      const entry = this.calls.get(id);
      if (!entry) continue;
      // Gemini dropped the call (often noise or a "hello?" while a slow report runs): the chat answer goes on
      // and shows in the chat; asking again joins it instead of "Stopped." and a second model run
      entry.ctrl.abort(VOICE_ABORT_DETACH);
      this.calls.delete(id);
      cancelled.push(id);
    }
    if (!cancelled.length) return;
    this.host.dispatch({ type: 'tool_cancel', ids: cancelled });
    const m = this.host.machine();
    if (m.playing) {
      this.flushes.set(this.graph.flush(), this.host.now());
      this.host.dispatch({ type: 'local_barge_in' });
    }
  }

  private sendToolResponse(
    id: string,
    response: Record<string, unknown>,
    scheduling: 'WHEN_IDLE' | 'SILENT' | 'INTERRUPT' | null,
    socketSeq: number
  ): void {
    if (socketSeq !== this.socketSeqOfCurrent() || !this.ready) {
      // the call belongs to a replaced connection: give the model the answer as context instead
      const r = response.result as { reply?: string; pending_card_summary?: string | null; executed?: { ok: boolean; message: string } | null } | undefined;
      if (r && scheduling !== 'SILENT') {
        const parts = [r.reply, r.pending_card_summary ? `Pending confirmation: ${r.pending_card_summary}` : '', r.executed ? `Executed: ${r.executed.ok ? 'ok' : 'failed'} ${r.executed.message}` : '']
          .filter(Boolean)
          .join(' ');
        this.orphanTexts.push(`(ask_leo result for "${id}": ${parts})`);
        this.flushOrphans();
      }
      return;
    }
    const body = { ...response, ...(scheduling && this.nonBlocking ? { scheduling } : {}) };
    if (this.sendJson({ toolResponse: { functionResponses: [{ id, name: ASK_LEO, response: body }] } })) {
      if (response.result) this.answerSentAt = this.host.now();
    }
  }

  private flushOrphans(): void {
    if (!this.ready || !this.orphanTexts.length) return;
    const texts = this.orphanTexts.splice(0);
    this.sendJson({ clientContent: { turns: [{ role: 'user', parts: [{ text: texts.join('\n') }] }], turnComplete: true } });
  }

  /* ───────────── misc ───────────── */

  levels(): VoiceLevels {
    return this.graph.levels();
  }

  async switchInput(deviceId: string | null): Promise<void> {
    await this.graph.switchMic(deviceId);
  }

  /** Test / debug hook. */
  get resumeHandle(): string | null {
    return this.handle;
  }

  /** Test / debug hook. */
  get model(): string | null {
    return this.session?.model ?? null;
  }
}

/** Plain linear resampling of a whole block (output of a non-24 kHz mime type, rare). */
export function resampleLinear(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to || !input.length) return input;
  const n = Math.max(1, Math.floor((input.length * to) / from));
  const out = new Float32Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const i0 = Math.floor(x);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const f = x - i0;
    out[i] = input[i0] * (1 - f) + input[i1] * f;
  }
  return out;
}
