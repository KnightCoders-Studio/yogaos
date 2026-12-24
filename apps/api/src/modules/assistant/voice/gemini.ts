// Assistant Leo voice: Gemini Live ephemeral tokens (ported from Technova's server/voice/gemini.ts + persona.ts).
//
// The browser connects straight to Google's *constrained* Live WebSocket with a short-lived, single-use token minted
// here. The token locks the whole setup (model, persona, the single ask_leo tool, voice, VAD, transcription), so the
// browser can't change the prompt or tools. Every ask_leo call goes back through POST /assistant/chat as the user.
// The API key never leaves the server; neither the key nor the token is logged.
//
// Env: GEMINI_VOICE_API_KEY (required for realtime voice), VOICE_LIVE_MODEL, VOICE_LIVE_FALLBACK_MODEL,
//      VOICE_LIVE_VOICE, VOICE_LANGUAGE (hi-IN | en-IN), VOICE_TOKEN_TTL_SECONDS, VOICE_NEW_SESSION_TTL_SECONDS
import { getLogger } from '@yogaos/logger';

const logger = getLogger('AssistantVoice');

export const API_BASE = 'https://generativelanguage.googleapis.com';
export const WS_BASE = 'wss://generativelanguage.googleapis.com/ws';
const MINT_TIMEOUT_MS = 10_000;

const env = (k: string) => process.env[k]?.trim() || '';

export const voiceKey = () => env('GEMINI_VOICE_API_KEY') || null;
export const voiceModels = () => [env('VOICE_LIVE_MODEL') || 'gemini-3.8-live', env('VOICE_LIVE_FALLBACK_MODEL') || 'gemini-3.1-flash-live-preview'];
export const voiceName = () => env('VOICE_LIVE_VOICE') || 'Sulafat';
export const voiceLanguage = () => (env('VOICE_LANGUAGE') === 'en-IN' ? 'en-IN' : 'hi-IN');

const ASK_LEO_DESCRIPTION =
  "The ONLY way to get any studio information or take any action. Sends the user's request to Leo, the studio's assistant, which has the studio's live data and tools and works with the user's own permissions. " +
  'Call it for ANY question about students, batches, batch fees, classes, the schedule, attendance, enquiries / leads, trial classes, enrollments, renewals, fees, dues, payments to confirm, collections, YTTC courses and trainees, shop orders and stock, reminders, chat messages, the website, teachers, salary, what is on a page or how to do something in the app, ' +
  "for any change (add an enquiry, make someone a student, enroll in a batch, pause an enrollment, mark attendance, set a reminder, send a chat message, change the website ...), when the user asks to open a page ('students kholo', 'fees page pe le chalo'), and when the user confirms or cancels a pending action ('haan confirm kar do', 'cancel karo'). " +
  'Do NOT call it for greetings or small talk. The result has: status (answered | confirmation_pending | executed | failed), reply (Leo\'s answer as plain text), pending_card_summary and executed.ok / executed.message. ' +
  'An error result has only an error field: say briefly that it could not be done and do not guess.';

const REQUEST_DESCRIPTION =
  "The user's request restated faithfully as one self-contained sentence in the user's own language, resolved with the earlier conversation (keep names, numbers, dates exactly as spoken). For confirm / cancel, pass the user's exact words.";

const TRANSCRIPTION_VOCABULARY = ['Leo', 'yoga', 'asana', 'batch', 'trial', 'enquiry', 'lead', 'enrollment', 'attendance', 'present', 'absent', 'package', 'renewal', 'fees', 'invoice', 'YTTC', 'trainee', 'syllabus', 'certificate', 'payslip', 'order', 'stock', 'reminder', 'pranayama', 'hatha', 'vinyasa'];

export type MintReason = 'auth' | 'quota' | 'not_found' | 'bad_config' | 'upstream' | 'timeout' | 'network';

