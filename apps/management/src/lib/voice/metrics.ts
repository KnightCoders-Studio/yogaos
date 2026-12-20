/**
 * Voice latency metrics, batched to POST /api/voice/metrics.
 *
 * Only numbers and short codes: never transcript text, never tokens. Sending is best-effort (a failed
 * batch is dropped, it never affects the conversation).
 */
import type { VoiceMetricEvent, VoiceMetricsBatch } from './api';

export const METRICS_MAX_BATCH = 40;
export const METRICS_FLUSH_MS = 20000;
const DETAIL_CHARS = 64;

export type MetricsSender = (batch: VoiceMetricsBatch) => Promise<void>;

export class MetricsBatcher {
  private events: VoiceMetricEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly t0: number;
  private closed = false;

  constructor(
    private readonly send: MetricsSender,
    readonly sessionId: string,
    readonly engine: string,
    private readonly now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  ) {
    this.t0 = this.now();
  }

  record(type: string, valueMs: number | null = null, detail: string | null = null): void {
    if (this.closed) return;
    const v = valueMs === null || !Number.isFinite(valueMs) ? null : Math.max(0, Math.round(valueMs));
    this.events.push({
      type,
      at_ms: Math.max(0, Math.round(this.now() - this.t0)),
      value_ms: v,
      detail: detail ? String(detail).replace(/[^\w:.\-]/g, '_').slice(0, DETAIL_CHARS) : null,
    });
    if (this.events.length >= METRICS_MAX_BATCH) this.flush();
    else if (this.timer === null) this.timer = setTimeout(() => this.flush(), METRICS_FLUSH_MS);
  }

  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.events.length) return;
    const events = this.events.splice(0, METRICS_MAX_BATCH);
    void this.send({ session_id: this.sessionId, engine: this.engine, events }).catch(() => undefined);
    if (this.events.length) this.flush();
  }

  /** Flush what is left and stop recording. */
  close(): void {
    this.flush();
    this.closed = true;
  }
}

export function randomSessionId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}
