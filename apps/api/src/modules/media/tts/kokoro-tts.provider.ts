import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { getEnv } from '@yogaos/config';
import { ChildProcessWithoutNullStreams, spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import * as readline from 'node:readline';
import { TtsVoiceOption } from '@yogaos/contracts';
import { TtsProvider, TtsSynthesisRequest, TtsSynthesisResult } from './tts-provider.interface.js';

const execFileAsync = promisify(execFile);

/**
 * Curated commercially-licensed voices from hexgrad/Kokoro-82M (Apache-2.0)
 * executed via kokoro-onnx (MIT).
 */
export const KOKORO_VERIFIED_VOICES: TtsVoiceOption[] = [
  {
    id: 'af_bella',
    label: 'Bella (English US · Warm Female)',
    language: 'en-us',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
    notes: 'Calm instructional tone; strong clarity on English + Sanskrit yoga terms.',
  },
  {
    id: 'af_sarah',
    label: 'Sarah (English US · Soft Female)',
    language: 'en-us',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'am_michael',
    label: 'Michael (English US · Calm Male)',
    language: 'en-us',
    gender: 'MALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'bf_emma',
    label: 'Emma (English UK · Clear Female)',
    language: 'en-gb',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'bm_george',
    label: 'George (English UK · Grounded Male)',
    language: 'en-gb',
    gender: 'MALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'hf_alpha',
    label: 'Alpha (Hindi · Female)',
    language: 'hi',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
    notes: 'Best clarity with Devanagari Hindi text.',
  },
  {
    id: 'hf_beta',
    label: 'Beta (Hindi · Female 2)',
    language: 'hi',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'hm_omega',
    label: 'Omega (Hindi · Male)',
    language: 'hi',
    gender: 'MALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'hm_psi',
    label: 'Psi (Hindi · Male 2)',
    language: 'hi',
    gender: 'MALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
  },
  {
    id: 'hf_alpha',
    label: 'Hinglish Dual (Bella EN + Alpha HI)',
    language: 'hinglish',
    gender: 'FEMALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
    notes: 'Stitches English/Latin segments (Bella) with Devanagari Hindi segments (Alpha).',
  },
  {
    id: 'hm_omega',
    label: 'Hinglish Dual (Michael EN + Omega HI)',
    language: 'hinglish',
    gender: 'MALE',
    provider: 'kokoro-onnx',
    license: 'Apache-2.0',
    notes: 'Stitches English/Latin segments (Michael) with Devanagari Hindi segments (Omega).',
  },
];

@Injectable()
export class KokoroTtsProvider implements TtsProvider, OnModuleDestroy {
  readonly providerId = 'kokoro-onnx';

  private worker: ChildProcessWithoutNullStreams | null = null;
  private startupPromise: Promise<void> | null = null;
  private pending = new Map<
    string,
    { resolve: (val: any) => void; reject: (err: Error) => void }
  >();
  private queue: Promise<void> = Promise.resolve();

  listVoices(): TtsVoiceOption[] {
    return KOKORO_VERIFIED_VOICES;
  }

  onModuleDestroy() {
    this.killWorker();
  }

  private killWorker() {
    if (this.worker) {
      this.worker.kill();
      this.worker = null;
    }
    this.startupPromise = null;
    for (const entry of this.pending.values()) {
      entry.reject(new Error('TTS worker shut down'));
    }
    this.pending.clear();
  }

  private resolveWorkerPaths(): { pythonBin: string; scriptPath: string; modelDir: string } {
    getEnv();
    const scriptPath = path.resolve(process.cwd(), 'tts', 'kokoro_worker.py');
    const modelDir =
      process.env.TTS_MODEL_DIR || path.resolve(process.cwd(), 'tts-models');
    const venvWin = path.resolve(process.cwd(), 'tts-venv', 'Scripts', 'python.exe');
    const venvUnix = path.resolve(process.cwd(), 'tts-venv', 'bin', 'python');
    const pythonBin =
      process.env.TTS_PYTHON_BIN ||
      (fs.existsSync(venvWin)
        ? venvWin
        : fs.existsSync(venvUnix)
          ? venvUnix
          : process.platform === 'win32'
            ? 'python'
            : 'python3');

    if (!fs.existsSync(scriptPath)) {
      throw new ServiceUnavailableException(
        `TTS worker script missing at ${scriptPath}`
      );
    }
    const int8Path = path.join(modelDir, 'kokoro-v1.0.int8.onnx');
    const fp32Path = path.join(modelDir, 'kokoro-v1.0.onnx');
    const voicesPath = path.join(modelDir, 'voices-v1.0.bin');
    if ((!fs.existsSync(int8Path) && !fs.existsSync(fp32Path)) || !fs.existsSync(voicesPath)) {
      throw new ServiceUnavailableException(
        `Kokoro TTS model weights not found in '${modelDir}'. Configure TTS_MODEL_DIR with kokoro-v1.0.int8.onnx and voices-v1.0.bin.`
      );
    }
    return { pythonBin, scriptPath, modelDir };
  }

  private async ensureWorkerReady(): Promise<void> {
    if (this.worker && !this.worker.killed && this.startupPromise) {
      return this.startupPromise;
    }

    const { pythonBin, scriptPath, modelDir } = this.resolveWorkerPaths();
    this.startupPromise = new Promise<void>((resolve, reject) => {
      const child = spawn(pythonBin, [scriptPath], {
        env: { ...process.env, TTS_MODEL_DIR: modelDir, PYTHONIOENCODING: 'utf-8' },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.worker = child;

      let readyResolved = false;
      let stderrTail = '';

      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        try {
          const msg = JSON.parse(line);
          if (msg.ready) {
            readyResolved = true;
            resolve();
            return;
          }
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id)!;
            this.pending.delete(msg.id);
            if (msg.ok) p.resolve(msg);
            else p.reject(new Error(msg.error || 'TTS synthesis failed'));
          }
        } catch {
          // Ignore non-JSON diagnostic output
        }
      });

      child.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString()).slice(-1500);
      });

      child.on('exit', (code) => {
        this.worker = null;
        this.startupPromise = null;
        const err = new ServiceUnavailableException(
          `TTS worker exited (code ${code}): ${stderrTail || 'check Python kokoro-onnx installation'}`
        );
        if (!readyResolved) reject(err);
        for (const entry of this.pending.values()) entry.reject(err);
        this.pending.clear();
      });

      child.on('error', (err) => {
        this.worker = null;
        this.startupPromise = null;
        const wrapped = new ServiceUnavailableException(
          `Unable to start TTS runtime (${pythonBin}): ${err.message}`
        );
        if (!readyResolved) reject(wrapped);
      });
    });

    return this.startupPromise;
  }

  private async tryEncodeMp3(wavBuffer: Buffer): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg' | 'audio/wav'; extension: '.mp3' | '.wav' }> {
    const tmpId = crypto.randomUUID();
    const tmpWav = path.join(os.tmpdir(), `yogaos-tts-${tmpId}.wav`);
    const tmpMp3 = path.join(os.tmpdir(), `yogaos-tts-${tmpId}.mp3`);
    try {
      fs.writeFileSync(tmpWav, wavBuffer);
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', tmpWav, '-codec:a', 'libmp3lame', '-b:a', '96k', tmpMp3],
        { timeout: 15000 }
      );
      const mp3Buffer = fs.readFileSync(tmpMp3);
      if (mp3Buffer.length > 0) {
        return { buffer: mp3Buffer, mimeType: 'audio/mpeg', extension: '.mp3' };
      }
    } catch {
      // Fallback cleanly to WAV if ffmpeg is unavailable
    } finally {
      fs.rmSync(tmpWav, { force: true });
      fs.rmSync(tmpMp3, { force: true });
    }
    return { buffer: wavBuffer, mimeType: 'audio/wav', extension: '.wav' };
  }

  async synthesize(request: TtsSynthesisRequest): Promise<TtsSynthesisResult> {
    if (process.env.TTS_SERVICE_URL) {
      return this.synthesizeViaHttp(request);
    }

    const run = async (): Promise<TtsSynthesisResult> => {
      await this.ensureWorkerReady();
      const id = crypto.randomUUID();

      const resp = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new ServiceUnavailableException('TTS generation timed out'));
        }, 60000);

        this.pending.set(id, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });

        this.worker!.stdin.write(
          JSON.stringify({
            id,
            text: request.text,
            language: request.language,
            voiceId: request.voiceId,
            speed: request.speed,
          }) + '\n'
        );
      });

      const wavBuffer = Buffer.from(resp.audioBase64, 'base64');
      const encoded = await this.tryEncodeMp3(wavBuffer);
      return {
        buffer: encoded.buffer,
        mimeType: encoded.mimeType,
        extension: encoded.extension,
        durationMs: resp.durationMs,
        provider: this.providerId,
      };
    };

    const queued = this.queue.then(run, run);
    this.queue = queued.then(() => undefined, () => undefined);
    return queued;
  }

  private async synthesizeViaHttp(request: TtsSynthesisRequest): Promise<TtsSynthesisResult> {
    const endpoint = `${process.env.TTS_SERVICE_URL!.replace(/\/$/, '')}/synthesize`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      throw new ServiceUnavailableException(`External TTS service error (${res.status}): ${msg}`);
    }
    const body = (await res.json()) as {
      audioBase64: string;
      durationMs: number;
      mimeType?: string;
    };
    const wavBuffer = Buffer.from(body.audioBase64, 'base64');
    const encoded = await this.tryEncodeMp3(wavBuffer);
    return {
      buffer: encoded.buffer,
      mimeType: encoded.mimeType,
      extension: encoded.extension,
      durationMs: body.durationMs,
      provider: this.providerId,
    };
  }
}
