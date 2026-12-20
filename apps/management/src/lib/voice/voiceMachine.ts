/**
 * Pure state machine of the voice session (no browser APIs; unit-tested).
 *
 * The engines report facts (socket ready, model audio arrived, server said `interrupted`, a tool call
 * started, playback drained...) and the reducer keeps the flags; the public `VoiceState` is DERIVED
 * from those flags with a fixed precedence, so overlapping facts (a filler sentence playing while
 * ask_leo runs, the user talking over Leo) always map to one sensible state.
 *
 * Stale-event protection:
 * - `epoch`: every engine instance / connection attempt gets a new epoch; events tagged with an older
 *   epoch (a closed socket, an engine that was replaced by the fallback, anything after stop) are ignored.
 * - `gen`: the generation of Leo's output. It moves on at every interruption; engines remember the
 *   generation a reply belongs to and never play it once `gen` moved on.
 * - `discardOutput`: after a LOCAL barge-in (button, push-to-talk press) the server may still be
 *   streaming the old answer; its audio and captions are dropped until the server confirms the
 *   interruption or ends the turn. It is only set while the server's turn is still OPEN
 *   (`serverTurnOpen`): local playback lags the server, so a barge-in on the tail of an answer whose
 *   `turnComplete` already arrived has nothing left to discard, and no `interrupted` / `turnComplete`
 *   would ever come to clear the flag (Leo's whole next answer would be silent).
 */
import type { VoiceEngineKind, VoiceError, VoiceSnapshot, VoiceState } from './types';

export type MachinePhase = 'idle' | 'connecting' | 'active' | 'reconnecting' | 'error';

export interface MachineState {
  phase: MachinePhase;
  engine: VoiceEngineKind | null;
  epoch: number;
  gen: number;
  discardOutput: boolean;
  /** The server is still generating the current output turn (output arrived, no turnComplete / interrupted yet). */
  serverTurnOpen: boolean;
  userSpeaking: boolean;
  /** The user's turn ended and nothing came back yet. */
  awaitingModel: boolean;
  /** Leo's output turn is in progress (audio or captions arrived, turn not complete). */
  modelSpeaking: boolean;
  /** Audio is queued or playing locally. */
  playing: boolean;
  /** Shown briefly right after an interruption. */
  interruptedFlash: boolean;
  /** The next Leo caption starts a new turn (clears `partialLeo`). */
  leoFresh: boolean;
  /** The next user caption starts a new turn (clears `partialUser`). */
  userFresh: boolean;
  /** ask_leo calls in flight. */
  calls: string[];
  muted: boolean;
  pushToTalk: boolean;
  pttHeld: boolean;
  partialUser: string;
  partialLeo: string;
  error: VoiceError | null;
  lastLatencyMs: number | null;
  deviceId: string | null;
}

export type MachineEvent = { epoch?: number } & (
  | { type: 'connecting'; engine: VoiceEngineKind | null }
  | { type: 'connected' }
  | { type: 'reconnecting' }
  | { type: 'user_speech_start'; bargeIn?: boolean }
  | { type: 'user_text'; text: string; replace?: boolean }
  | { type: 'user_speech_end' }
  | { type: 'model_audio' }
  | { type: 'model_text'; text: string }
  | { type: 'playback_drained' }
  | { type: 'interrupted' }
  | { type: 'local_barge_in' }
  | { type: 'settle' }
  | { type: 'model_wait_timeout' }
  | { type: 'turn_complete' }
  | { type: 'tool_call'; id: string }
  | { type: 'tool_done'; id: string }
  | { type: 'tool_cancel'; ids: string[] }
  | { type: 'latency'; ms: number }
  | { type: 'mute'; muted: boolean }
  | { type: 'ptt_mode'; on: boolean }
  | { type: 'ptt'; held: boolean }
  | { type: 'device'; deviceId: string | null }
  | { type: 'error'; error: VoiceError; fatal: boolean }
  | { type: 'clear_error' }
  | { type: 'stop' }
);

/** Captions are for display: keep them short. */
export const CAPTION_CHARS = 600;

export function initialMachine(): MachineState {
  return {
    phase: 'idle',
    engine: null,
    epoch: 0,
    gen: 0,
    discardOutput: false,
    serverTurnOpen: false,
    userSpeaking: false,
    awaitingModel: false,
    modelSpeaking: false,
    playing: false,
    interruptedFlash: false,
    leoFresh: true,
    userFresh: true,
    calls: [],
    muted: false,
    pushToTalk: false,
    pttHeld: false,
    partialUser: '',
    partialLeo: '',
    error: null,
    lastLatencyMs: null,
    deviceId: null,
  };
}

