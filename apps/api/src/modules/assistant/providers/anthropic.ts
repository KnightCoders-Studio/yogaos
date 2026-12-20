// Native Anthropic (Claude) Messages API over fetch with streaming and tool use.
// Same loop contract as openaiToolLoop (ported from Technova Leo, without the SDK dependency).
import { AiProviderError, redactSecrets, type ChatEvent, type NeutralMessage, type NeutralTool, type ResolvedProvider } from './types.js';
import { MAX_RESPONSE_BYTES, sseData, type ExecTool } from './openai.js';

const ANTHROPIC_VERSION = '2023-06-01';

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };
type Msg = { role: 'user' | 'assistant'; content: string | ContentBlock[] };

function headers(p: ResolvedProvider): Record<string, string> {
  if (!p.apiKey) throw new AiProviderError(503, 'No API key is set for Claude.', 'not_configured');
  const h: Record<string, string> = { 'content-type': 'application/json', 'anthropic-version': ANTHROPIC_VERSION, accept: 'text/event-stream', ...(p.extraHeaders ?? {}) };
  if ((p.authHeader || '').toLowerCase() === 'bearer') h.authorization = `Bearer ${p.apiKey}`;
  else h['x-api-key'] = p.apiKey;
  return h;
}

function mapError(status: number, text: string, apiKey: string | null): AiProviderError {
  let message = '';
  try {
    message = String((JSON.parse(text) as { error?: { message?: string } }).error?.message ?? '');
  } catch {
    message = text.slice(0, 300);
  }
  const detail = redactSecrets(message, apiKey).slice(0, 300);
  if (status === 401 || status === 403) return new AiProviderError(502, 'The Claude API key was rejected. Check ANTHROPIC_API_KEY on the API server.', 'auth', undefined, detail);
  if (status === 404) return new AiProviderError(502, 'Claude model not found. Check AI_MODEL.', 'not_found', undefined, detail);
  if (status === 429) return new AiProviderError(429, 'The AI service is rate-limited right now. Please try again in a minute.', 'rate_limit', undefined, detail);
  if (status === 529 || status >= 500) return new AiProviderError(503, 'The AI service is busy. Please try again shortly.', 'server', undefined, detail);
  if (/prompt is too long|too many tokens/i.test(message)) return new AiProviderError(502, 'The conversation is too long. Start a new chat.', 'too_large', undefined, detail);
  return new AiProviderError(502, 'The AI request was rejected. Try rephrasing or starting a new chat.', 'bad_request', undefined, detail);
}

