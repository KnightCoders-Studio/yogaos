/**
 * Browser engine (free, no key): Web Speech API recognition (hi-IN, continuous, interim results) +
 * speechSynthesis for Leo's answers + client-side barge-in.
 *
 * Used when voice has no Gemini key, when a Gemini session cannot start (quota / network / provider),
 * or when the user picks it. Same states and the same ask_leo path (askLeoFromVoice) as Gemini.
 *
 * Barge-in: speech recognition also hears Leo's own voice through the speakers, so `speechstart`
 * alone is never trusted. While Leo speaks, the user only interrupts when BOTH
 *  - the energy VAD on the echo-cancelled microphone was above its raised threshold recently, and
 *  - recognition produced at least two words that are not (fuzzily) part of what Leo is saying.
 * Then synthesis is cancelled at once and the new words start the next request.
 *
 * Output level: speechSynthesis exposes no audio signal, so `levels().output` is SIMULATED from the
 * utterance boundary events (an envelope that jumps on each word boundary and decays). The input level
 * is the real microphone.
 */
import { AudioGraph, MicError, type AudioGraphDeps } from './audio/audioGraph';
import { EnergyVad } from './audio/vad';
import { EngineError, gateOpen, type EngineHost, type VoiceEngine } from './engine';
import { browserSpeechFor } from './leoResult';
import { randomSessionId } from './metrics';
import { nonEchoWords, splitSentences, stripEcho, words } from './speech';
import { VOICE_ABORT_DETACH, type VoiceLevels } from './types';

/* ── minimal Web Speech typings (not in every lib.dom) ── */
interface SRAlternative {
  transcript: string;
}
interface SRResult {
  isFinal: boolean;
  length: number;
  [index: number]: SRAlternative;
}
interface SRResultEvent {
  resultIndex: number;
  results: { length: number; [index: number]: SRResult };
}
export interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((evt: SRResultEvent) => void) | null;
  onerror: ((evt: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type SpeechRecognizerCtor = new () => SpeechRecognizer;

export function speechRecognitionCtor(): SpeechRecognizerCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognizerCtor; webkitSpeechRecognition?: SpeechRecognizerCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Best voice for Hindi / Hinglish: hi-IN, then en-IN, then any hi*, then the default. */
export function pickVoice(voices: ReadonlyArray<SpeechSynthesisVoice>): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const norm = (l: string) => (l || '').replace('_', '-').toLowerCase();
  const by = (pred: (v: SpeechSynthesisVoice) => boolean) => {
    const list = voices.filter(pred);
    // prefer natural / online voices (Edge "Online (Natural)", Chrome "Google")
    return list.find((v) => /natural|online|google/i.test(v.name)) || list[0] || null;
  };
  return (
    by((v) => norm(v.lang) === 'hi-in') ||
    by((v) => norm(v.lang) === 'en-in') ||
    by((v) => norm(v.lang).startsWith('hi')) ||
    voices.find((v) => v.default) ||
    voices[0]
  );
}

function waitForVoices(synth: SpeechSynthesis, ms: number): Promise<SpeechSynthesisVoice[]> {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      synth.removeEventListener?.('voiceschanged', done);
      resolve(synth.getVoices());
    };
    const t = setTimeout(done, ms);
    synth.addEventListener?.('voiceschanged', done);
  });
}

export interface BrowserEngineOptions {
  ctx: AudioContext | null;
  graphDeps?: AudioGraphDeps;
  deviceId?: string | null;
  SpeechRecognitionCtor?: SpeechRecognizerCtor | null;
  synth?: SpeechSynthesis | null;
  UtteranceCtor?: typeof SpeechSynthesisUtterance;
  lang?: string;
  /** Pause after the last recognised word that ends the utterance. */
  silenceMs?: number;
  vadPollMs?: number;
  voiceWaitMs?: number;
}

const ECHO_TAIL_MS = 1800;

