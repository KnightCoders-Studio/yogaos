/**
 * Leo voice: playback AudioWorklet (24 kHz PCM from Gemini -> context rate) with instant flush.
 *
 * Messages in:
 *   { type: 'push', samples: Float32Array }   samples at `sourceRate` (transfer the buffer)
 *   { type: 'flush', id }                     drop everything queued, within one render quantum
 * Messages out:
 *   { type: 'started' }                       first sample of a new run went out
 *   { type: 'drained', pushes }               the queue ran empty (after a short hysteresis);
 *                                             `pushes` = push messages handled so far, so the main
 *                                             thread can tell a stale drain from the real end
 *   { type: 'flushed', id }                   acknowledgement of a flush (silence from now on)
 *
 * A growable ring buffer holds the queue; output is linearly interpolated with a running fractional
 * read position. A short pre-buffer at the start of a run absorbs network jitter.
 */
class LeoPcmPlayer extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.srcRate = o.sourceRate || 24000;
    this.step = this.srcRate / sampleRate;
    this.cap = 1 << 18; // ~11 s at 24 kHz, grows when needed
    this.ring = new Float32Array(this.cap);
    this.w = 0; // total samples written
    this.r = 0; // integer read index (total)
    this.frac = 0;
    this.running = false;
    this.prebuffer = Math.round(this.srcRate * ((o.prebufferMs || 60) / 1000));
    this.waited = 0;
    this.maxWait = Math.round(sampleRate * 0.08);
    this.empty = 0;
    this.drainAfter = Math.round(sampleRate * ((o.drainHysteresisMs || 150) / 1000));
    this.hadAudio = false;
    this.pushes = 0;
    this.stopped = false;
    this.port.onmessage = (e) => this.onMessage(e.data || {});
  }

  available() {
    return this.w - this.r;
  }

  grow(need) {
    let cap = this.cap;
    while (cap < need) cap *= 2;
    if (cap === this.cap) return;
    const next = new Float32Array(cap);
    const n = this.available();
    for (let i = 0; i < n; i++) next[i] = this.ring[(this.r + i) % this.cap];
    this.ring = next;
    this.cap = cap;
    this.w = n;
    this.r = 0;
  }

  onMessage(d) {
    if (d.type === 'push' && d.samples) {
      const s = d.samples;
      if (this.available() + s.length + 2 > this.cap) this.grow(this.available() + s.length + 2);
      for (let i = 0; i < s.length; i++) this.ring[(this.w + i) % this.cap] = s[i];
      this.w += s.length;
      this.pushes++;
    } else if (d.type === 'flush') {
      this.r = this.w;
      this.frac = 0;
      this.running = false;
      this.waited = 0;
      this.empty = 0;
      const wasPlaying = this.hadAudio;
      this.hadAudio = false;
      this.port.postMessage({ type: 'flushed', id: d.id });
      if (wasPlaying) this.port.postMessage({ type: 'drained', pushes: this.pushes });
    } else if (d.type === 'stop') {
      this.stopped = true;
    }
  }

  process(_inputs, outputs) {
    if (this.stopped) return false;
    const out = outputs[0];
    if (!out || !out.length) return true;
    const ch0 = out[0];
    const frames = ch0.length;
    for (let i = 0; i < frames; i++) {
      let v = 0;
      if (!this.running) {
        const avail = this.available();
        if (avail >= 2 && (avail >= this.prebuffer || this.waited >= this.maxWait)) {
          this.running = true;
          this.waited = 0;
          this.hadAudio = true;
          this.port.postMessage({ type: 'started' });
        } else if (avail > 0) {
          this.waited++;
        }
      }
      if (this.running) {
        if (this.available() >= 2) {
          const a = this.ring[this.r % this.cap];
          const b = this.ring[(this.r + 1) % this.cap];
          v = a + (b - a) * this.frac;
          this.frac += this.step;
          const adv = Math.floor(this.frac);
          this.frac -= adv;
          this.r += adv;
          if (this.r > this.w) this.r = this.w;
          this.empty = 0;
        } else {
          // underrun: keep the last sample for the next push, wait (counts towards "drained")
          this.empty++;
          if (this.empty >= this.drainAfter) {
            this.running = false;
            this.empty = 0;
            if (this.available() < 2) {
              this.r = this.w;
              this.frac = 0;
            }
            if (this.hadAudio) {
              this.hadAudio = false;
              this.port.postMessage({ type: 'drained', pushes: this.pushes });
            }
          }
        }
      }
      for (let c = 0; c < out.length; c++) out[c][i] = v;
    }
    return true;
  }
}

registerProcessor('leo-pcm-player', LeoPcmPlayer);
