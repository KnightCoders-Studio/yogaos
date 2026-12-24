/* eslint-disable */
// Ported from Technova Leo: OpenAI-compatible chat completions over fetch (Groq, OpenAI, OpenRouter, Ollama, ...).
// OpenAI-compatible Chat Completions over plain fetch (Groq, OpenAI, OpenRouter, Gemini-compat, Mistral,
// DeepSeek, Together, Fireworks, Ollama, LM Studio, vLLM, or any "direct POST URL" speaking the same format).
// No SDK: streaming SSE + non-stream JSON, tool_call delta accumulation, <think> stripping, error mapping.
import { AiProviderError, redactSecrets, type ChatEvent, type NeutralMessage, type NeutralTool, type ResolvedProvider } from "./types.js";

/** Hard cap on bytes read from one upstream response (stream or JSON). */
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

/* ───────────── URLs + headers ───────────── */

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function chatUrl(p: Pick<ResolvedProvider, "baseUrl" | "endpointUrl">): string {
  if (p.endpointUrl) return p.endpointUrl;
  if (!p.baseUrl) throw new AiProviderError(400, "This AI model has no base URL or endpoint URL configured.", "not_configured");
  return trimSlash(p.baseUrl) + "/chat/completions";
}

/** GET {baseUrl}/models — or derived from a direct URL ending in /chat/completions. */
export function modelsUrl(p: Pick<ResolvedProvider, "baseUrl" | "endpointUrl">): string | null {
  if (p.baseUrl && !p.endpointUrl) return trimSlash(p.baseUrl) + "/models";
  const u = p.endpointUrl ?? "";
  const m = u.match(/^(.*)\/chat\/completions\/?(\?.*)?$/);
  return m ? m[1] + "/models" + (m[2] ?? "") : null;
}

export function authHeaders(p: Pick<ResolvedProvider, "apiKey" | "authHeader" | "extraHeaders">): Record<string, string> {
  const h: Record<string, string> = { ...(p.extraHeaders ?? {}) };
  if (p.apiKey) {
    const a = (p.authHeader || "bearer").trim();
    if (a.toLowerCase() === "bearer") h["Authorization"] = `Bearer ${p.apiKey}`;
    else if (a.toLowerCase() !== "none") h[a] = p.apiKey; // "x-api-key" or a custom header name
  }
  return h;
}

/* ───────────── tools ───────────── */

export type OpenAITool = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };
export const toOpenAITools = (tools: NeutralTool[]): OpenAITool[] =>
  tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));

/**
 * `extra` holds provider-specific fields sent with a tool call that must be echoed back unchanged in the next
 * request — e.g. Gemini 3's `extra_content.google.thought_signature` (without it Gemini rejects the follow-up with HTTP 400).
 */
export type ToolCall = { id: string; name: string; arguments: string; extra?: Record<string, unknown> };

/** Accumulates streamed tool_calls deltas (id/name/arguments fragments, possibly split across chunks, keyed by index). */
export class ToolCallAccumulator {
  private calls = new Map<number, ToolCall>();
  private last = -1;
  /** upstream index → our slot, when a server reuses one index for several calls (e.g. every call at index 0) */
  private remap = new Map<number, number>();
  private static VIRTUAL = 10_000;

  private nextSlot() {
    return Math.max(ToolCallAccumulator.VIRTUAL - 1, ...this.calls.keys()) + 1;
  }