export class BrowserSpeechEngine implements VoiceEngine {
  readonly kind = 'browser' as const;
  private readonly graph: AudioGraph;
  private readonly vad = new EnergyVad();
  private rec: SpeechRecognizer | null = null;
  private synth: SpeechSynthesis | null = null;
  private voice: SpeechSynthesisVoice | null = null;
  private lang: string;
  private stopped = false;
  private recActive = false;
  private finalizeOnEnd = false;
  private restarts: number[] = [];
  private networkErrors = 0;
  private consumed = 0;
  private resultsLen = 0;
  private pendingText = '';
  private firstResultAt: number | null = null;
  private echoContext = '';
  private utterTimer: ReturnType<typeof setTimeout> | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private speaking = false;
  private speakingText = '';
  private recentSpoken = '';
  private recentUntil = 0;
  private speakToken = 0;
  private pulse = 0;
  private callSeq = 0;
  private current: { id: string; ctrl: AbortController; startedAt: number } | null = null;
  /** An answer that arrived while the user was talking; spoken if the user said nothing new. */
  private heldSpeech: string | null = null;
  private turnEndAt: number | null = null;
  private hasVad = false;

  constructor(
    private readonly host: EngineHost,
    private readonly opts: BrowserEngineOptions
  ) {
    this.graph = new AudioGraph(opts.ctx, opts.graphDeps);
    // the organization's preferred voice language (Settings > AI Models > Leo voice), Hindi by default
    const statusLang = host.status?.language;
    this.lang = opts.lang || (statusLang === 'en-IN' || statusLang === 'hi-IN' ? statusLang : 'hi-IN');
  }

