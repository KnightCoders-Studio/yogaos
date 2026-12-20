'use client';
/**
 * Leo voice controller: one instance per signed-in user per tab (see `getVoiceController`).
 *
 * It owns the state machine, the snapshot the UI renders, the AudioContext (created synchronously
 * inside the user's tap) and the current engine, and it picks the engine:
 *   auto        -> Gemini Live when /api/voice/status says gemini_live and the browser can do it,
 *                  else the browser engine; a Gemini failure with a fallback-able reason (quota, rate
 *                  limit, provider error, not configured, setup timeout) switches to the browser
 *                  engine with error code `fallback:<reason>` (informational, the session goes on).
 *   gemini_live -> Gemini only (no fallback).
 *   browser     -> Web Speech only.
 */
import { voiceApi as defaultVoiceApi, VoiceApiError, type VoiceStatus } from './api';
import { askLeoFromVoice } from '@/components/assistant/leo/store';
import { BrowserSpeechEngine, speechRecognitionCtor, type BrowserEngineOptions } from './browserSpeechEngine';
import { EngineError, type EngineEvent, type EngineFailure, type EngineHost, type VoiceEngine } from './engine';
import { GeminiLiveEngine, type GeminiEngineOptions } from './geminiLiveEngine';
import { MetricsBatcher } from './metrics';
import { initialMachine, sameSnapshot, toSnapshot, voiceReducer, type MachineEvent, type MachineState } from './voiceMachine';
import type { AskLeoVoiceResult, VoiceEngineKind, VoiceLevels, VoiceSnapshot, VoiceStartEngine } from './types';

export interface ControllerDeps {
  api: Pick<typeof defaultVoiceApi, 'status' | 'session' | 'metrics'>;
  askLeo: (userId: string, text: string, signal: AbortSignal) => Promise<AskLeoVoiceResult>;
  createAudioContext: () => AudioContext | null;
  now: () => number;
  supported: () => { gemini: boolean; browser: boolean };
  gemini?: Partial<GeminiEngineOptions>;
  browser?: Partial<BrowserEngineOptions>;
  /** Tab lifecycle (visibility / pagehide); null in tests. */
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> | null;
  /** Hidden this long: stop sending audio. */
  hiddenMuteMs?: number;
  /** Hidden this long: stop the session. */
  hiddenStopMs?: number;
}

type AudioContextCtor = new (opts?: AudioContextOptions) => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext || w.webkitAudioContext || null;
}

export function detectSupport(): { gemini: boolean; browser: boolean } {
  if (typeof window === 'undefined') return { gemini: false, browser: false };
  const secure = window.isSecureContext !== false;
  const gum = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const gemini =
    secure && gum && typeof WebSocket !== 'undefined' && typeof AudioWorkletNode !== 'undefined' && !!audioContextCtor();
  const browser = !!speechRecognitionCtor() && typeof window.speechSynthesis !== 'undefined';
  return { gemini, browser };
}

function defaultDeps(): ControllerDeps {
  return {
    api: defaultVoiceApi,
    askLeo: askLeoFromVoice,
    createAudioContext: () => {
      const C = audioContextCtor();
      if (!C) return null;
      try {
        return new C({ latencyHint: 'interactive' });
      } catch {
        return null;
      }
    },
    now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    supported: detectSupport,
    doc: typeof document !== 'undefined' ? document : null,
  };
}

const FALLBACK_REASON: Record<string, string> = {
  quota: 'quota',
  rate_limit: 'rate_limit',
  provider_error: 'provider_error',
  not_configured: 'not_configured',
  network: 'network',
  unsupported: 'unsupported',
  setup_timeout: 'setup_timeout',
};

const FALLBACK_MESSAGE = 'Gemini voice is not available right now, so Leo is using basic browser voice.';

export class VoiceController {
  private m: MachineState = initialMachine();
  private snap: VoiceSnapshot = toSnapshot(this.m);
  private readonly listeners = new Set<() => void>();
  private engine: VoiceEngine | null = null;
  private engineEpoch = -1;
  private ctx: AudioContext | null = null;
  private metricsBatcher: MetricsBatcher | null = null;
  private status: VoiceStatus | null = null;
  private mode: VoiceStartEngine = 'auto';
  private userSetPtt = false;
  private refs = 0;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;
  private hiddenTimers: Array<ReturnType<typeof setTimeout>> = [];
  private autoMuted = false;
  private lifecycleBound = false;
  private disposed = false;
  readonly deps: ControllerDeps;

  constructor(
    readonly userId: string,
    deps: Partial<ControllerDeps> = {}
  ) {
    this.deps = { ...defaultDeps(), ...deps };
  }

  /* ───────────── store ───────────── */

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = (): VoiceSnapshot => this.snap;

