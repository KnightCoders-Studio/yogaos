// Which AI service Leo uses, from API server environment variables (ported from Technova's env fallback).
//
//   GROQ_API_KEY alone                        -> Groq, openai/gpt-oss-120b (free tier)        [default]
//   ANTHROPIC_API_KEY alone                   -> Claude (native Anthropic API)
//   AI_PROVIDER=<preset> + AI_API_KEY (+ AI_MODEL / AI_BASE_URL / AI_ENDPOINT_URL)
//     presets: groq, openai, openrouter, gemini, mistral, deepseek, together, fireworks, ollama, lmstudio, anthropic, custom
//   Optional: AI_TOOL_MODE (auto | native | context), AI_MAX_TOKENS, AI_TIMEOUT_MS, AI_AUTH_HEADER, ASSISTANT_ENABLED=false
import { getLogger } from '@yogaos/logger';
import type { AuthHeader, ProviderKind, ResolvedProvider, ToolMode } from './types.js';

const logger = getLogger('AssistantConfig');

type Preset = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  authHeader: AuthHeader;
  extraBody?: Record<string, unknown>;
  maxTokens?: number;
};

export const AI_PRESETS: Preset[] = [
  { id: 'groq', label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', authHeader: 'bearer', extraBody: { reasoning_effort: 'low' }, maxTokens: 1200 },
  { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', authHeader: 'bearer' },
  { id: 'openrouter', label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-oss-120b', authHeader: 'bearer' },
  { id: 'gemini', label: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', authHeader: 'bearer' },
  { id: 'mistral', label: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-large-latest', authHeader: 'bearer' },
  { id: 'deepseek', label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', authHeader: 'bearer' },
  { id: 'together', label: 'Together AI', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', model: 'openai/gpt-oss-120b', authHeader: 'bearer' },
  { id: 'fireworks', label: 'Fireworks AI', kind: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', model: 'accounts/fireworks/models/gpt-oss-120b', authHeader: 'bearer' },
  { id: 'ollama', label: 'Ollama', kind: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1:8b', authHeader: 'none' },
  { id: 'lmstudio', label: 'LM Studio', kind: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'local-model', authHeader: 'none' },
  { id: 'anthropic', label: 'Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5', authHeader: 'x-api-key' },
];

const presetById = (id: string) => AI_PRESETS.find((p) => p.id === id) ?? null;

export const DEFAULT_MAX_TOKENS = 4096;
export const CLAUDE_DEFAULT_MAX_TOKENS = 16000;
export const DEFAULT_TIMEOUT_MS = 120_000;

export const NOT_CONFIGURED =
  'Leo is not set up yet. The server admin needs to add an AI key (for example AI_PROVIDER=gemini with AI_API_KEY from aistudio.google.com, or GROQ_API_KEY from console.groq.com) on the API server.';

const env = (k: string) => process.env[k]?.trim() || '';

const warned = new Set<string>();
function warnOnce(msg: string): null {
  if (!warned.has(msg)) {
    warned.add(msg);
    logger.warn(msg);
  }
  return null;
}

function validHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && !/[<>{}]/.test(s);
  } catch {
    return false;
  }
}

export function assistantEnabled(): boolean {
  return env('ASSISTANT_ENABLED').toLowerCase() !== 'false';
}

/** The provider from env, or null when none is configured (or the config is unusable). */
export function envProvider(): ResolvedProvider | null {
  const maxTok = Number(env('AI_MAX_TOKENS'));
  const validMax = Number.isInteger(maxTok) && maxTok >= 64;
  const timeout = Number(env('AI_TIMEOUT_MS'));
  const base = {
    id: 'env',
    source: 'env' as const,
    extraHeaders: null,
    stream: true,
    temperature: null,
    maxTokens: validMax ? maxTok : DEFAULT_MAX_TOKENS,
    timeoutMs: timeout >= 5000 ? timeout : DEFAULT_TIMEOUT_MS,
    extraBody: null as Record<string, unknown> | null,
  };
  const toolMode = (['auto', 'native', 'context'].includes(env('AI_TOOL_MODE')) ? env('AI_TOOL_MODE') : 'auto') as ToolMode;
  const providerName = env('AI_PROVIDER').toLowerCase();
  const baseUrl = env('AI_BASE_URL');
  const endpointUrl = env('AI_ENDPOINT_URL');
  const model = env('AI_MODEL');

  if (providerName || baseUrl || endpointUrl) {
    const preset = presetById(providerName === 'claude' ? 'anthropic' : providerName);
    if (providerName && !preset && providerName !== 'custom') {
      return warnOnce(`AI_PROVIDER="${providerName}" is not a known preset (${AI_PRESETS.map((p) => p.id).join(', ')}, custom).`);
    }
    const kind: ProviderKind = preset?.kind ?? 'openai';
    if (baseUrl && !validHttpUrl(baseUrl)) return warnOnce('AI_BASE_URL is not a valid http(s) URL; Leo is disabled.');
    if (endpointUrl && !validHttpUrl(endpointUrl)) return warnOnce('AI_ENDPOINT_URL is not a valid http(s) URL; Leo is disabled.');
    const key =
      env('AI_API_KEY') ||
      (preset?.id === 'groq' ? env('GROQ_API_KEY') : '') ||
      (kind === 'anthropic' ? env('ANTHROPIC_API_KEY') : '');
    const m = model || preset?.model || '';
    const effBase = baseUrl || preset?.baseUrl || '';
    if (kind === 'openai' && !endpointUrl && !effBase) return warnOnce('AI_PROVIDER=custom needs AI_ENDPOINT_URL (the full POST URL).');
    if (!m) return warnOnce('Set AI_MODEL (the model id) for Leo.');
    if (kind === 'anthropic' && !key) return warnOnce('Claude needs AI_API_KEY or ANTHROPIC_API_KEY.');
    const auth = env('AI_AUTH_HEADER') || preset?.authHeader || 'bearer';
    return {
      ...base,
      label: preset?.label ?? 'Custom',
      kind,
      preset: preset?.id ?? 'custom',
      ...(kind === 'anthropic'
        ? { maxTokens: validMax ? maxTok : CLAUDE_DEFAULT_MAX_TOKENS }
        : !validMax && preset?.maxTokens
          ? { maxTokens: preset.maxTokens }
          : {}),
      baseUrl: kind === 'openai' && endpointUrl ? null : effBase || null,
      endpointUrl: kind === 'openai' ? endpointUrl || null : null,
      model: m,
      apiKey: key || null,
      authHeader: kind === 'anthropic' ? (auth.toLowerCase() === 'bearer' ? 'bearer' : 'x-api-key') : auth,
      toolMode: kind === 'anthropic' ? 'native' : toolMode,
      extraBody: preset?.extraBody ?? null,
    };
  }
  if (env('GROQ_API_KEY')) {
    const g = presetById('groq')!;
    return {
      ...base,
      label: g.label,
      kind: 'openai',
      preset: 'groq',
      baseUrl: g.baseUrl,
      endpointUrl: null,
      model: model || g.model,
      apiKey: env('GROQ_API_KEY'),
      authHeader: 'bearer',
      toolMode,
      extraBody: g.extraBody ?? null,
      maxTokens: validMax ? maxTok : g.maxTokens ?? DEFAULT_MAX_TOKENS,
    };
  }
  if (env('ANTHROPIC_API_KEY')) {
    const c = presetById('anthropic')!;
    return {
      ...base,
      label: c.label,
      kind: 'anthropic',
      preset: 'anthropic',
      baseUrl: c.baseUrl,
      endpointUrl: null,
      model: model || c.model,
      apiKey: env('ANTHROPIC_API_KEY'),
      authHeader: 'x-api-key',
      toolMode: 'native',
      maxTokens: validMax ? maxTok : CLAUDE_DEFAULT_MAX_TOKENS,
    };
  }
  return null;
}