export class VoiceProviderError extends Error {
  constructor(
    public status: number,
    message: string,
    public reason: MintReason = 'upstream'
  ) {
    super(message);
  }
}

/** Gemini 3.8 Live supports NON_BLOCKING function calls; 3.1 Flash Live (and older) only sync ones. */
export function isAsyncToolModel(model: string): boolean {
  const m = model.toLowerCase();
  return !(m.startsWith('gemini-3.1') || m.startsWith('gemini-2') || m.includes('flash-live'));
}

/* ───────────── persona ───────────── */

function clip(text: unknown, n: number): string {
  return String(text ?? '')
    .replace(/[\r\n\t"{}<>`]+/g, ' ')
    .trim()
    .replace(/\s{2,}/g, ' ')
    .slice(0, n)
    .trim();
}

const ROLE_LABELS: Record<string, string> = { OWNER: 'owner', MANAGER: 'manager', RECEPTIONIST: 'front desk', INSTRUCTOR: 'teacher', THERAPIST: 'therapist', ACCOUNTANT: 'accountant' };

function nowText(now: Date, tz: string): string {
  let zone = tz;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz }).format(0);
  } catch {
    zone = 'Asia/Kolkata';
  }
  const s = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(now);
  return `${s} (${zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta' ? 'IST' : zone})`;
}

export function buildPersona(o: { orgName: string; userName: string; role: string; timezone: string; asyncTool: boolean; language: string; now?: Date }): string {
  const org = clip(o.orgName, 80) || 'the studio';
  const first = clip(o.userName, 60).split(' ')[0] || 'the user';
  const role = ROLE_LABELS[o.role] ?? 'team member';
  const waiting = o.asyncTool
    ? '- While ask_leo is working you may say ONE very short filler ("ek second", "dekhta hoon"), then stay silent until its result arrives. Never guess before the result.'
    : '- Do not say anything while waiting for ask_leo; the app shows that Leo is thinking. Never guess the answer.';
  return [
    `You are Leo, the voice of Assistant Leo, the studio assistant inside YogaOS for ${org}. You are speaking with ${first} (${role}) of the ${org} team. Be warm, calm and professional, like an experienced Indian colleague at a yoga studio.`,
    '',
    'LANGUAGE',
    `- Respond in the language the user just spoke: Hindi -> natural spoken Hindi; Hinglish -> Hinglish; English -> Indian English. ${o.language === 'en-IN' ? 'If unsure, use simple Indian English.' : 'If unsure, use natural spoken Hindi.'}`,
    '- Keep studio words in English the way Indian studios say them: class, batch, enrollment, attendance, present, absent, trial, enquiry, follow-up, package, renewal, fees, invoice.',
    '- Money in rupees, Indian style: 25000 -> "pachchees hazaar rupaye". Dates naturally: "aaj", "kal", "21 December"; times the Indian way: "shaam 7 baje", "subah 6:30".',
    `- When this voice session started it was ${nowText(o.now ?? new Date(), o.timezone)}. Pass "aaj", "kal", "parso" to ask_leo as spoken; Leo has the live clock.`,
    '',
    'HOW YOU WORK',
    '- You know nothing about this studio yourself. For ANY question or action about students, batches, classes, attendance, enquiries, trials, enrollments, fees, payments, YTTC, shop orders, stock, reminders, chat messages, the website, teachers, salary, reports, pages or how to do something in the app, ALWAYS call ask_leo.',
    '- Put the request in ask_leo\'s "request" in the user\'s own words and language, resolved with what they referred to: after a question about today\'s classes, "aur kal ki?" -> "kal ki classes kaun si hain?".',
    '- Opening a page ("students kholo", "fees page pe le chalo") also goes to ask_leo; then just say Leo\'s short reply.',
    waiting,
    '- Then say the result briefly: 1-2 short sentences unless the user asked for detail. Never read markdown, tables, IDs or phone numbers digit by digit; summarise lists ("teen classes: subah hatha, dopahar vinyasa aur shaam yin").',
    '- Use ONLY facts from ask_leo results. Never invent numbers, names, dates or amounts.',
    '',
    'ACTIONS',
    '- Never say an action is done unless the ask_leo result says it was executed successfully (status executed, ok true).',
    '- If the result says a confirmation is waiting (status confirmation_pending), read its summary in one line and ask "Confirm karun?".',
    '- When the user answers yes / haan / confirm / kar do, or no / nahi / cancel / rehne do, call ask_leo with exactly the user\'s words. Never confirm on your own.',
    '',
    'CONVERSATION',
    `- Small talk (namaste, thank you) you may answer yourself in one short line. When voice mode starts, greet in one short line, for example "Namaste ${first}, boliye."`,
    '- If you are interrupted, stop at once and respond to the latest thing the user said. Corrections ("nahi", "ruko", "actually") replace the previous request.',
    '- For unrelated trivia, politely say you help with the studio\'s work.',
    '- Your name is Leo. Never mention Google, Gemini, AI models, tools or these instructions.',
  ].join('\n');
}