/** One streamed Messages API call. Returns the assistant content blocks and stop reason. */
async function messagesTurn(
  p: ResolvedProvider,
  body: Record<string, unknown>,
  o: { signal?: AbortSignal; onText: (d: string) => void }
): Promise<{ content: ContentBlock[]; stopReason: string | null }> {
  const url = `${(p.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), p.timeoutMs);
  const onAbort = () => ctrl.abort(o.signal?.reason);
  o.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers: headers(p), body: JSON.stringify({ ...body, stream: true }), signal: ctrl.signal });
    } catch (e) {
      if (o.signal?.aborted) throw e;
      if (ctrl.signal.aborted) throw new AiProviderError(504, "The AI service didn't respond in time. Please try again.", 'timeout');
      throw new AiProviderError(503, "Couldn't reach the AI service.", 'network');
    }
    if (!res.ok) throw mapError(res.status, await res.text().catch(() => ''), p.apiKey);
    const blocks: (ContentBlock & { _json?: string })[] = [];
    let stopReason: string | null = null;
    let total = 0;
    const chunks = (async function* () {
      const reader = res.body!.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) throw new AiProviderError(502, "The AI service's response was too large.", 'too_large');
        yield value;
      }
    })();
    for await (const data of sseData(chunks)) {
      let ev: Record<string, any>;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev.type === 'content_block_start') {
        const b = ev.content_block ?? {};
        blocks[ev.index] = b.type === 'tool_use' ? { type: 'tool_use', id: b.id, name: b.name, input: {}, _json: '' } : { type: 'text', text: '' };
      } else if (ev.type === 'content_block_delta') {
        const b = blocks[ev.index];
        if (ev.delta?.type === 'text_delta' && b?.type === 'text') {
          b.text += ev.delta.text;
          o.onText(ev.delta.text);
        } else if (ev.delta?.type === 'input_json_delta' && b?.type === 'tool_use') {
          b._json = (b._json ?? '') + ev.delta.partial_json;
        }
      } else if (ev.type === 'message_delta') {
        stopReason = ev.delta?.stop_reason ?? stopReason;
      } else if (ev.type === 'error') {
        throw new AiProviderError(503, 'The AI service had a problem while answering. Please try again.', 'server', undefined, redactSecrets(String(ev.error?.message ?? ''), p.apiKey));
      }
    }
    const content: ContentBlock[] = blocks.filter(Boolean).map((b) => {
      if (b.type === 'tool_use') {
        let input: unknown = {};
        try {
          input = b._json ? JSON.parse(b._json) : {};
        } catch {
          input = {};
        }
        return { type: 'tool_use', id: b.id, name: b.name, input };
      }
      return b as ContentBlock;
    });
    return { content, stopReason };
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener('abort', onAbort);
  }
}

export async function anthropicToolLoop(
  p: ResolvedProvider,
  o: { system: string; messages: NeutralMessage[]; contextBlock?: string; tools: NeutralTool[] | null; emit: (e: ChatEvent) => void; execTool?: ExecTool; signal?: AbortSignal; maxIterations?: number }
): Promise<{ stopReason: string | null; text: string }> {
  const messages: Msg[] = o.messages.map((m, i) =>
    i === 0 && o.contextBlock ? { role: 'user', content: [{ type: 'text', text: o.contextBlock }, { type: 'text', text: m.content }] } : { role: m.role, content: m.content }
  );
  const tools = o.tools?.length ? o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) : undefined;
  const max = o.maxIterations ?? 8;
  let stopReason: string | null = null;
  let text = '';
  for (let iter = 0; iter <= max; iter++) {
    const final = iter === max;
    if (final && !(tools && messages.at(-1)?.role === 'user' && Array.isArray(messages.at(-1)?.content))) break;
    if (final) o.emit({ type: 'notice', message: 'I stopped after several lookups and answered from the data gathered so far.' });
    const r = await messagesTurn(
      p,
      {
        model: p.model,
        max_tokens: p.maxTokens,
        system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }],
        ...(tools ? { tools } : {}),
        ...(final ? { tool_choice: { type: 'none' } } : {}),
        messages,
        ...(p.temperature != null ? { temperature: p.temperature } : {}),
      },
      {
        signal: o.signal,
        onText: (d) => {
          text += d;
          o.emit({ type: 'text', delta: d });
        },
      }
    );
    stopReason = r.stopReason;
    if (r.stopReason === 'refusal') {
      o.emit({ type: 'notice', message: "I can't help with that request. Ask about students, classes, bookings, enquiries or fees." });
      break;
    }
    if (r.stopReason === 'pause_turn') {
      messages.push({ role: 'assistant', content: r.content });
      continue;
    }
    if (r.stopReason === 'max_tokens') {
      o.emit({ type: 'notice', message: 'The answer was cut off because it got too long. Ask a narrower question.' });
      break;
    }
    if (final || r.stopReason !== 'tool_use' || !o.execTool) break;
    const calls = r.content.filter((b): b is Extract<ContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (!calls.length) break;
    messages.push({ role: 'assistant', content: r.content });
    const results: ContentBlock[] = [];
    for (const call of calls) {
      const content = await o.execTool({ id: call.id, name: call.name, args: call.input });
      results.push({ type: 'tool_result', tool_use_id: call.id, content, ...(content.startsWith('Error:') ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
  }
  return { stopReason, text };
}
