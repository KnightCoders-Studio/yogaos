import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatTurn } from '../src/modules/assistant/providers/openai.js';

const provider = { kind: 'openai', preset: 'gemini', label: 'Gemini', model: 'gemini-main', baseUrl: 'https://ai.example.test/v1', apiKey: 'test', authHeader: 'bearer', timeoutMs: 5000 } as any;
const answer = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
const fail = (status: number) => new Response(JSON.stringify({ error: { message: 'no' } }), { status, headers: { 'content-type': 'application/json' } });

describe('Leo switches Gemini models', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const run = async (reply: (model: string) => Response) => {
    const asked: string[] = [], waits: number[] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init: any) => { const m = JSON.parse(init.body).model; asked.push(m); return reply(m); });
    const result = await chatTurn(provider, { model: provider.model, messages: [] }, { onWait: (s) => waits.push(s), signal: AbortSignal.timeout(1500) }).catch((e) => e);
    return { asked, waits, result };
  };

  it('answers from the next model at once when the limit is reached', async () => {
    const r = await run((m) => (m === 'gemini-main' ? fail(429) : answer('hello')));
    expect(r.result.content).toBe('hello');
    expect(r.asked).toHaveLength(2);
    expect(r.waits).toEqual([]);
  });

  it('reports the limit, not a backup model that no longer exists', async () => {
    const r = await run((m) => (m === 'gemini-main' ? fail(429) : fail(404)));
    expect(r.result).toMatchObject({ code: 'rate_limit' });
    expect(new Set(r.asked).size).toBeGreaterThan(2);
  });
});