  private get silenceMs(): number {
    return this.opts.silenceMs ?? Math.max(900, (this.host.status?.vad?.silence_ms ?? 700) + 400);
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
    const Ctor = this.opts.SpeechRecognitionCtor !== undefined ? this.opts.SpeechRecognitionCtor : speechRecognitionCtor();
    const synth = this.opts.synth !== undefined ? this.opts.synth : typeof window !== 'undefined' ? window.speechSynthesis ?? null : null;
    if (!Ctor || !synth) throw new EngineError('unsupported', 'Speech recognition is not available in this browser. Try Chrome or Edge.', false);
    this.synth = synth;
    try {
      await this.graph.openMic(this.opts.deviceId ?? null);
    } catch (e) {
      if (e instanceof MicError && e.code !== 'unsupported') throw new EngineError(e.code, e.message, false);
      // no getUserMedia: recognition still works, only without energy VAD / level meter
    }
    if (this.stopped) return;
    this.hasVad = this.graph.hasMic && !!this.opts.ctx;
    this.voice = pickVoice(await waitForVoices(synth, this.opts.voiceWaitMs ?? 1200));
    if (this.stopped) return;
    this.host.startMetrics(randomSessionId('br'));

    const rec = new Ctor();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => {
      this.consumed = 0;
      this.resultsLen = 0;
    };
    rec.onresult = (evt) => this.onResult(evt);
    rec.onerror = (evt) => this.onRecError(evt?.error || '');
    rec.onend = () => this.onRecEnd();
    this.rec = rec;

    this.graph.simulatedOutput = () => this.simulatedOutput();
    if (this.hasVad) {
      this.vadTimer = setInterval(() => {
        if (!this.stopped) this.vad.update(this.graph.inputRms(), this.host.now(), this.speaking);
      }, this.opts.vadPollMs ?? 30);
    }
    if (gateOpen(this.host.machine())) this.startRec();
    this.host.metrics()?.record('session_start', null, 'browser');
    this.host.dispatch({ type: 'connected' });
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.utterTimer) clearTimeout(this.utterTimer);
    if (this.vadTimer) clearInterval(this.vadTimer);
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.speakToken++;
    try {
      this.synth?.cancel();
    } catch {
      /* ignore */
    }
    if (this.rec) {
      this.rec.onresult = null;
      this.rec.onerror = null;
      this.rec.onend = null;
      this.rec.onstart = null;
      try {
        this.rec.abort();
      } catch {
        /* ignore */
      }
    }
    this.rec = null;
    // an in-flight ask_leo is NOT aborted: the chat keeps the answer for the user
    this.current = null;
    this.graph.dispose();
  }

  /* ───────────── recognition ───────────── */

  private startRec(): void {
    if (!this.rec || this.recActive || this.stopped) return;
    try {
      this.rec.start();
      this.recActive = true;
    } catch {
      // InvalidStateError: already running
      this.recActive = true;
    }
  }

  onGateChange(): void {
    if (this.stopped || !this.rec) return;
    const m = this.host.machine();
    if (gateOpen(m)) {
      this.finalizeOnEnd = false;
      this.startRec();
      return;
    }
    if (!this.recActive) return;
    if (m.muted) {
      // muted: whatever was half-said is dropped
      this.pendingText = '';
      if (this.utterTimer) clearTimeout(this.utterTimer);
      this.finalizeOnEnd = false;
      try {
        this.rec.abort();
      } catch {
        /* ignore */
      }
    } else {
      // push-to-talk released: let recognition deliver its last result, then send at once
      this.finalizeOnEnd = true;
      try {
        this.rec.stop();
      } catch {
        /* ignore */
      }
    }
  }

  private onRecEnd(): void {
    this.recActive = false;
    if (this.stopped) return;
    if (this.finalizeOnEnd) {
      this.finalizeOnEnd = false;
      this.finalize();
    }
    if (!gateOpen(this.host.machine())) return;
    // Chrome ends continuous recognition after silence / a time limit: restart unless it keeps failing
    const now = this.host.now();
    this.restarts = this.restarts.filter((t) => now - t < 10000);
    this.restarts.push(now);
    if (this.restarts.length > 8) {
      this.host.fail({ code: 'speech_unavailable', message: 'Speech recognition keeps stopping in this browser.', fallback: false });
      return;
    }
    this.later(this.restarts.length > 3 ? 600 : 120, () => {
      if (gateOpen(this.host.machine())) this.startRec();
    });
  }

  private onRecError(error: string): void {
    if (this.stopped) return;
    switch (error) {
      case 'no-speech':
      case 'aborted':
        return;
      case 'not-allowed':
        this.host.fail({ code: 'mic_denied', message: 'Microphone permission was denied. Allow the microphone for this site to talk to Leo.', fallback: false });
        return;
      case 'service-not-allowed':
        this.host.fail({ code: 'speech_unavailable', message: 'Speech recognition is blocked in this browser.', fallback: false });
        return;
      case 'audio-capture':
        this.host.fail({ code: 'mic_unavailable', message: 'No working microphone was found.', fallback: false });
        return;
      case 'language-not-supported':
        if (this.lang !== 'en-IN' && this.rec) {
          this.lang = 'en-IN';
          this.rec.lang = 'en-IN';
          return;
        }
        this.host.fail({ code: 'speech_unavailable', message: 'Speech recognition does not support this language here.', fallback: false });
        return;
      case 'network':
        if (++this.networkErrors >= 3) {
          this.host.fail({ code: 'network', message: 'Speech recognition needs a network connection.', fallback: false });
        }
        return;
      default:
        this.host.metrics()?.record('error', null, `sr_${error || 'unknown'}`);
    }
  }

  private onResult(evt: SRResultEvent): void {
    if (this.stopped) return;
    const m = this.host.machine();
    if (!gateOpen(m) && !this.finalizeOnEnd) return;
    const results = evt.results;
    this.resultsLen = results.length;
    const parts: string[] = [];
    for (let i = this.consumed; i < results.length; i++) {
      const t = results[i]?.[0]?.transcript?.trim();
      if (t) parts.push(t);
    }
    const text = parts.join(' ').trim();
    if (!text) return;
    const now = this.host.now();
    this.networkErrors = 0;

    if (this.speaking) {
      const spoken = `${this.speakingText} ${this.recentSpoken}`;
      const fresh = nonEchoWords(text, spoken);
      const loudEnough = !this.hasVad || this.vad.recentlyActive(now, 700);
      if (fresh.length < 2 || !loudEnough) return; // Leo's own voice (or not sure): keep talking
      this.echoContext = spoken;
      this.bargeIn();
    } else if (now < this.recentUntil && !this.pendingText) {
      // the tail of Leo's last sentence coming back late through the mic
      if (nonEchoWords(text, this.recentSpoken).length === 0) {
        this.consumed = results.length;
        return;
      }
      this.echoContext = this.recentSpoken;
    }

    const display = this.echoContext ? stripEcho(text, this.echoContext) : text;
    if (!display) return;
    if (!m.userSpeaking) {
      this.firstResultAt = now;
      this.host.dispatch({ type: 'user_speech_start' });
    }
    this.pendingText = display;
    this.host.dispatch({ type: 'user_text', text: display, replace: true });
    if (this.utterTimer) clearTimeout(this.utterTimer);
    this.utterTimer = setTimeout(() => {
      this.utterTimer = null;
      if (!this.stopped) this.finalize();
    }, this.silenceMs);
  }

  /** The user finished an utterance: send it to Leo. */
  private finalize(): void {
    if (this.utterTimer) {
      clearTimeout(this.utterTimer);
      this.utterTimer = null;
    }
    const text = this.pendingText.trim();
    this.pendingText = '';
    this.consumed = this.resultsLen;
    this.echoContext = '';
    const now = this.host.now();
    if (this.firstResultAt !== null) this.host.metrics()?.record('speech_start_to_end', now - this.firstResultAt, null);
    this.firstResultAt = null;
    this.host.dispatch({ type: 'user_speech_end' });
    if (!words(text).length) {
      this.host.dispatch({ type: 'model_wait_timeout' });
      const held = this.heldSpeech;
      this.heldSpeech = null;
      if (held) this.speak(held);
      return;
    }
    this.heldSpeech = null;
    this.turnEndAt = now;
    this.ask(text);
  }

  /* ───────────── ask_leo ───────────── */

  private ask(text: string): void {
    // a new user turn supersedes the request still running (never a started card execution); its chat answer
    // is detached: a repeat of the same question joins it, a different one stops it (askLeoFromVoice)
    if (this.current) {
      this.current.ctrl.abort(VOICE_ABORT_DETACH);
      this.host.dispatch({ type: 'tool_cancel', ids: [this.current.id] });
    }
    const id = `br-${++this.callSeq}`;
    const entry = { id, ctrl: new AbortController(), startedAt: this.host.now() };
    this.current = entry;
    this.host.dispatch({ type: 'tool_call', id });
    this.host
      .askLeo(text, entry.ctrl.signal)
      .then((r) => {
        if (entry.ctrl.signal.aborted || this.stopped || this.current !== entry) return;
        this.current = null;
        this.host.metrics()?.record('ask_leo_ms', this.host.now() - entry.startedAt, null);
        this.host.dispatch({ type: 'tool_done', id });
        this.say(browserSpeechFor(r));
      })
      .catch((err: unknown) => {
        if (entry.ctrl.signal.aborted || this.stopped || this.current !== entry) return;
        this.current = null;
        this.host.metrics()?.record('error', null, `ask_leo_${(err as { code?: string })?.code || 'failed'}`);
        this.host.dispatch({ type: 'tool_done', id });
        this.say('Maaf kijiye, abhi jawab nahi mil paya. Dobara boliye.');
      });
  }

  private say(text: string): void {
    // the user is talking again: hold the answer; it is spoken only if they said nothing new
    if (this.host.machine().userSpeaking || this.pendingText) {
      this.heldSpeech = text;
      return;
    }
    this.speak(text);
  }

  /* ───────────── speaking ───────────── */

  private speak(text: string): void {
    const synth = this.synth;
    if (!synth || this.stopped) return;
    const chunks = splitSentences(text);
    if (!chunks.length) return;
    const Utter = this.opts.UtteranceCtor ?? (typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null);
    if (!Utter) return;
    try {
      synth.cancel();
    } catch {
      /* ignore */
    }
    const token = ++this.speakToken;
    this.speaking = true;
    this.speakingText = text;
    this.host.dispatch({ type: 'model_audio' });
    let first = true;
    chunks.forEach((chunk, i) => {
      const u = new Utter(chunk);
      if (this.voice) {
        u.voice = this.voice;
        u.lang = this.voice.lang;
      } else {
        u.lang = this.lang;
      }
      u.rate = 1;
      u.pitch = 1;
      const last = i === chunks.length - 1;
      u.onstart = () => {
        if (token !== this.speakToken) return;
        if (first) {
          first = false;
          if (this.turnEndAt !== null) {
            const ms = this.host.now() - this.turnEndAt;
            this.turnEndAt = null;
            this.host.metrics()?.record('end_of_turn_to_first_audio', ms, null);
            this.host.dispatch({ type: 'latency', ms });
          }
        }
        this.pulse = 1;
        this.host.dispatch({ type: 'model_text', text: `${chunk} ` });
      };
      u.onboundary = () => {
        if (token === this.speakToken) this.pulse = 1;
      };
      const end = () => {
        if (token !== this.speakToken || !last) return;
        this.endSpeaking();
      };
      u.onend = end;
      u.onerror = end;
      synth.speak(u);
    });
  }

  private endSpeaking(): void {
    this.speaking = false;
    this.recentSpoken = this.speakingText;
    this.recentUntil = this.host.now() + ECHO_TAIL_MS;
    this.speakingText = '';
    // results recognised while Leo spoke were its own voice: they are not the user's next utterance
    if (!this.pendingText) this.consumed = this.resultsLen;
    this.host.dispatch({ type: 'playback_drained' });
    this.host.dispatch({ type: 'turn_complete' });
  }

  private cancelSpeech(): number {
    const t0 = this.host.now();
    this.speakToken++;
    try {
      this.synth?.cancel();
    } catch {
      /* ignore */
    }
    this.speaking = false;
    this.recentSpoken = this.speakingText || this.recentSpoken;
    this.recentUntil = this.host.now() + ECHO_TAIL_MS;
    this.speakingText = '';
    return t0;
  }

  /** The user talked over Leo. */
  private bargeIn(): void {
    const t0 = this.cancelSpeech();
    this.host.dispatch({ type: 'local_barge_in' });
    this.host.metrics()?.record('interruption_to_silence_ms', this.host.now() - t0, 'browser');
  }

  interrupt(): void {
    if (this.stopped || !this.speaking) return;
    const t0 = this.cancelSpeech();
    this.host.dispatch({ type: 'local_barge_in' });
    this.host.metrics()?.record('interruption_to_silence_ms', this.host.now() - t0, 'button');
    this.later(450, () => this.host.dispatch({ type: 'settle' }));
  }

  /* ───────────── levels / devices ───────────── */

  /** SIMULATED output level: speechSynthesis gives no audio signal (see the file comment). */
  private simulatedOutput(): number {
    if (!this.speaking) return 0;
    this.pulse *= 0.9;
    return 0.012 + 0.07 * this.pulse;
  }

  levels(): VoiceLevels {
    if (!this.opts.ctx) {
      return { input: 0, output: Math.min(1, Math.sqrt(this.simulatedOutput()) * 1.8) };
    }
    return this.graph.levels();
  }

  async switchInput(deviceId: string | null): Promise<void> {
    await this.graph.switchMic(deviceId);
  }
}