  get machine(): MachineState {
    return this.m;
  }

  get supported(): { gemini: boolean; browser: boolean } {
    return this.deps.supported();
  }

  dispatch(e: MachineEvent): void {
    const next = voiceReducer(this.m, e);
    if (next === this.m) return;
    this.m = next;
    const snap = toSnapshot(next);
    if (!sameSnapshot(snap, this.snap)) {
      this.snap = snap;
      this.listeners.forEach((l) => l());
    }
  }

  /* ───────────── engines ───────────── */

  private makeHost(epoch: number): EngineHost {
    return {
      userId: this.userId,
      dispatch: (e: EngineEvent) => this.dispatch({ ...(e as MachineEvent), epoch }),
      machine: () => this.m,
      // a detached engine (stopped / replaced) can never post into the chat
      askLeo: (text, signal) =>
        epoch === this.m.epoch && epoch === this.engineEpoch && !this.disposed
          ? this.deps.askLeo(this.userId, text, signal)
          : Promise.reject(Object.assign(new Error('The voice session has ended.'), { code: 'stale_session' })),
      startMetrics: (sessionId: string) => {
        if (epoch !== this.m.epoch) return;
        this.metricsBatcher?.close();
        this.metricsBatcher = new MetricsBatcher(
          (b) => this.deps.api.metrics(b),
          sessionId,
          this.m.engine ?? 'unknown',
          this.deps.now
        );
      },
      metrics: () => (epoch === this.m.epoch ? this.metricsBatcher : null),
      fail: (f) => this.onEngineFailure(epoch, f),
      status: this.status,
      now: this.deps.now,
    };
  }

  /**
   * Start one engine. Resolves 'ok' when it listens, or 'stale' when the session was stopped or
   * replaced meanwhile (a failure of a stale start is swallowed: the caller must not act on it, the
   * live session belongs to someone else now). Rejects only with a failure of the CURRENT session.
   */
  private async runEngine(kind: VoiceEngineKind): Promise<'ok' | 'stale'> {
    // never leave an engine running behind the one that replaces it
    if (this.engine) this.stopEngine();
    this.dispatch({ type: 'connecting', engine: kind });
    const epoch = this.m.epoch;
    const host = this.makeHost(epoch);
    const deviceId = this.m.deviceId;
    const engine: VoiceEngine =
      kind === 'gemini_live'
        ? new GeminiLiveEngine(host, { api: this.deps.api, ctx: this.ctx, deviceId, ...this.deps.gemini })
        : new BrowserSpeechEngine(host, { ctx: this.ctx, deviceId, ...this.deps.browser });
    this.engine = engine;
    this.engineEpoch = epoch;
    try {
      await engine.start();
    } catch (err) {
      engine.stop();
      if (this.engine === engine) {
        this.engine = null;
        this.engineEpoch = -1;
      }
      if (this.disposed || this.m.epoch !== epoch) return 'stale';
      throw err;
    }
    if (this.disposed || this.m.epoch !== epoch) {
      // stopped or replaced while starting
      engine.stop();
      if (this.engine === engine) {
        this.engine = null;
        this.engineEpoch = -1;
      }
      return 'stale';
    }
    return 'ok';
  }

  private stopEngine(): void {
    const e = this.engine;
    this.engine = null;
    this.engineEpoch = -1;
    e?.stop();
  }

  private fatal(code: string, message: string): void {
    this.stopEngine();
    this.metricsBatcher?.record('error', null, code);
    this.dispatch({ type: 'error', error: { code, message }, fatal: true });
    this.metricsBatcher?.close();
    this.metricsBatcher = null;
    this.closeContext();
  }

  private canFallBack(kind: VoiceEngineKind | null, f: EngineFailure): boolean {
    return this.mode === 'auto' && kind === 'gemini_live' && f.fallback && this.deps.supported().browser;
  }

  private onEngineFailure(epoch: number, f: EngineFailure): void {
    if (epoch !== this.m.epoch || epoch !== this.engineEpoch || this.disposed) return;
    const kind = this.m.engine;
    if (this.canFallBack(kind, f)) {
      void this.fallBack(f);
      return;
    }
    this.fatal(f.code, f.message);
  }

  private async fallBack(f: EngineFailure): Promise<void> {
    this.stopEngine();
    const epoch = this.m.epoch;
    const reason = FALLBACK_REASON[f.code] ?? 'provider_error';
    this.metricsBatcher?.record('fallback', null, reason);
    this.dispatch({ type: 'error', error: { code: `fallback:${reason}`, message: FALLBACK_MESSAGE }, fatal: false });
    if (this.disposed || this.m.epoch !== epoch) return;
    try {
      await this.runEngine('browser');
    } catch (err) {
      if (this.disposed) return;
      const e = err instanceof EngineError ? err : new EngineError('unknown', (err as Error)?.message || 'Voice failed.', false);
      this.fatal(e.code, e.message);
    }
  }