const TURN_RESET: Pick<
  MachineState,
  | 'discardOutput'
  | 'serverTurnOpen'
  | 'userSpeaking'
  | 'awaitingModel'
  | 'modelSpeaking'
  | 'playing'
  | 'interruptedFlash'
  | 'leoFresh'
  | 'userFresh'
  | 'calls'
  | 'partialUser'
  | 'partialLeo'
> = {
  discardOutput: false,
  serverTurnOpen: false,
  userSpeaking: false,
  awaitingModel: false,
  modelSpeaking: false,
  playing: false,
  interruptedFlash: false,
  leoFresh: true,
  userFresh: true,
  calls: [],
  partialUser: '',
  partialLeo: '',
};

const clip = (s: string): string => (s.length > CAPTION_CHARS ? s.slice(s.length - CAPTION_CHARS) : s);

/** Whether an engine event is still about the live session. */
function live(s: MachineState, e: MachineEvent): boolean {
  if (e.epoch !== undefined && e.epoch !== s.epoch) return false;
  return s.phase === 'active' || s.phase === 'reconnecting';
}

/** Output of Leo (audio / captions) may be played and shown now. */
export function acceptsOutput(s: MachineState): boolean {
  return (s.phase === 'active' || s.phase === 'reconnecting') && !s.discardOutput;
}

/**
 * Whether a local barge-in must drop the rest of the server's answer: only on Gemini (the browser
 * engine has no server stream) and only while that answer is still being generated.
 */
function discardsAfterBargeIn(s: MachineState): boolean {
  return s.engine === 'gemini_live' && s.serverTurnOpen;
}

export function voiceReducer(s: MachineState, e: MachineEvent): MachineState {
  switch (e.type) {
    /* ── session settings: valid in every phase, never epoch-gated ── */
    case 'mute':
      return s.muted === e.muted ? s : { ...s, muted: e.muted };
    case 'ptt_mode':
      return s.pushToTalk === e.on && !s.pttHeld ? s : { ...s, pushToTalk: e.on, pttHeld: false };
    case 'ptt':
      return s.pttHeld === e.held ? s : { ...s, pttHeld: e.held && s.pushToTalk };
    case 'device':
      return s.deviceId === e.deviceId ? s : { ...s, deviceId: e.deviceId };
    case 'clear_error':
      return s.error ? { ...s, error: null } : s;

    /* ── lifecycle ── */
    case 'connecting':
      // a new engine instance / start: everything older is stale from now on
      return {
        ...s,
        ...TURN_RESET,
        phase: 'connecting',
        engine: e.engine,
        epoch: s.epoch + 1,
        gen: s.gen + 1,
        error: s.error && String(s.error.code).startsWith('fallback:') ? s.error : null,
      };
    case 'connected':
      if (e.epoch !== undefined && e.epoch !== s.epoch) return s;
      if (s.phase !== 'connecting' && s.phase !== 'reconnecting') return s;
      return { ...s, phase: 'active' };
    case 'reconnecting':
      if (!live(s, e)) return s;
      // the old connection's generation is lost with it
      return { ...s, phase: 'reconnecting', userSpeaking: false, awaitingModel: false, modelSpeaking: false, serverTurnOpen: false, discardOutput: false };
    case 'stop':
      return { ...s, ...TURN_RESET, phase: 'idle', epoch: s.epoch + 1, gen: s.gen + 1, error: null, pttHeld: false };
    case 'error':
      if (e.epoch !== undefined && e.epoch !== s.epoch) return s;
      if (!e.fatal) return { ...s, error: e.error };
      return { ...s, ...TURN_RESET, phase: 'error', error: e.error, epoch: s.epoch + 1, gen: s.gen + 1, pttHeld: false };
  }

  if (!live(s, e)) return s;

  switch (e.type) {
    case 'user_speech_start': {
      const barge = !!e.bargeIn && (s.playing || s.modelSpeaking);
      const next: MachineState = {
        ...s,
        userSpeaking: true,
        awaitingModel: false,
        partialUser: s.userFresh ? '' : s.partialUser,
        userFresh: false,
      };
      if (!barge) return next;
      return {
        ...next,
        gen: s.gen + 1,
        playing: false,
        modelSpeaking: false,
        discardOutput: discardsAfterBargeIn(s),
        interruptedFlash: true,
        leoFresh: true,
      };
    }
    case 'user_text': {
      const base = s.userFresh ? '' : s.partialUser;
      const text = e.replace ? e.text : base + e.text;
      return { ...s, partialUser: clip(text), userFresh: false };
    }
    case 'user_speech_end':
      if (!s.userSpeaking) return s;
      return { ...s, userSpeaking: false, awaitingModel: true, userFresh: true };
    case 'model_audio':
      if (s.discardOutput) return s;
      return {
        ...s,
        playing: true,
        modelSpeaking: true,
        serverTurnOpen: true,
        awaitingModel: false,
        userSpeaking: false,
        interruptedFlash: false,
        partialLeo: s.leoFresh ? '' : s.partialLeo,
        leoFresh: false,
      };
    case 'model_text': {
      if (s.discardOutput) return s;
      const base = s.leoFresh ? '' : s.partialLeo;
      return {
        ...s,
        partialLeo: clip(base + e.text),
        leoFresh: false,
        modelSpeaking: true,
        serverTurnOpen: true,
        awaitingModel: false,
        userSpeaking: false,
        interruptedFlash: false,
      };
    }
    case 'playback_drained':
      return s.playing ? { ...s, playing: false } : s;
    case 'interrupted':
      // the server stopped its answer (user barge-in): it already dropped the rest
      return {
        ...s,
        gen: s.gen + 1,
        playing: false,
        modelSpeaking: false,
        discardOutput: false,
        serverTurnOpen: false,
        interruptedFlash: true,
        leoFresh: true,
      };
    case 'local_barge_in':
      return {
        ...s,
        gen: s.gen + 1,
        playing: false,
        modelSpeaking: false,
        // the server may still stream the old answer: drop it until it confirms or ends the turn
        discardOutput: discardsAfterBargeIn(s),
        interruptedFlash: true,
        leoFresh: true,
      };
    case 'settle':
      return s.interruptedFlash ? { ...s, interruptedFlash: false } : s;
    case 'model_wait_timeout':
      return s.awaitingModel ? { ...s, awaitingModel: false } : s;
    case 'turn_complete':
      return { ...s, modelSpeaking: false, discardOutput: false, serverTurnOpen: false, awaitingModel: false, leoFresh: true };
    case 'tool_call':
      if (s.calls.includes(e.id)) return s;
      return { ...s, calls: [...s.calls, e.id], userSpeaking: false, awaitingModel: false, userFresh: true };
    case 'tool_done':
      if (!s.calls.includes(e.id)) return s;
      return { ...s, calls: s.calls.filter((c) => c !== e.id), awaitingModel: true };
    case 'tool_cancel': {
      const calls = s.calls.filter((c) => !e.ids.includes(c));
      return calls.length === s.calls.length ? s : { ...s, calls };
    }
    case 'latency':
      return { ...s, lastLatencyMs: Math.max(0, Math.round(e.ms)) };
    default:
      return s;
  }
}

