/**
 * Leo voice: microphone capture AudioWorklet.
 *
 * Runs at the AudioContext's native rate (44.1 / 48 kHz ...), downmixes to mono, low-passes and
 * resamples to 16 kHz with a running fractional phase (same algorithm as StreamResampler in
 * src/lib/voice/audio/pcm.ts), converts to PCM16 little-endian and posts ~20 ms chunks:
 *   { type: 'chunk', pcm: ArrayBuffer (transferred), rms: number }
 * The block size is never assumed to be 128 frames. Output is silence (the node only needs to be
 * pulled by the graph).
 */
class LeoPcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.toRate = o.targetRate || 16000;
    this.chunk = o.chunkSamples || 320;
    this.step = sampleRate / this.toRate;
    const cutoff = Math.min(this.toRate, sampleRate) * 0.45;
    this.alpha = sampleRate > this.toRate ? 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate) : 1;
    this.lp1 = 0;
    this.lp2 = 0;
    this.pos = 0;
    this.prev = 0;
    this.hasPrev = false;
    this.buf = new Int16Array(this.chunk);
    this.fill = 0;
    this.sq = 0;
    this.stopped = false;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'stop') this.stopped = true;
    };
  }

  emit(v) {
    const s = v < -1 ? -1 : v > 1 ? 1 : v;
    this.buf[this.fill++] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    this.sq += s * s;
    if (this.fill === this.chunk) {
      const out = new ArrayBuffer(this.chunk * 2);
      const view = new DataView(out);
      for (let i = 0; i < this.chunk; i++) view.setInt16(i * 2, this.buf[i], true);
      const level = Math.sqrt(this.sq / this.chunk);
      this.port.postMessage({ type: 'chunk', pcm: out, rms: level }, [out]);
      this.fill = 0;
      this.sq = 0;
    }
  }

  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0];
    if (!input || !input.length || !input[0]) return true;
    const channels = input.length;
    const frames = input[0].length;
    for (let i = 0; i < frames; i++) {
      let x = 0;
      for (let c = 0; c < channels; c++) x += input[c][i];
      x /= channels;
      this.lp1 += this.alpha * (x - this.lp1);
      this.lp2 += this.alpha * (this.lp1 - this.lp2);
      const cur = this.lp2;
      if (!this.hasPrev) {
        this.hasPrev = true;
        this.prev = cur;
        this.emit(cur);
        this.pos = this.step - 1;
        continue;
      }
      while (this.pos <= 0) {
        const frac = 1 + this.pos;
        this.emit(this.prev + (cur - this.prev) * frac);
        this.pos += this.step;
      }
      this.pos -= 1;
      this.prev = cur;
    }
    return true;
  }
}

registerProcessor('leo-pcm-capture', LeoPcmCapture);