  /* ───────────── public API ───────────── */

  async start(opts: { engine?: VoiceStartEngine } = {}): Promise<void> {
    if (this.disposed) return;
    const requested = opts.engine ?? 'auto';
    const phase = this.m.phase;
    if (phase === 'connecting' || phase === 'active' || phase === 'reconnecting') {
      if (requested === 'auto' || requested === this.m.engine) return;
      this.stop();
    }
    this.mode = requested;
    // inside the user's gesture: create / resume the context BEFORE any await
    if (!this.ctx) this.ctx = this.deps.createAudioContext();
    try {
      void this.ctx?.resume?.().catch(() => undefined);
    } catch {
      /* ignore */
    }
    this.bindLifecycle();
    this.dispatch({ type: 'connecting', engine: null });
    const epoch = this.m.epoch;
    /** The epoch this start() currently owns (runEngine moves it on for every engine it starts). */
    let owned = epoch;

    try {
      this.status = await this.deps.api.status();
    } catch (err) {
      if (this.m.epoch !== epoch) return;
      if (err instanceof VoiceApiError && (err.code === 'disabled' || err.status === 403)) {
        this.fatal('disabled', err.message || 'The AI assistant is turned off for this organization.');
        return;
      }
      // status unknown (network): the browser engine needs no backend for voice itself
      this.status = null;
    }
    if (this.m.epoch !== epoch) return;
    if (this.status && !this.status.enabled) {
      this.fatal('disabled', 'Voice for Leo is turned off for this organization. An admin can turn it on in Settings > AI Models > Leo voice.');
      return;
    }
    if (this.status && !this.userSetPtt && this.status.push_to_talk_default !== this.m.pushToTalk) {
      this.dispatch({ type: 'ptt_mode', on: !!this.status.push_to_talk_default });
    }

    const support = this.deps.supported();
    const geminiReady = !!this.status && this.status.engine === 'gemini_live' && this.status.configured !== false;
    let order: VoiceEngineKind[];
    if (requested === 'browser') order = ['browser'];
    else if (requested === 'gemini_live') order = ['gemini_live'];
    else if (geminiReady && support.gemini) order = support.browser ? ['gemini_live', 'browser'] : ['gemini_live'];
    else order = ['browser'];

    if (order[0] === 'browser' && !support.browser) {
      const reason = !support.gemini ? 'Voice is not supported in this browser. Try Chrome or Edge.' : 'Gemini voice is not configured for this organization (Settings > AI Models > Leo voice) and this browser has no speech recognition.';
      this.fatal('unsupported', reason);
      return;
    }
    if (order[0] === 'gemini_live' && !support.gemini) {
      this.fatal('unsupported', 'Realtime voice is not supported in this browser (HTTPS and a modern browser are required).');
      return;
    }

    for (let i = 0; i < order.length; i++) {
      const kind = order[i];
      // stopped / restarted while an earlier step awaited: this start() is stale, the live one owns the session
      if (this.disposed || this.m.epoch !== owned) return;
      try {
        await this.runEngine(kind);
        return;
      } catch (err) {
        // runEngine only rejects for the session it started, so it is still the live one here
        if (this.disposed || this.m.phase === 'idle') return;
        const e = err instanceof EngineError ? err : new EngineError('unknown', (err as Error)?.message || 'Voice failed to start.', true);
        const next = order[i + 1];
        if (next && e.fallback && this.mode === 'auto') {
          const reason = FALLBACK_REASON[e.code] ?? 'provider_error';
          this.dispatch({ type: 'error', error: { code: `fallback:${reason}`, message: FALLBACK_MESSAGE }, fatal: false });
          owned = this.m.epoch;
          continue;
        }
        this.fatal(e.code, e.message);
        return;
      }
    }
  }

  stop(): void {
    this.stopEngine();
    this.metricsBatcher?.record('session_end', null, null);
    this.metricsBatcher?.close();
    this.metricsBatcher = null;
    this.autoMuted = false;
    this.clearHiddenTimers();
    this.dispatch({ type: 'stop' });
    this.closeContext();
  }