  add(deltas: unknown) {
    if (!Array.isArray(deltas)) return;
    for (const raw of deltas) {
      const d = (raw ?? {}) as { index?: number; id?: string; function?: { name?: string; arguments?: unknown }; extra_content?: unknown };
      let idx: number;
      if (typeof d.index === "number") {
        idx = this.remap.get(d.index) ?? d.index;
        const slot = this.calls.get(idx);
        // a NEW call (different id) arriving on an index that already holds a named call → give it its own slot
        if (d.id && slot && slot.id && slot.id !== d.id && slot.name) {
          idx = [...this.calls.entries()].find(([, c]) => c.id === d.id)?.[0] ?? this.nextSlot();
          this.remap.set(d.index, idx);
        }
      } else if (d.id) idx = [...this.calls.entries()].find(([, c]) => c.id === d.id)?.[0] ?? this.calls.size; // providers that omit index
      else idx = this.last >= 0 ? this.last : 0;
      this.last = idx;
      const cur = this.calls.get(idx) ?? { id: "", name: "", arguments: "" };
      if (d.id && !cur.id) cur.id = d.id;
      const name = d.function?.name;
      if (name && cur.name !== name) cur.name = cur.name ? cur.name + name : name;
      const args = d.function?.arguments;
      if (typeof args === "string") cur.arguments += args;
      else if (args && typeof args === "object") cur.arguments += JSON.stringify(args); // some servers send objects
      if (d.extra_content && typeof d.extra_content === "object" && !Array.isArray(d.extra_content)) {
        const prev = cur.extra ?? {};
        for (const [k, v] of Object.entries(d.extra_content as Record<string, unknown>)) {
          const pv = prev[k];
          prev[k] = pv && typeof pv === "object" && v && typeof v === "object" ? { ...(pv as object), ...(v as object) } : v;
        }
        cur.extra = prev;
      }
      this.calls.set(idx, cur);
    }
  }

  list(): ToolCall[] {
    return [...this.calls.entries()].sort((a, b) => a[0] - b[0]).filter(([, c]) => c.name)
      .map(([i, c]) => ({ id: c.id || `call_${i}`, name: c.name, arguments: c.arguments, ...(c.extra ? { extra: c.extra } : {}) }));
  }
}

/** Defensive JSON parse of tool arguments: "" → {}, non-object/invalid → error. */
export function parseToolArgs(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, value: {} };
  try {
    const v = JSON.parse(s);
    if (v === null) return { ok: true, value: {} };
    if (typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "arguments must be a JSON object" };
    return { ok: true, value: v };
  } catch (e) {
    return { ok: false, error: `arguments are not valid JSON (${(e as Error).message.slice(0, 80)})` };
  }
}

/* ───────────── <think> stripping ───────────── */

const OPEN = "<think>";
const CLOSE = "</think>";
const partialSuffix = (s: string, tag: string) => {
  for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) if (tag.startsWith(s.slice(-k))) return k;
  return 0;
};

/** Leading text held back while it might still be an un-opened "reasoning…</think>" block. */
export const THINK_HOLDBACK_CHARS = 1500;

/**
 * Streaming filter that drops <think>…</think> blocks (also when tags are split across chunks) and leading blank space.
 * Many self-hosted reasoning models (DeepSeek-R1 distills, Qwen3 on vLLM/Ollama/LM Studio) put "<think>" into the
 * prompt template, so the output starts with the reasoning and only a lone "</think>" marks its end. To handle that,
 * the leading text is held back (up to THINK_HOLDBACK_CHARS) until a "</think>" or "<think>" shows up. If the
 * reasoning is longer than that, it has already been streamed when the lone "</think>" arrives: `takeRetract()` then
 * reports how many visible chars must be withdrawn (the caller sends a "retract" event to the UI).
 */
export class ThinkFilter {
  private buf = "";
  private inThink = false;
  private started = false;
  /** a lone leading "</think>" is only possible until any tag has been seen */
  private loneClosePossible = true;
  private emitted = 0;
  private retract = 0;

  constructor(private holdback = THINK_HOLDBACK_CHARS) {}

  push(s: string): string {
    this.buf += s;
    let out = "";
    for (;;) {
      if (this.inThink) {
        const i = this.buf.indexOf(CLOSE);
        if (i < 0) { this.buf = this.buf.slice(-(CLOSE.length - 1)); break; }
        this.buf = this.buf.slice(i + CLOSE.length);
        this.inThink = false;
        continue;
      }
      const iOpen = this.buf.indexOf(OPEN);
      if (this.loneClosePossible) {
        const iClose = this.buf.indexOf(CLOSE);
        if (iClose >= 0 && (iOpen < 0 || iClose < iOpen)) {
          // everything so far was reasoning without an opening tag → drop it (and withdraw what was already shown)
          this.loneClosePossible = false;
          this.buf = this.buf.slice(iClose + CLOSE.length);
          out = "";
          if (this.emitted) { this.retract += this.emitted; this.emitted = 0; }
          this.started = false;
          continue;
        }
      }
      if (iOpen >= 0) {
        this.loneClosePossible = false;
        out += this.buf.slice(0, iOpen); this.buf = this.buf.slice(iOpen + OPEN.length); this.inThink = true; continue;
      }
      // hold back the start of the answer while it may still turn out to be un-opened reasoning
      if (this.loneClosePossible && !this.started && out === "" && this.buf.length < this.holdback) break;
      const k = Math.max(partialSuffix(this.buf, OPEN), this.loneClosePossible ? partialSuffix(this.buf, CLOSE) : 0);
      out += this.buf.slice(0, this.buf.length - k);
      this.buf = this.buf.slice(this.buf.length - k);
      break;
    }
    return this.count(this.lead(out));
  }

