// Provider-neutral types for Assistant Leo (ported from Technova Leo).
import type { LeoAction } from '@yogaos/contracts';

export type ProviderKind = 'openai' | 'anthropic';
/** auto: tools, fall back to a data snapshot if the model rejects tools | native | context (snapshot only) */
export type ToolMode = 'auto' | 'native' | 'context';
/** "bearer" | "x-api-key" | "none" | a custom header name */
export type AuthHeader = string;

/** A provider ready to call (key in server memory only). */
export type ResolvedProvider = {
  id: string;
  label: string;
  kind: ProviderKind;
  preset: string;
  baseUrl?: string | null;
  endpointUrl?: string | null;
  model: string;
  apiKey: string | null;
  authHeader: AuthHeader;
  extraHeaders?: Record<string, string> | null;
  toolMode: ToolMode;
  stream: boolean;
  maxTokens: number;
  temperature?: number | null;
  timeoutMs: number;
  extraBody?: Record<string, unknown> | null;
  source: 'env';
};

/** Neutral tool definition (JSON Schema parameters). */
export type NeutralTool = { name: string; description: string; parameters: Record<string, unknown> };

/** Neutral chat turn: plain text only (tool turns live inside each provider loop). */
export type NeutralMessage = { role: 'user' | 'assistant'; content: string };

export type ChatEvent =
  | { type: 'text'; delta: string }
  /** withdraw the last `chars` streamed chars (they turned out to be model reasoning or a copied app note) */
  | { type: 'retract'; chars: number }
  | { type: 'tool'; name: string; label: string; ok?: boolean }
  | { type: 'notice'; message: string }
  /** a confirmation card, a page to open, or quick-reply chips */
  | { type: 'action'; action: LeoAction }
  | { type: 'done'; tools: string[]; stopReason: string | null }
  | { type: 'error'; message: string };

/** User-facing provider error. `status` is what our API returns; `code` drives fallbacks. */
export class AiProviderError extends Error {
  constructor(
    public status: number,
    message: string,
    public code:
      | 'auth'
      | 'not_found'
      | 'rate_limit'
      | 'bad_request'
      | 'tools_unsupported'
      | 'tool_use_failed'
      | 'timeout'
      | 'network'
      | 'server'
      | 'too_large'
      | 'redirect'
      | 'empty'
      | 'not_configured'
      | 'other' = 'other',
    public retryAfterSec?: number,
    /** Upstream error text (secrets redacted). Logged, never shown in chat. */
    public detail?: string
  ) {
    super(message);
  }
}

/** Remove anything that looks like a key/token from upstream error text. */
export function redactSecrets(s: string, known?: string | null): string {
  let t = s;
  if (known && known.length >= 4) t = t.split(known).join('[redacted]');
  return t
    .replace(/\b(Bearer|Basic)\s+[^\s"',;]+/gi, '$1 [redacted]')
    .replace(/\b(sk|gsk|pk|rk|xai)[-_][A-Za-z0-9_\-*.]{6,}/gi, '[redacted]')
    .replace(/\bAIza[A-Za-z0-9_-]{12,}/g, '[redacted]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]');
}
