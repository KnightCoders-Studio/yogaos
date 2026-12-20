/**
 * The Web Audio graph of a voice session:
 *
 *   mic (getUserMedia, AEC / NS / AGC on) ─┬─> inputAnalyser                 (level meter, VAD)
 *                                          └─> leo-pcm-capture worklet ─> 0 gain ─> destination
 *   leo-pcm-player worklet ─> outputAnalyser ─> destination                  (Leo's voice)
 *
 * One AudioContext at the device rate, created by the controller INSIDE the user's tap (a context
 * created outside a gesture starts suspended on Safari / iOS). The worklets are served same-origin
 * from /voice/*.js (public/voice). `dispose()` stops the tracks and disconnects everything; the
 * context itself belongs to the controller.
 */
import { smoothLevel } from './vad';

export const WORKLET_BASE = '/voice/';
export const CAPTURE_PROCESSOR = 'leo-pcm-capture';
export const PLAYER_PROCESSOR = 'leo-pcm-player';

export class MicError extends Error {
  constructor(
    readonly code: 'mic_denied' | 'mic_unavailable' | 'unsupported' | 'insecure_context',
    message: string
  ) {
    super(message);
    this.name = 'MicError';
  }
}

export interface AudioGraphDeps {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  workletBase?: string;
}

export interface PlayerEvents {
  onStarted?: () => void;
  /** `final`: nothing was queued after the audio that just ran out (a stale drain says false). */
  onDrained?: (final: boolean) => void;
  onFlushed?: (id: number) => void;
}

const loadedModules = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();

function loadModule(ctx: BaseAudioContext, url: string): Promise<void> {
  let m = loadedModules.get(ctx);
  if (!m) {
    m = new Map();
    loadedModules.set(ctx, m);
  }
  let p = m.get(url);
  if (!p) {
    p = ctx.audioWorklet.addModule(url);
    m.set(url, p);
    p.catch(() => m?.delete(url));
  }
  return p;
}

export function micConstraints(deviceId: string | null): MediaStreamConstraints {
  return {
    audio: {
      // `true`, never `exact`: unsupported values must not throw OverconstrainedError
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
    video: false,
  };
}

export function micErrorFrom(err: unknown): MicError {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return new MicError('mic_denied', 'Microphone permission was denied. Allow the microphone for this site to talk to Leo.');
  }
  return new MicError('mic_unavailable', 'No working microphone was found.');
}

export class AudioGraph {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private captureNode: AudioWorkletNode | null = null;
  private captureSink: GainNode | null = null;
  private playerNode: AudioWorkletNode | null = null;
  private buf: Float32Array<ArrayBuffer> | null = null;
  private inLevel = 0;
  private outLevel = 0;
  private flushSeq = 0;
  private pushed = 0;
  private disposed = false;
  /** Output level source when there is no real playback signal (browser speechSynthesis). */
  simulatedOutput: (() => number) | null = null;

  constructor(
    readonly ctx: AudioContext | null,
    private readonly deps: AudioGraphDeps = {}
  ) {}

  private get base(): string {
    return this.deps.workletBase ?? WORKLET_BASE;
  }

  get hasMic(): boolean {
    return !!this.stream;
  }

  private async getStream(deviceId: string | null): Promise<MediaStream> {
    const gum =
      this.deps.getUserMedia ??
      (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia
        ? (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c)
        : null);
    if (!gum) throw new MicError('unsupported', 'This browser cannot use the microphone here (HTTPS is required).');
    try {
      return await gum(micConstraints(deviceId));
    } catch (err) {
      // the chosen device is gone: fall back to the default microphone
      if (deviceId && (err as { name?: string })?.name === 'OverconstrainedError') {
        try {
          return await gum(micConstraints(null));
        } catch (e2) {
          throw micErrorFrom(e2);
        }
      }
      throw micErrorFrom(err);
    }
  }