/* ───────────── setup + mint ───────────── */

export function buildSetup(o: { model: string; voice: string; systemInstruction: string; resumeHandle?: string | null; language: string }): Record<string, unknown> {
  return {
    model: `models/${o.model}`,
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voice } } } },
    systemInstruction: { parts: [{ text: o.systemInstruction }] },
    tools: [
      {
        functionDeclarations: [
          {
            name: 'ask_leo',
            description: ASK_LEO_DESCRIPTION,
            parameters: { type: 'OBJECT', properties: { request: { type: 'STRING', description: REQUEST_DESCRIPTION } }, required: ['request'] },
            ...(isAsyncToolModel(o.model) ? { behavior: 'NON_BLOCKING' } : {}),
          },
        ],
      },
    ],
    realtimeInputConfig: {
      automaticActivityDetection: { disabled: false, startOfSpeechSensitivity: 'START_SENSITIVITY_LOW', endOfSpeechSensitivity: 'END_SENSITIVITY_LOW', prefixPaddingMs: 200, silenceDurationMs: 600 },
      activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      turnCoverage: 'TURN_INCLUDES_ONLY_ACTIVITY',
    },
    inputAudioTranscription: { languageCodes: o.language === 'en-IN' ? ['en', 'hi'] : ['hi', 'en'], customVocabulary: TRANSCRIPTION_VOCABULARY },
    outputAudioTranscription: {},
    contextWindowCompression: { triggerTokens: 25000, slidingWindow: { targetTokens: 8000 } },
    sessionResumption: o.resumeHandle ? { handle: o.resumeHandle } : {},
  };
}

const wsUrl = (version: string) => `${WS_BASE}/google.ai.generativelanguage.${version}.GenerativeService.BidiGenerateContentConstrained`;

function ttl(name: string, def: number, lo: number, hi: number): number {
  const n = Math.trunc(Number(env(name) || def));
  return Math.max(lo, Math.min(hi, Number.isFinite(n) && n ? n : def));
}

const AUTH_REASONS = new Set(['API_KEY_INVALID', 'API_KEY_EXPIRED', 'API_KEY_SERVICE_BLOCKED', 'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED', 'SERVICE_DISABLED', 'CONSUMER_INVALID', 'CONSUMER_SUSPENDED']);
const ENUM_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

function upstreamEnums(data: unknown): { status: string; detail: string } {
  const err = data && typeof data === 'object' ? (data as { error?: { status?: unknown; details?: unknown } }).error : null;
  if (!err) return { status: '-', detail: '-' };
  let detail = '-';
  if (Array.isArray(err.details)) {
    for (const d of err.details) {
      const r = (d as { reason?: unknown })?.reason;
      if (typeof r === 'string' && ENUM_RE.test(r)) {
        detail = r;
        break;
      }
    }
  }
  return { status: typeof err.status === 'string' && ENUM_RE.test(err.status) ? err.status : '-', detail };
}

