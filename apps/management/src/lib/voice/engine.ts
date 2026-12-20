/**
 * Contract between the voice controller and its engines (Gemini Live, browser Web Speech).
 *
 * An engine reports facts through `host.dispatch` (the controller tags every event with the engine's
 * epoch, so events of a stopped / replaced engine are ignored by the machine) and gives up through
 * `host.fail` (the controller may then fall back to the browser engine).
 */
import type { VoiceStatus } from './api';
import type { MetricsBatcher } from './metrics';
import type { MachineEvent, MachineState } from './voiceMachine';
import type { AskLeoFn, VoiceEngineKind, VoiceErrorCode, VoiceLevels } from './types';

/** A machine event without the epoch (the controller adds it). */
export type EngineEvent = MachineEvent extends infer E ? (E extends { epoch?: number } ? Omit<E, 'epoch'> : never) : never;

export interface EngineFailure {
  code: VoiceErrorCode;
  message: string;
  /** The browser engine may take over (quota, provider down, not configured...). */
  fallback: boolean;
}

export class EngineError extends Error implements EngineFailure {
  constructor(
    readonly code: VoiceErrorCode,
    message: string,
    readonly fallback: boolean
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export interface EngineHost {
  readonly userId: string;
  dispatch(e: EngineEvent): void;
  /** Current machine state (muted / push-to-talk / gen / playing ...). */
  machine(): MachineState;
  askLeo: AskLeoFn;
  /** Called once by the engine when it knows its session id (Gemini: the backend's session_id). */
  startMetrics(sessionId: string): void;
  metrics(): MetricsBatcher | null;
  /** The engine cannot continue. Must not be called after `stop()`. */
  fail(f: EngineFailure): void;
  status: VoiceStatus | null;
  now(): number;
}

export interface VoiceEngine {
  readonly kind: VoiceEngineKind;
  /** Resolves once the engine listens; rejects with an EngineError. */
  start(): Promise<void>;
  /** Idempotent, synchronous teardown (tracks, sockets, timers, listeners). */
  stop(): void;
  /** Muted / push-to-talk / held changed (read them from `host.machine()`). */
  onGateChange(): void;
  /** Stop Leo speaking now (button or push-to-talk press). */
  interrupt(): void;
  levels(): VoiceLevels;
  switchInput(deviceId: string | null): Promise<void>;
}

/** Whether audio may go to the engine now. */
export function gateOpen(m: MachineState): boolean {
  return !m.muted && (!m.pushToTalk || m.pttHeld);
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