  /** Open the microphone (and its analyser). */
  async openMic(deviceId: string | null): Promise<void> {
    const stream = await this.getStream(deviceId);
    if (this.disposed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    if (!this.ctx) return;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 1024;
    this.source.connect(this.inputAnalyser);
  }

  /** Swap the microphone for another device, keeping the rest of the graph. */
  async switchMic(deviceId: string | null): Promise<void> {
    const stream = await this.getStream(deviceId);
    if (this.disposed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const old = this.stream;
    const oldSource = this.source;
    this.stream = stream;
    if (this.ctx) {
      this.source = this.ctx.createMediaStreamSource(stream);
      if (this.inputAnalyser) this.source.connect(this.inputAnalyser);
      if (this.captureNode) this.source.connect(this.captureNode);
    }
    try {
      oldSource?.disconnect();
    } catch {
      /* ignore */
    }
    old?.getTracks().forEach((t) => t.stop());
  }

  /** Stream 16 kHz PCM16 chunks from the microphone (needs `openMic` first). */
  async startCapture(onChunk: (pcm: ArrayBuffer, rmsValue: number) => void, chunkSamples = 320): Promise<void> {
    if (!this.ctx || !this.source) throw new MicError('unsupported', 'Audio capture is not available.');
    await loadModule(this.ctx, `${this.base}pcm-capture.js`);
    if (this.disposed) return;
    const node = new AudioWorkletNode(this.ctx, CAPTURE_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { targetRate: 16000, chunkSamples },
    });
    node.port.onmessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; pcm?: ArrayBuffer; rms?: number };
      if (d?.type === 'chunk' && d.pcm) onChunk(d.pcm, d.rms ?? 0);
    };
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.source.connect(node);
    node.connect(sink);
    sink.connect(this.ctx.destination);
    this.captureNode = node;
    this.captureSink = sink;
  }

  /** Create the 24 kHz playback worklet. */
  async startPlayer(events: PlayerEvents, sourceRate = 24000): Promise<void> {
    if (!this.ctx) throw new MicError('unsupported', 'Audio playback is not available.');
    await loadModule(this.ctx, `${this.base}pcm-player.js`);
    if (this.disposed) return;
    const node = new AudioWorkletNode(this.ctx, PLAYER_PROCESSOR, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { sourceRate },
    });
    node.port.onmessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; id?: number; pushes?: number };
      if (d?.type === 'started') events.onStarted?.();
      else if (d?.type === 'drained') events.onDrained?.((d.pushes ?? 0) >= this.pushed);
      else if (d?.type === 'flushed') events.onFlushed?.(d.id ?? 0);
    };
    this.outputAnalyser = this.ctx.createAnalyser();
    this.outputAnalyser.fftSize = 1024;
    node.connect(this.outputAnalyser);
    this.outputAnalyser.connect(this.ctx.destination);
    this.playerNode = node;
  }

  /** Queue Leo's audio (Float32 at the player's source rate). */
  play(samples: Float32Array): void {
    if (!this.playerNode || this.disposed || !samples.length) return;
    this.pushed++;
    this.playerNode.port.postMessage({ type: 'push', samples }, [samples.buffer]);
  }

  /** Drop all queued audio now; returns the flush id echoed by `onFlushed`. */
  flush(): number {
    const id = ++this.flushSeq;
    this.playerNode?.port.postMessage({ type: 'flush', id });
    return id;
  }

  private analyserRms(a: AnalyserNode | null): number {
    if (!a) return 0;
    if (!this.buf || this.buf.length !== a.fftSize) this.buf = new Float32Array(new ArrayBuffer(a.fftSize * 4));
    a.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    return Math.sqrt(sum / this.buf.length);
  }

  /** Raw RMS of the microphone right now (for the VAD). */
  inputRms(): number {
    return this.analyserRms(this.inputAnalyser);
  }

  /** Smoothed 0..1 levels of the real mic and the real playback signal. Cheap: one read each. */
  levels(): { input: number; output: number } {
    this.inLevel = smoothLevel(this.inLevel, this.analyserRms(this.inputAnalyser));
    const out = this.simulatedOutput ? this.simulatedOutput() : this.analyserRms(this.outputAnalyser);
    this.outLevel = smoothLevel(this.outLevel, out);
    return { input: this.inLevel, output: this.outLevel };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const nodes: Array<AudioNode | null> = [this.source, this.inputAnalyser, this.captureNode, this.captureSink, this.playerNode, this.outputAnalyser];
    for (const n of [this.captureNode, this.playerNode]) {
      try {
        n?.port.postMessage({ type: 'stop' });
        if (n) n.port.onmessage = null;
      } catch {
        /* ignore */
      }
    }
    for (const n of nodes) {
      try {
        n?.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.source = null;
    this.inputAnalyser = null;
    this.outputAnalyser = null;
    this.captureNode = null;
    this.captureSink = null;
    this.playerNode = null;
    this.simulatedOutput = null;
  }
}