/** The public state, derived from the flags (fixed precedence). */
export function deriveState(s: MachineState): VoiceState {
  switch (s.phase) {
    case 'idle':
      return 'idle';
    case 'error':
      return 'error';
    case 'connecting':
      return 'connecting';
    case 'reconnecting':
      return 'reconnecting';
  }
  if (s.interruptedFlash && !s.userSpeaking && !s.playing) return 'interrupted';
  if (s.playing) return 'speaking';
  if (s.userSpeaking) return 'user_speaking';
  if (s.calls.length) return 'acting';
  if (s.modelSpeaking) return 'speaking';
  if (s.awaitingModel) return 'thinking';
  return 'listening';
}

export function toSnapshot(s: MachineState): VoiceSnapshot {
  return {
    state: deriveState(s),
    engine: s.phase === 'idle' ? null : s.engine,
    muted: s.muted,
    pushToTalk: s.pushToTalk,
    pttHeld: s.pttHeld,
    partialUser: s.partialUser,
    partialLeo: s.partialLeo,
    error: s.error,
    lastLatencyMs: s.lastLatencyMs,
    deviceId: s.deviceId,
  };
}

/** Shallow equality of two snapshots (the store only emits on a real change). */
export function sameSnapshot(a: VoiceSnapshot, b: VoiceSnapshot): boolean {
  return (
    a.state === b.state &&
    a.engine === b.engine &&
    a.muted === b.muted &&
    a.pushToTalk === b.pushToTalk &&
    a.pttHeld === b.pttHeld &&
    a.partialUser === b.partialUser &&
    a.partialLeo === b.partialLeo &&
    a.error === b.error &&
    a.lastLatencyMs === b.lastLatencyMs &&
    a.deviceId === b.deviceId
  );
}
