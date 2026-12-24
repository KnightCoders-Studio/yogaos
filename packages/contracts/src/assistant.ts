// Assistant Leo: wire types shared by the API (chat stream, execute/cancel routes) and the management UI.
import { z } from 'zod';

/** A change the staff member must confirm. The parameters stay on the server; the client only gets the id. */
export type LeoCardAction = {
  kind: 'card';
  /** AssistantAction id: POST /assistant/actions/:id/execute or /cancel */
  id: string;
  /** action type, e.g. "lead.create" */
  type: string;
  /** short title, e.g. "Add enquiry" */
  title: string;
  /** every material value, " | " separated */
  summary: string;
  /** label/value rows shown on the card */
  lines?: { label: string; value: string }[];
  /** the page that shows the result */
  route?: string | null;
  /** destructive (cancel a booking ...): the Confirm button is red */
  danger?: boolean;
  createdAt: string;
  expiresAt: string;
};

/** Navigate the user to a page they can open. Never needs a confirm. */
export type LeoOpenPageAction = { kind: 'open_page'; id: string; label: string; route: string };

/** Tappable answers for a question Leo asked. Tapping sends `value` as the user's message. */
export type LeoQuickReplies = { kind: 'quick_replies'; id: string; chips: { label: string; value: string }[] };

export type LeoAction = LeoCardAction | LeoOpenPageAction | LeoQuickReplies;

/** POST /assistant/actions/:id/execute response (HTTP 200 for action-level outcomes). */
export type LeoExecuteResult =
  | { status: 'completed'; message: string; route?: string | null; duplicate?: boolean }
  | { status: 'error'; message: string; retryable?: boolean };

/** POST /assistant/actions/:id/cancel response. */
export type LeoCancelResult = { status: 'cancelled' };

/** GET /assistant/status */
export type LeoStatus = {
  configured: boolean;
  provider: { label: string; model: string } | null;
  message: string | null;
  voice: { available: boolean; engine: 'gemini_live' | 'browser'; reason: string | null };
};

/** POST /assistant/voice/session */
export type LeoVoiceSession = {
  engine: 'gemini_live';
  token: string;
  expires_at: string;
  new_session_expires_at: string;
  model: string;
  voice: string;
  ws_url: string;
  setup: { setup: { model: string } };
  session_id: string;
  async_tool: boolean;
  resumed: boolean;
};

export const LEO_CARD_TTL_MS = 30 * 60 * 1000;

export const LeoChatRequestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) }))
    .min(1)
    .max(60),
  conversationId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
  /** address of the page the user has open, so "this page" can be understood */
  page: z.string().max(200).regex(/^\/[\w\-/]*$/).optional().catch(undefined),
});
export type LeoChatRequest = z.infer<typeof LeoChatRequestSchema>;

export const LeoVoiceSessionRequestSchema = z.object({
  resume_handle: z
    .string()
    .regex(/^[\x21-\x7e]{1,4096}$/)
    .nullish(),
  session_id: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,64}$/)
    .optional(),
});
