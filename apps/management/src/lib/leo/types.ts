// Assistant Leo: wire types shared by the server (chat stream, execute/cancel routes) and the client (chat store, UI).
// No server-only imports here.

/** Queue progress attached to a confirmation card when multiple tasks were queued from one message. */
export type LeoQueueMeta = {
  position: number;
  total: number;
  next: string | null;
  remaining: number;
};

/** Queue state returned by POST /api/ai/actions/:id/{execute,cancel} when advancing a multi-task request. */
export type LeoQueueResult = {
  done: number;
  total: number;
  next: string | null;
  outcome: "completed" | "cancelled";
};

/** A write the user must confirm. The parameters stay on the server (AiAction row); the client only gets the id. */
export type LeoCardAction = {
  kind: "card";
  /** AiAction id: the client posts /api/ai/actions/:id/execute or /cancel with it */
  id: string;
  /** action type, e.g. "task.create" */
  type: string;
  /** short title, e.g. "Create task" */
  title: string;
  /** every material value, " | " separated, e.g. "Fix login bug | Project Hotel | Assignee Riya | Due 12 Dec" */
  summary: string;
  /** optional label/value rows shown on the card (same facts as summary, nicer layout) */
  lines?: { label: string; value: string }[];
  /** the page that shows the result, if the user can open it */
  route?: string | null;
  /** destructive (delete, reject, drop): the Confirm button is red */
  danger?: boolean;
  /** queue metadata when this card is part of a multi-task request */
  queue?: LeoQueueMeta;
  createdAt: string;
  expiresAt: string;
};

/** Navigate the user to a page they can open. Never needs a confirm. */
export type LeoOpenPageAction = { kind: "open_page"; id: string; label: string; route: string };

/** Tappable answers for a question Leo asked (e.g. "which Riya?"). Tapping sends `value` as the user's message. */
export type LeoQuickReplies = { kind: "quick_replies"; id: string; chips: { label: string; value: string }[] };

/** Live form draft emitted while Leo collects details step-by-step; opens and fills the matching UI form in real time. */
export type LeoDraftAction = {
  kind: "draft";
  id: string;
  type: string;
  label: string;
  route: string;
  fields: Record<string, unknown>;
  activeField?: string | null;
};

export type LeoAction = LeoCardAction | LeoOpenPageAction | LeoQuickReplies | LeoDraftAction;

/** POST /api/ai/actions/:id/execute response (always HTTP 200 for action-level outcomes). */
export type LeoExecuteResult =
  | { status: "completed"; message: string; route?: string | null; duplicate?: boolean; queue?: LeoQueueResult | null }
  | { status: "error"; message: string; retryable?: boolean };

/** POST /api/ai/actions/:id/cancel response. */
export type LeoCancelResult = { status: "cancelled"; queue?: LeoQueueResult | null };

/** Card ledger statuses (server) — the client mirrors pending/executing/completed/failed/cancelled/superseded. */
export const AI_ACTION_STATUSES = ["pending", "executing", "completed", "failed", "cancelled", "superseded", "expired"] as const;
export type AiActionStatus = (typeof AI_ACTION_STATUSES)[number];

export const CARD_TTL_MS = 30 * 60 * 1000;
export const OPEN_ASSISTANT_EVENT = "technova:open-assistant";
export const LEO_NAME = "Leo";
export const LEO_FULL_NAME = "Assistant Leo";
