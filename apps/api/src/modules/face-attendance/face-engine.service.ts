import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { BadRequestException, Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { getEnv } from '@yogaos/config';
import { getLogger } from '@yogaos/logger';

export type ScanVerdict = { verdict: 'LIVE' | 'RETRY' | 'SPOOF' | 'NO_FACE'; reason?: string; vector?: number[] };
type Reply = { id?: string; ready?: boolean; ok?: boolean; userError?: string; error?: string } & Record<string, unknown>;
type Waiting = { resolve: (r: Reply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

const MAX_WAITING = 8;
const TIMEOUT_MS = 30_000;

/** Runs apps/api/face/face_worker.py, started on first use. Photos go through its stdin only and are never written to disk. */
@Injectable()
export class FaceEngineService implements OnModuleDestroy {
  /** Faces registered with another model cannot be compared, so this is stored with each face. */
  readonly modelId = 'adaface-ir50';
  private readonly logger = getLogger('FaceEngine');
  private worker: ChildProcess | null = null;
  private starting: Promise<void> | null = null;
  private readonly waiting = new Map<string, Waiting>();

  private paths() {
    getEnv(); // loads .env
    const api = process.cwd();
    const modelDir = path.resolve(process.env.FACE_MODEL_DIR || path.join(api, 'face-models'));
    const python = process.env.FACE_PYTHON_BIN || path.join(api, 'face-venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));
    return { python, modelDir, script: path.join(api, 'face', 'face_worker.py') };
  }

  /** False until `python face/setup.py` was run on this server. */
  installed() {
    const { python, modelDir } = this.paths();
    return fs.existsSync(path.join(modelDir, 'adaface_ir_50.onnx')) && (!!process.env.FACE_PYTHON_BIN || fs.existsSync(python));
  }

  onModuleDestroy() { this.stop(new Error('Shutting down')); }

  private stop(error: Error, child = this.worker) {
    child?.kill();
    if (child !== this.worker) return;
    this.worker = null;
    this.starting = null;
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.reject(error); }
    this.waiting.clear();
  }

  private start() {
    if (this.starting) return this.starting;
    if (!this.installed()) throw new ServiceUnavailableException('Face recognition is not set up on this server yet');
    const { python, modelDir, script } = this.paths();
    this.starting = new Promise<void>((resolve, reject) => {
      const child = spawn(python, ['-W', 'ignore', script], { env: { ...process.env, FACE_MODEL_DIR: modelDir, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
      this.worker = child;
      let errors = '';
      const failed = (detail: string) => {
        if (child === this.worker) this.logger.error({ detail: detail.slice(-1500) }, 'Face engine stopped');
        const error = new ServiceUnavailableException('Face recognition stopped. Try again.');
        reject(error);
        this.stop(error, child);
      };
      child.stderr!.on('data', (c) => { errors = (errors + String(c)).slice(-1500); });
      child.stdin!.on('error', () => undefined); // reported by 'exit'
      child.on('error', (e) => failed(e.message));
      child.on('exit', (code) => failed(`exit ${code}: ${errors}`));
      readline.createInterface({ input: child.stdout! }).on('line', (line) => {
        let reply: Reply;
        try { reply = JSON.parse(line) as Reply; } catch { return; }
        if (reply.ready) return resolve();
        const w = reply.id ? this.waiting.get(reply.id) : undefined;
        if (!w) return;
        this.waiting.delete(reply.id!);
        clearTimeout(w.timer);
        w.resolve(reply);
      });
    });
    return this.starting;
  }

  private async ask(request: Record<string, unknown>): Promise<Reply> {
    if (this.waiting.size >= MAX_WAITING) throw new ServiceUnavailableException('Face recognition is busy. Try again in a moment.');
    await this.start();
    const id = randomUUID();
    const reply = await new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => this.stop(new ServiceUnavailableException('Face recognition took too long. Try again.')), TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      this.worker!.stdin!.write(`${JSON.stringify({ id, ...request })}\n`);
    });
    if (reply.userError) throw new BadRequestException(reply.userError);
    if (!reply.ok) {
      this.logger.error({ detail: reply.error }, 'Face engine request failed');
      throw new ServiceUnavailableException('The photo could not be checked. Try again.');
    }
    return reply;
  }

  async enroll(frames: string[]): Promise<number[][]> { return (await this.ask({ op: 'enroll', frames })).vectors as number[][]; }
  async scan(frames: string[], timestamps: number[]): Promise<ScanVerdict> { return (await this.ask({ op: 'scan', frames, timestamps })) as unknown as ScanVerdict; }
}