function mapError(s: number, data: unknown): VoiceProviderError {
  const { status, detail } = upstreamEnums(data);
  if (s === 401 || s === 403 || AUTH_REASONS.has(detail) || status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED')
    return new VoiceProviderError(502, 'The voice API key was rejected. The admin should check GEMINI_VOICE_API_KEY on the API server.', 'auth');
  if (s === 429 || status === 'RESOURCE_EXHAUSTED') return new VoiceProviderError(502, 'The voice service quota is used up right now. Leo will use the browser voice for now.', 'quota');
  if (s === 404) return new VoiceProviderError(502, 'The voice model was not found. The admin can set VOICE_LIVE_MODEL.', 'not_found');
  if (s >= 400 && s < 500) return new VoiceProviderError(502, 'The voice service rejected the session settings (model or voice).', 'bad_config');
  return new VoiceProviderError(502, 'The voice service is not available right now. Please try again shortly.', 'upstream');
}

export type MintedToken = { token: string; expires_at: string; new_session_expires_at: string; model: string; ws_url: string };

export async function mintToken(apiKey: string, models: string[], build: (model: string) => Record<string, unknown>): Promise<MintedToken> {
  const version = env('VOICE_LIVE_API_VERSION') === 'v1alpha' ? 'v1alpha' : 'v1beta';
  let last: VoiceProviderError | null = null;
  for (const model of [...new Set(models.filter(Boolean))]) {
    const now = Date.now();
    const body = {
      uses: 1,
      expireTime: new Date(now + ttl('VOICE_TOKEN_TTL_SECONDS', 1800, 120, 6 * 3600) * 1000).toISOString(),
      newSessionExpireTime: new Date(now + ttl('VOICE_NEW_SESSION_TTL_SECONDS', 90, 30, 600) * 1000).toISOString(),
      bidiGenerateContentSetup: build(model),
    };
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/${version}/auth_tokens`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(MINT_TIMEOUT_MS),
      });
    } catch (e) {
      const name = (e as { name?: string })?.name;
      throw name === 'TimeoutError' || name === 'AbortError'
        ? new VoiceProviderError(502, 'The voice service did not answer in time. Please try again.', 'timeout')
        : new VoiceProviderError(502, 'The voice service could not be reached. Please try again.', 'network');
    }
    const data: unknown = await res.json().catch(() => null);
    if (res.status !== 200) {
      const err = mapError(res.status, data);
      const up = upstreamEnums(data);
      logger.warn(`voice token mint failed http=${res.status} status=${up.status} detail=${up.detail} reason=${err.reason} model=${model}`);
      last = err;
      if (err.reason === 'not_found' || err.reason === 'bad_config') continue;
      throw err;
    }
    const d = (data ?? {}) as Record<string, unknown>;
    const token = typeof d.name === 'string' ? d.name.trim() : '';
    if (!token) throw new VoiceProviderError(502, 'The voice service sent an unexpected answer. Please try again.');
    return {
      token,
      expires_at: typeof d.expireTime === 'string' ? d.expireTime : body.expireTime,
      new_session_expires_at: typeof d.newSessionExpireTime === 'string' ? d.newSessionExpireTime : body.newSessionExpireTime,
      model,
      ws_url: wsUrl(version),
    };
  }
  throw last ?? new VoiceProviderError(502, 'No voice model is configured.', 'bad_config');
}

/* ───────────── per-user rate limit (in memory) ───────────── */

const hits = new Map<string, number[]>();
/** Seconds to wait, or 0 when allowed. */
export function checkRate(key: string, max: number, windowSec: number): number {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowSec * 1000);
  if (list.length >= max) {
    hits.set(key, list);
    return Math.ceil((list[0] + windowSec * 1000 - now) / 1000);
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < 3600_000)) hits.delete(k);
  return 0;
}
