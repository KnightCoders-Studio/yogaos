/**
 * PCM helpers for the Live wire format (pure, unit-tested).
 *
 * Input to Gemini: 16 kHz PCM16 LE mono, base64. Output from Gemini: 24 kHz PCM16 LE mono, base64.
 * Resampling of the microphone happens inside the capture AudioWorklet (public/voice/pcm-capture.js);
 * `StreamResampler` here is the same algorithm, used by tests as the reference and available to code
 * that has to resample on the main thread.
 */

export const INPUT_RATE = 16000;
export const OUTPUT_RATE = 24000;

/** Float [-1, 1] -> Int16 (asymmetric scale, clamped). */
export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function int16ToFloat(input: Int16Array): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = input[i] < 0 ? input[i] / 0x8000 : input[i] / 0x7fff;
  return out;
}

/** ArrayBuffer -> base64 without building a huge argument list. */
export function bytesToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + STEP)));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** base64 PCM16 little-endian -> Float32 samples (endianness-safe). */
export function pcm16Base64ToFloat(b64: string): Float32Array {
  const bytes = base64ToBytes(b64);
  const n = bytes.length >> 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = view.getInt16(i * 2, true);
    out[i] = v < 0 ? v / 0x8000 : v / 0x7fff;
  }
  return out;
}

/** Int16 samples -> PCM16 little-endian bytes (endianness-safe). */
export function int16ToLeBytes(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i], true);
  return out;
}

/** Root mean square of a block (0..1 for float audio). */
export function rms(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** Parse the rate out of a mime type like "audio/pcm;rate=24000". */
export function rateFromMime(mime: string | undefined, fallback = OUTPUT_RATE): number {
  const m = /rate=(\d+)/i.exec(mime || '');
  const r = m ? Number(m[1]) : NaN;
  return Number.isFinite(r) && r > 0 ? r : fallback;
}

/**
 * Streaming resampler: two cascaded one-pole low-pass filters (anti-aliasing when downsampling) and
 * linear interpolation with a running fractional phase, so results do not depend on how the input
 * is chunked. 48000 -> 16000 keeps every third (filtered) sample exactly.
 */
export class StreamResampler {
  private readonly step: number;
  private readonly alpha: number;
  private lp1 = 0;
  private lp2 = 0;
  /** Position of the next output sample, relative to the first sample of the next input block. */
  private pos = 0;
  private prev = 0;
  private hasPrev = false;

  constructor(
    readonly fromRate: number,
    readonly toRate: number
  ) {
    this.step = fromRate / toRate;
    const cutoff = Math.min(toRate, fromRate) * 0.45;
    this.alpha = fromRate > toRate ? 1 - Math.exp((-2 * Math.PI * cutoff) / fromRate) : 1;
  }

  process(input: Float32Array): Float32Array {
    const out: number[] = [];
    for (let i = 0; i < input.length; i++) {
      // filtered sample i
      this.lp1 += this.alpha * (input[i] - this.lp1);
      this.lp2 += this.alpha * (this.lp1 - this.lp2);
      const cur = this.lp2;
      if (!this.hasPrev) {
        this.hasPrev = true;
        this.prev = cur;
        // the first sample of the stream is output sample 0
        out.push(cur);
        this.pos = this.step;
        this.pos -= 1;
        continue;
      }
      // emit every output position in (i-1, i]
      while (this.pos <= 0) {
        const frac = 1 + this.pos; // 0..1 between prev (at i-1) and cur (at i)
        out.push(this.prev + (cur - this.prev) * frac);
        this.pos += this.step;
      }
      this.pos -= 1;
      this.prev = cur;
    }
    return Float32Array.from(out);
  }
}