  flush(): string {
    const r = this.inThink ? "" : this.buf;
    this.buf = "";
    return this.count(this.lead(r));
  }

  /** Visible chars to withdraw (already streamed text that turned out to be reasoning). Resets on read. */
  takeRetract(): number {
    const n = this.retract;
    this.retract = 0;
    return n;
  }

  private count(s: string) {
    this.emitted += s.length;
    return s;
  }

  private lead(s: string) {
    if (this.started) return s;
    const t = s.replace(/^\s+/, "");
    if (t) this.started = true;
    return t;
  }
}

/** Non-streaming variant (also drops an unopened leading "…</think>" some local models emit). */
export function stripThink(s: string): string {
  let t = s.replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
  const close = t.indexOf(CLOSE);
  if (close >= 0) t = t.slice(close + CLOSE.length);
  return t.trim();
}

/* ───────────── HTTP ───────────── */

function retryAfterSeconds(res: Response, msg: string): number | undefined {
  const h = res.headers.get("retry-after");
  if (h) {
    const n = Number(h);
    if (Number.isFinite(n) && n >= 0) return Math.ceil(n);
    const d = Date.parse(h);
    if (!Number.isNaN(d)) return Math.max(1, Math.ceil((d - Date.now()) / 1000));
  }
  const m = msg.match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)\s*s/i);
  if (m) return Math.ceil((Number(m[1] ?? 0) * 60) + Number(m[2]));
  return undefined;
}

function errorMessageOf(text: string): { message: string; code: string } {
  try {
    const j = JSON.parse(text) as { error?: unknown; message?: unknown; detail?: unknown };
    const e = j.error;
    if (e && typeof e === "object") {
      const o = e as { message?: unknown; code?: unknown; type?: unknown };
      return { message: String(o.message ?? ""), code: String(o.code ?? o.type ?? "") };
    }
    if (typeof e === "string") return { message: e, code: "" };
    if (typeof j.message === "string") return { message: j.message, code: "" };
    if (typeof j.detail === "string") return { message: j.detail, code: "" };
  } catch {}
  return { message: text.replace(/\s+/g, " ").slice(0, 300), code: "" };
}