  private closeContext(): void {
    const ctx = this.ctx;
    this.ctx = null;
    try {
      void ctx?.close?.().catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  setMuted(muted: boolean): void {
    this.autoMuted = false;
    this.dispatch({ type: 'mute', muted });
    this.engine?.onGateChange();
  }

  setPushToTalk(on: boolean): void {
    this.userSetPtt = true;
    this.dispatch({ type: 'ptt_mode', on });
    this.engine?.onGateChange();
  }

  pttDown(): void {
    if (!this.m.pushToTalk || this.m.pttHeld) return;
    // pressing to talk while Leo speaks is an interruption
    if (this.m.playing || this.m.modelSpeaking) this.engine?.interrupt();
    this.dispatch({ type: 'ptt', held: true });
    this.engine?.onGateChange();
  }

  pttUp(): void {
    if (!this.m.pttHeld) return;
    this.dispatch({ type: 'ptt', held: false });
    this.engine?.onGateChange();
  }

  interrupt(): void {
    this.engine?.interrupt();
  }

  getLevels(): VoiceLevels {
    if (!this.engine || this.m.phase === 'idle' || this.m.phase === 'error') return { input: 0, output: 0 };
    return this.engine.levels();
  }

  async listInputs(): Promise<MediaDeviceInfo[]> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'audioinput');
    } catch {
      return [];
    }
  }

  async selectInput(deviceId: string): Promise<void> {
    const previous = this.snap.deviceId;
    this.dispatch({ type: 'device', deviceId: deviceId || null });
    if (!this.engine) return;
    try {
      await this.engine.switchInput(deviceId || null);
      // a successful switch clears an earlier mic error (a fallback:* notice stays)
      if (this.snap.error?.code === 'mic_unavailable') this.dispatch({ type: 'clear_error' });
    } catch (err) {
      // keep using (and later reconnect with) the mic that still works
      this.dispatch({ type: 'device', deviceId: previous });
      if (!this.snap.error?.code?.startsWith('fallback:')) {
        this.dispatch({ type: 'error', error: { code: 'mic_unavailable', message: (err as Error)?.message || 'Could not switch the microphone.' }, fatal: false });
      }
    }
  }

  /* ───────────── lifetime ───────────── */

  /** A component uses the controller; the returned function releases it (stops after a short grace). */
  retain(graceMs = 1000): () => void {
    this.refs++;
    if (this.releaseTimer) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.refs = Math.max(0, this.refs - 1);
      if (this.refs === 0) {
        // survives a quick remount (StrictMode, route change); a real unmount stops the session
        this.releaseTimer = setTimeout(() => {
          this.releaseTimer = null;
          if (this.refs === 0 && this.m.phase !== 'idle') this.stop();
        }, graceMs);
      }
    };
  }

  private readonly onVisibility = () => {
    const doc = this.deps.doc;
    if (!doc) return;
    if (doc.visibilityState === 'hidden') {
      if (this.m.phase === 'idle' || this.m.phase === 'error') return;
      this.clearHiddenTimers();
      this.hiddenTimers.push(
        setTimeout(() => {
          if (!this.m.muted && this.m.phase !== 'idle') {
            this.autoMuted = true;
            this.dispatch({ type: 'mute', muted: true });
            this.engine?.onGateChange();
          }
        }, this.deps.hiddenMuteMs ?? 60000),
        setTimeout(() => {
          if (this.m.phase !== 'idle') this.stop();
        }, this.deps.hiddenStopMs ?? 5 * 60000)
      );
    } else {
      this.clearHiddenTimers();
      try {
        if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      } catch {
        /* ignore */
      }
      if (this.autoMuted) {
        this.autoMuted = false;
        this.dispatch({ type: 'mute', muted: false });
        this.engine?.onGateChange();
      }
    }
  };

  private readonly onPageHide = () => {
    if (this.m.phase !== 'idle') this.stop();
  };

  private clearHiddenTimers(): void {
    this.hiddenTimers.forEach((t) => clearTimeout(t));
    this.hiddenTimers = [];
  }

  private bindLifecycle(): void {
    if (this.lifecycleBound || !this.deps.doc) return;
    this.lifecycleBound = true;
    this.deps.doc.addEventListener('visibilitychange', this.onVisibility);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
  }

  /** Stop and forget everything (sign-out, another user). */
  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    if (this.releaseTimer) clearTimeout(this.releaseTimer);
    if (this.lifecycleBound) {
      this.deps.doc?.removeEventListener('visibilitychange', this.onVisibility);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
      this.lifecycleBound = false;
    }
    this.listeners.clear();
  }
}

const controllers = new Map<string, VoiceController>();

/** One controller per signed-in user for the lifetime of the tab (another user disposes the previous one). */
export function getVoiceController(userId: string): VoiceController {
  let c = controllers.get(userId);
  if (!c) {
    disposeVoiceControllers(userId);
    c = new VoiceController(userId);
    controllers.set(userId, c);
  }
  return c;
}

/** Stop and drop every controller (or all but `keepUserId`'s). Call on sign-out. */
export function disposeVoiceControllers(keepUserId?: string): void {
  controllers.forEach((c, id) => {
    if (id === keepUserId) return;
    c.dispose();
    controllers.delete(id);
  });
}
