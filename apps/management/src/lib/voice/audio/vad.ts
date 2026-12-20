/**
 * Energy voice-activity detector on the (echo-cancelled) microphone level (pure, unit-tested).
 *
 * It tracks a noise floor (fast down, slow up), needs the level to stay above floor + margin for a
 * minimum time before it reports speech, and reports the end after `silenceMs` below the threshold.
 * While Leo is speaking (`outputActive`), the margin and the minimum time are raised: speaker echo
 * that survives echo cancellation must not count as the user talking.
 *
 * Used for: barge-in of the browser engine, the user_speaking / thinking hints and the
 * speech-start / end-of-turn latency metrics of both engines. Gemini's own server VAD remains the
 * authority for its turns.
 */

export interface VadOptions {
  /** dB above the noise floor that counts as speech. */
  marginDb?: number;
  /** dB above the noise floor while Leo is speaking. */
  speakingMarginDb?: number;
  /** Minimum time above threshold before speech starts. */
  minSpeechMs?: number;
  /** Minimum time above threshold while Leo is speaking. */
  speakingMinSpeechMs?: number;
  /** Time below threshold that ends speech. */
  silenceMs?: number;
  /** Absolute minimum RMS that can be speech (quiet room). */
  minRms?: number;
}

export type VadEvent = 'start' | 'end' | null;

const DEFAULTS: Required<VadOptions> = {
  marginDb: 8,
  speakingMarginDb: 14,
  minSpeechMs: 120,
  speakingMinSpeechMs: 240,
  silenceMs: 700,
  minRms: 0.012,
};

const dbToRatio = (db: number) => Math.pow(10, db / 20);

export class EnergyVad {
  private readonly o: Required<VadOptions>;
  private floor = 0.005;
  private aboveSince: number | null = null;
  private belowSince: number | null = null;
  private speaking = false;
  /** When the current speech run started (ms). */
  speechStartedAt: number | null = null;
  /** When the last speech run ended (ms). */
  lastSpeechEndAt: number | null = null;
  /** Last time the level was above the threshold (ms). */
  lastAboveAt: number | null = null;

  constructor(opts: VadOptions = {}) {
    this.o = { ...DEFAULTS, ...opts };
  }

  get active(): boolean {
    return this.speaking;
  }

  get noiseFloor(): number {
    return this.floor;
  }

  setSilenceMs(ms: number): void {
    if (Number.isFinite(ms) && ms > 0) this.o.silenceMs = ms;
  }

  threshold(outputActive: boolean): number {
    const margin = outputActive ? this.o.speakingMarginDb : this.o.marginDb;
    return Math.max(this.o.minRms, this.floor * dbToRatio(margin));
  }

  /** Feed one level reading (RMS 0..1) taken at `now` ms. */
  update(level: number, now: number, outputActive = false): VadEvent {
    const th = this.threshold(outputActive);
    const above = level >= th;
    // noise floor: follow quickly downwards, slowly upwards, never while speech is going on
    if (!this.speaking && !above) {
      this.floor = level < this.floor ? this.floor * 0.7 + level * 0.3 : this.floor * 0.995 + level * 0.005;
      this.floor = Math.max(0.0005, this.floor);
    }
    if (above) {
      this.lastAboveAt = now;
      this.belowSince = null;
      if (this.aboveSince === null) this.aboveSince = now;
      const need = outputActive ? this.o.speakingMinSpeechMs : this.o.minSpeechMs;
      if (!this.speaking && now - this.aboveSince >= need) {
        this.speaking = true;
        this.speechStartedAt = this.aboveSince;
        return 'start';
      }
      return null;
    }
    this.aboveSince = null;
    if (!this.speaking) return null;
    if (this.belowSince === null) this.belowSince = now;
    if (now - this.belowSince >= this.o.silenceMs) {
      this.speaking = false;
      this.lastSpeechEndAt = this.belowSince;
      this.belowSince = null;
      return 'end';
    }
    return null;
  }

  /** Whether the level was above threshold within the last `ms`. */
  recentlyActive(now: number, ms: number): boolean {
    return this.speaking || (this.lastAboveAt !== null && now - this.lastAboveAt <= ms);
  }

  reset(): void {
    this.aboveSince = null;
    this.belowSince = null;
    this.speaking = false;
    this.speechStartedAt = null;
  }
}

/** Smoothed 0..1 display level from an RMS reading (fast attack, slow release). */
export function smoothLevel(prev: number, rmsValue: number): number {
  const target = Math.min(1, Math.sqrt(Math.max(0, rmsValue)) * 1.8);
  const k = target > prev ? 0.55 : 0.12;
  const v = prev + (target - prev) * k;
  return v < 0.001 ? 0 : v;
}