/** Context-window overflow (checked before the tools heuristics: OpenAI's message mentions "functions"). */
const CONTEXT_LENGTH_RE = /context[_ ]length|maximum context|context window|reduce the length|too many tokens|prompt is too long|input is too long|exceeds? (the )?(model'?s? )?(max(imum)?|context)/i;
/** A server that rejects the tools/tool_choice parameters (not "the model called a tool badly"). */
const TOOLS_UNSUPPORTED_RE = /(does not|doesn'?t|do not) support (tools|tool[ _]?(calls?|calling|use)|function[ _]?calling|functions)|tools? (is|are) not supported|(tool|function)[ _]?calling (is )?not (supported|enabled|available)|tool[_ ]choice (requires|is not supported|not supported)|unsupported (parameter|field|argument)s?:? ?['"`]?(tools|tool_choice|functions)|(unrecognized|unknown|extra|unexpected) (request )?(argument|parameter|field|key)s?:? ?['"`]?(tools|tool_choice|functions)|enable-auto-tool-choice|tools? param(eter)? requires|"?(tools|tool_choice)"? (is|are) (not (allowed|permitted)|unsupported|invalid)/i;

/** Map an upstream HTTP error to a user-facing AiProviderError. Never includes the API key; upstream text goes to `detail` (admins only). */
export function mapHttpError(res: Response, text: string, ctx: { model: string; host: string; sentTools: boolean; apiKey?: string | null }): AiProviderError {
  const { message, code } = errorMessageOf(text);
  const detail = message ? redactSecrets(message, ctx.apiKey).slice(0, 300) : undefined;
  const err = (status: number, msg: string, c: AiProviderError["code"], ra?: number) => new AiProviderError(status, msg, c, ra, detail);
  const both = message + " " + code;
  const s = res.status;
  if (s === 401 || s === 403) return err(502, "API key invalid or not allowed for this model, check AI_API_KEY / GROQ_API_KEY on the API server.", "auth");
  if (s === 404) return err(502, `Model or URL not found, check the base URL/endpoint (${ctx.host}) and the model name "${ctx.model}".`, "not_found");
  if (s === 429 && !/context|too large|too long/i.test(both)) {
    const ra = retryAfterSeconds(res, message);
    return err(429, `The AI provider is rate-limiting requests (free tiers have low limits). Please try again${ra ? ` in ${ra}s` : " in a minute"}.`, "rate_limit", ra);
  }
  if (s === 413 || ((s === 400 || s === 422 || s === 429) && (/context_length_exceeded|request_too_large/i.test(code) || CONTEXT_LENGTH_RE.test(message)))) {
    return err(502, "The conversation is too long for this model's limits. Start a new chat or ask a narrower question.", "too_large");
  }
  if ((s === 400 || s === 422) && ctx.sentTools) {
    if (/tool_use_failed/i.test(code) || /failed to call a function|tool call validation failed/i.test(message)) return err(502, "The model produced an invalid tool call.", "tool_use_failed");
    if (TOOLS_UNSUPPORTED_RE.test(both)) return err(502, "This model/endpoint doesn't accept tool calling. Set AI_TOOL_MODE=context on the API server.", "tools_unsupported");
  }
  if (s >= 400 && s < 500) return err(502, `The AI provider rejected the request (HTTP ${s}).`, "bad_request");
  return err(503, `The AI provider had a temporary problem (HTTP ${s}). Please try again.`, "server");
}

/** Idle timeout that resets on every received chunk; also forwards the caller's abort (client disconnect). */
class Deadline {
  readonly ctrl = new AbortController();
  timedOut = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unlink: () => void = () => {};
  constructor(private ms: number, outer?: AbortSignal) {
    if (outer) {
      if (outer.aborted) this.ctrl.abort(outer.reason);
      const on = () => this.ctrl.abort(outer.reason);
      outer.addEventListener("abort", on, { once: true });
      this.unlink = () => outer.removeEventListener("abort", on);
    }
    this.touch();
  }
  touch() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timedOut = true; this.ctrl.abort(new Error("timeout")); }, this.ms);
  }
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.unlink();
  }
}

async function* readCapped(res: Response, dl: Deadline): AsyncGenerator<Uint8Array> {
  if (!res.body) return;
  const reader = res.body.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      dl.touch();
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw new AiProviderError(502, "The AI provider's response was too large.", "too_large");
      yield value;
    }
  } finally {
    reader.releaseLock?.();
  }
}

async function readText(res: Response, dl: Deadline, limit = MAX_RESPONSE_BYTES): Promise<string> {
  const dec = new TextDecoder();
  let s = "";
  for await (const chunk of readCapped(res, dl)) {
    s += dec.decode(chunk, { stream: true });
    if (s.length > limit) break;
  }
  return s + dec.decode();
}

/** Read a whole response body as text, aborting (too_large) once more than `limit` bytes arrived. */
export async function readLimited(res: Response, limit: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let total = 0;
  let s = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new AiProviderError(502, "The AI provider's response was too large.", "too_large");
      }
      s += dec.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock?.();
  }
  return s + dec.decode();
}

/** Parse an SSE byte stream into `data:` payloads (multi-line data joined, comments/event names ignored). */
export async function* sseData(chunks: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>): AsyncGenerator<string> {
  const dec = new TextDecoder();
  let buf = "";
  let data: string[] = [];
  const flushEvent = function* () {
    if (data.length) { const d = data.join("\n"); data = []; yield d; }
  };
  for await (const c of chunks) {
    buf += typeof c === "string" ? c : dec.decode(c, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, "");
      buf = buf.slice(nl + 1);
      if (line === "") { yield* flushEvent(); continue; }
      if (line.startsWith(":")) continue;
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
  }
  const rest = buf.replace(/\r$/, "");
  if (rest.startsWith("data:")) data.push(rest.slice(5).replace(/^ /, ""));
  yield* flushEvent();
}

export type TurnResult = { content: string; toolCalls: ToolCall[]; finishReason: string | null; streamed: boolean };

type Choice = {
  delta?: { content?: unknown; tool_calls?: unknown };
  message?: { content?: unknown; tool_calls?: unknown };
  finish_reason?: string | null;
};

const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : (p as { text?: string })?.text ?? "")).join("") : "";

/** Longest provider-requested wait we sit through automatically; beyond this the user gets the rate-limit message. */
const MAX_AUTO_WAIT_SEC = 30;
const MAX_RATE_RETRIES = 3;
const MAX_SERVER_RETRIES = 2;
const GEMINI_FALLBACK_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-flash-lite-latest"] as const;

/**
 * One chat-completions request, retried automatically on rate-limit (429) and transient 500/502/503 server spikes
 * (with Gemini Flash model fallback when the configured Gemini model returns 404/429/503).
 * Because transient HTTP errors arrive before any text is streamed, retrying never duplicates output.
 */
export async function chatTurn(
  p: ResolvedProvider,
  body: Record<string, unknown>,
  opts: { signal?: AbortSignal; onText?: (delta: string) => void; onRetract?: (chars: number) => void; onWait?: (seconds: number) => void } = {},
): Promise<TurnResult> {
  const fallbackChain =
    p.preset === "gemini"
      ? [p.model, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== p.model)]
      : [p.model];

  let lastErr: unknown;
  for (let mIdx = 0; mIdx < fallbackChain.length; mIdx++) {
    const model = fallbackChain[mIdx];
    const reqBody = model === body.model ? body : { ...body, model };
    const reqProvider = model === p.model ? p : { ...p, model };

    for (let attempt = 0; ; attempt++) {
      try {
        return await chatTurnOnce(reqProvider, reqBody, opts);
      } catch (e) {
        if (opts.signal?.aborted || !(e instanceof AiProviderError)) throw e;
        // A backup model that is gone must not hide why the first one failed.
        if (e.code !== "not_found" || !lastErr) lastErr = e;
        const hasNext = p.preset === "gemini" && mIdx < fallbackChain.length - 1;
        // Every Gemini model has its own limit, so the next one answers now instead of after a wait.
        if (hasNext && e.code === "rate_limit") break;

        if (e.code === "rate_limit" && attempt < MAX_RATE_RETRIES) {
          const wait = e.retryAfterSec ?? 5 * (attempt + 1);
          if (wait <= MAX_AUTO_WAIT_SEC) {
            opts.onWait?.(wait);
            await new Promise<void>((resolve, reject) => {
              const t = setTimeout(resolve, (wait + 0.5) * 1000);
              opts.signal?.addEventListener("abort", () => { clearTimeout(t); reject(e); }, { once: true });
            });
            continue;
          }
        }

        if (e.code === "server" && attempt < MAX_SERVER_RETRIES) {
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 1200 * (attempt + 1));
            opts.signal?.addEventListener("abort", () => { clearTimeout(t); reject(e); }, { once: true });
          });
          continue;
        }

        // For Gemini preset, try the next stable Flash model on 404 / 429 / 503 before surfacing an error
        const canTryNextGemini = hasNext && (e.code === "server" || e.code === "not_found");
        if (canTryNextGemini) break;
        throw lastErr;
      }
    }
  }
  throw lastErr;
}

/**
 * One chat-completions request. Streams visible text through onText (thinking stripped; separate
 * reasoning fields ignored) and returns the full visible text + accumulated tool calls.
 */
async function chatTurnOnce(
  p: ResolvedProvider,
  body: Record<string, unknown>,
  opts: { signal?: AbortSignal; onText?: (delta: string) => void; onRetract?: (chars: number) => void } = {},
): Promise<TurnResult> {
  const url = chatUrl(p);
  const host = (() => { try { return new URL(url).host; } catch { return url; } })();
  const dl = new Deadline(p.timeoutMs, opts.signal);
  const sentTools = Array.isArray(body.tools) && body.tools.length > 0;
  try {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: body.stream ? "text/event-stream, application/json" : "application/json", ...authHeaders(p) },
        body: JSON.stringify(body),
        signal: dl.ctrl.signal,
        redirect: "manual",
        cache: "no-store",
      });
    } catch (e) {
      throw fetchError(e, dl, opts.signal, host);
    }
    dl.touch();
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      throw new AiProviderError(502, `The AI endpoint redirected (HTTP ${res.status}). Use the final URL (check http vs https and trailing paths).`, "redirect", undefined, loc ? `redirect to ${loc.split(/[?#]/)[0].slice(0, 200)}` : undefined);
    }
    if (!res.ok) throw mapHttpError(res, await readText(res, dl, 64 * 1024).catch(() => ""), { model: p.model, host, sentTools, apiKey: p.apiKey });

    const filter = new ThinkFilter();
    const retract = () => {
      const n = filter.takeRetract();
      if (n) { visible = visible.slice(0, Math.max(0, visible.length - n)); opts.onRetract?.(n); }
    };
    const emit = (raw: string) => {
      const v = filter.push(raw);
      retract();
      if (v) { visible += v; opts.onText?.(v); }
    };
    let visible = "";
    const acc = new ToolCallAccumulator();
    let finishReason: string | null = null;

    const ct = res.headers.get("content-type") || "";
    const handleChunk = (j: { choices?: Choice[]; error?: unknown }) => {
      if (j.error) throw upstreamBodyError(j.error, p.apiKey);
      const ch = j.choices?.[0];
      if (!ch) return;
      const part = ch.delta ?? ch.message ?? {};
      const t = textOf(part.content);
      if (t) emit(t);
      if (part.tool_calls) acc.add(part.tool_calls);
      if (ch.finish_reason) finishReason = ch.finish_reason;
    };

    try {
      if (ct.includes("text/event-stream")) {
        for await (const data of sseData(readCapped(res, dl))) {
          if (data.trim() === "[DONE]") break;
          let j: { choices?: Choice[]; error?: unknown };
          try { j = JSON.parse(data); } catch { continue; }
          handleChunk(j);
        }
        const tail = filter.flush();
        if (tail) { visible += tail; opts.onText?.(tail); }
        return { content: visible.trim(), toolCalls: acc.list(), finishReason, streamed: true };
      }

      const text = await readText(res, dl);
      if (/^\s*data:/.test(text)) {
        // server streamed without the right content-type
        for await (const data of sseData([text])) {
          if (data.trim() === "[DONE]") break;
          try { handleChunk(JSON.parse(data)); } catch (e) { if (e instanceof AiProviderError) throw e; }
        }
        const tail = filter.flush();
        if (tail) { visible += tail; opts.onText?.(tail); }
        return { content: visible.trim(), toolCalls: acc.list(), finishReason, streamed: true };
      }
      let j: { choices?: Choice[]; error?: unknown };
      try { j = JSON.parse(text); } catch { throw new AiProviderError(502, "The AI endpoint didn't return JSON in OpenAI chat-completions format.", "bad_request"); }
      if (j.error) throw upstreamBodyError(j.error, p.apiKey);
      const ch = j.choices?.[0];
      if (!ch) throw new AiProviderError(502, "The AI endpoint's response has no choices, is it OpenAI chat-completions compatible?", "bad_request");
      const content = stripThink(textOf(ch.message?.content));
      if (content) opts.onText?.(content);
      acc.add(ch.message?.tool_calls);
      return { content, toolCalls: acc.list(), finishReason: ch.finish_reason ?? null, streamed: false };
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
      throw fetchError(e, dl, opts.signal, host);
    }
  } finally {
    dl.clear();
  }
}

function upstreamBodyError(err: unknown, apiKey?: string | null) {
  const o = (err && typeof err === "object" ? err : {}) as { message?: unknown; code?: unknown; type?: unknown };
  const m = typeof err === "string" ? err : String(o.message ?? "unknown error");
  const code = String(o.code ?? o.type ?? "");
  const detail = redactSecrets(m, apiKey).slice(0, 300);
  if (/tool_use_failed/i.test(code) || /failed to call a function|tool call validation failed/i.test(m)) {
    return new AiProviderError(502, "The model produced an invalid tool call.", "tool_use_failed", undefined, detail);
  }
  if (/context_length_exceeded/i.test(code) || CONTEXT_LENGTH_RE.test(m)) {
    return new AiProviderError(502, "The conversation is too long for this model's limits. Start a new chat or ask a narrower question.", "too_large", undefined, detail);
  }
  return new AiProviderError(502, "The AI provider returned an error while answering. Please try again.", "bad_request", undefined, detail);
}

function fetchError(e: unknown, dl: Deadline, outer: AbortSignal | undefined, host: string) {
  if (outer?.aborted) return e; // client went away — caller ignores it
  if (dl.timedOut) return new AiProviderError(504, "The AI provider didn't respond in time. Try again, or raise AI_TIMEOUT_MS on the API server.", "timeout");
  const cause = (e as { cause?: { code?: string } })?.cause?.code ?? "";
  return new AiProviderError(503, `Couldn't reach the AI provider at ${host}${cause ? ` (${cause})` : ""}. Check the URL, inside Docker, "localhost" is the container itself; use host.docker.internal or the server's IP.`, "network");
}

/* ───────────── request body ───────────── */

/** Merge extraBody (a null value removes a default key, e.g. {"max_tokens": null, "max_completion_tokens": 4096}). */
export function buildBody(p: ResolvedProvider, messages: unknown[], tools: NeutralTool[] | null, over: { maxTokens?: number; stream?: boolean } = {}) {
  const body: Record<string, unknown> = {
    model: p.model,
    messages,
    max_tokens: over.maxTokens ?? p.maxTokens,
    stream: over.stream ?? p.stream,
  };
  if (p.temperature != null) body.temperature = p.temperature;
  if (tools?.length) body.tools = toOpenAITools(tools);
  for (const [k, v] of Object.entries(p.extraBody ?? {})) {
    if (["model", "messages", "tools", "stream"].includes(k)) continue;
    if (v === null) delete body[k];
    else body[k] = v;
  }
  return body;
}

/* ───────────── agentic loop ───────────── */

export type ExecTool = (call: { id: string; name: string; args?: unknown; argError?: string }) => Promise<string>;

/** Budget for the gathered tool results replayed in a final tools-free answer. */
const FINAL_RESULTS_CHARS = 40_000;

const SCHEMA_NOTE = "Your previous tool call was rejected because its arguments did not match the tool's JSON schema. "
  + "Call tools only with arguments that match the schema exactly: omit optional fields instead of sending null, and use only the allowed enum values.";

/**
 * Messages for one last completion WITHOUT tools: the original conversation plus the tool results gathered so far as
 * plain text. Works on every OpenAI-compatible server (no tool_calls / role:"tool" messages left in the history).
 */
export function finalAnswerMessages(msgs: Record<string, unknown>[], firstToolIdx: number): Record<string, unknown>[] {
  const head = msgs.slice(0, firstToolIdx);
  const names = new Map<string, string>();
  const results: string[] = [];
  for (const m of msgs.slice(firstToolIdx)) {
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      for (const c of m.tool_calls as { id: string; function: { name: string; arguments: string } }[]) names.set(c.id, `${c.function.name}(${c.function.arguments})`);
    } else if (m.role === "tool") {
      results.push(`### ${names.get(String(m.tool_call_id)) ?? "lookup"}\n${String(m.content)}`);
    }
  }
  // keep the most recent results within budget
  const kept: string[] = [];
  let used = 0;
  for (const r of results.reverse()) {
    if (used + r.length > FINAL_RESULTS_CHARS) { if (!kept.length) kept.push(r.slice(0, FINAL_RESULTS_CHARS) + " …(truncated)"); break; }
    kept.unshift(r);
    used += r.length;
  }
  return [
    ...head,
    {
      role: "user",
      content: `<tool_results>\n${kept.join("\n\n") || "(no results)"}\n</tool_results>\n\n`
        + "These are the results of the data lookups made for my question above. No more lookups are possible. "
        + "Answer my question now using ONLY these results; if something is missing, say so briefly.",
    },
  ];
}

/**
 * OpenAI-compatible tool loop: stream text, accumulate tool calls, run them (via execTool),
 * append the assistant message with tool_calls + one role:"tool" message per call, repeat.
 * - A Groq-style "tool_use_failed" (schema-invalid call rejected by the server) is retried once with a schema note;
 *   if it fails again after tools already ran, the model answers from the results it has (no tools).
 * - After `maxIterations` rounds of tool calls, one final tools-free request turns the gathered results into an answer.
 */
export async function openaiToolLoop(
  p: ResolvedProvider,
  o: { system: string; messages: NeutralMessage[]; tools: NeutralTool[] | null; emit: (e: ChatEvent) => void; execTool?: ExecTool; signal?: AbortSignal; maxIterations?: number },
): Promise<{ stopReason: string | null; text: string }> {
  const msgs: Record<string, unknown>[] = [{ role: "system", content: o.system }, ...o.messages.map((m) => ({ role: m.role, content: m.content }))];
  const firstToolIdx = msgs.length;
  const max = o.maxIterations ?? 8;
  let stopReason: string | null = null;
  let text = "";
  let ranTools = false;
  const onText = (d: string) => { text += d; o.emit({ type: "text", delta: d }); };
  const onRetract = (n: number) => { text = text.slice(0, Math.max(0, text.length - n)); o.emit({ type: "retract", chars: n }); };
  const turn = (messages: Record<string, unknown>[], tools: NeutralTool[] | null) =>
    chatTurn(p, buildBody(p, messages, tools), {
      signal: o.signal, onText, onRetract,
      onWait: (s) => o.emit({ type: "notice", message: `The AI provider's free-tier limit was reached, waiting ${s}s and retrying automatically…` }),
    });

  const finalAnswer = async (why: "cap" | "tool_error") => {
    o.emit({
      type: "notice",
      message: why === "cap"
        ? "I stopped after several lookups and answered from the data gathered so far. Ask a more specific question if the answer looks incomplete."
        : "The model kept producing invalid lookups, so this answer uses only the data gathered so far.",
    });
    const r = await turn(finalAnswerMessages(msgs, firstToolIdx), null);
    stopReason = r.finishReason;
    if (r.finishReason === "length") o.emit({ type: "notice", message: "The answer was cut off because it reached the model's token limit. Ask a narrower question, or raise AI_MAX_TOKENS on the API server." });
  };

  for (let iter = 0; iter < max; iter++) {
    let r: TurnResult;
    try {
      r = await turn(msgs, o.tools);
    } catch (e) {
      if (!(e instanceof AiProviderError) || e.code !== "tool_use_failed" || !o.tools?.length || o.signal?.aborted) throw e;
      try {
        r = await turn([...msgs, { role: "system", content: SCHEMA_NOTE }], o.tools); // one retry
      } catch (e2) {
        if (e2 instanceof AiProviderError && e2.code === "tool_use_failed" && ranTools && !o.signal?.aborted) {
          await finalAnswer("tool_error");
          return { stopReason, text };
        }
        throw e2;
      }
    }
    stopReason = r.finishReason;
    if (r.toolCalls.length && o.execTool && o.tools?.length) {
      const parsed = r.toolCalls.map((c) => ({ c, a: parseToolArgs(c.arguments) }));
      msgs.push({
        role: "assistant",
        content: r.content || null,
        tool_calls: parsed.map(({ c, a }) => ({
          id: c.id, type: "function", function: { name: c.name, arguments: a.ok ? (c.arguments.trim() || "{}") : "{}" },
          ...(c.extra ? { extra_content: c.extra } : {}), // echo provider data (Gemini thought signatures)
        })),
      });
      for (const { c, a } of parsed) {
        const content = await o.execTool(a.ok ? { id: c.id, name: c.name, args: a.value } : { id: c.id, name: c.name, argError: a.error });
        msgs.push({ role: "tool", tool_call_id: c.id, content });
      }
      ranTools = true;
      stopReason = "tool_calls";
      if (iter === max - 1) await finalAnswer("cap");
      continue;
    }
    if (r.finishReason === "length") o.emit({ type: "notice", message: "The answer was cut off because it reached the model's token limit. Ask a narrower question, or raise AI_MAX_TOKENS on the API server." });
    else if (r.finishReason === "content_filter") o.emit({ type: "notice", message: "The AI provider's content filter blocked part of this answer. Try rephrasing the question." });
    else if (!r.content && !text) o.emit({ type: "notice", message: "The model returned an empty answer. Try again or rephrase the question." });
    break;
  }
  return { stopReason, text };
}
