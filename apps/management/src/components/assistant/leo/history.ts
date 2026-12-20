// Assistant Leo: the pure half of the chat store (no React, no browser APIs; unit-tested in tests/leo-store.test.ts).
//
// - cards in the conversation (add / patch / find, which card a Confirm applies to);
// - typed and spoken confirm / cancel resolution (no model call);
// - `buildHistory`: the text-only history sent to POST /api/ai/chat, with the app's `[App note: ...]` lines;
// - the sessionStorage shape (`toStorable` / `fromStored`);
// - the voice bridge's pure parts (`summarizeVoiceTurn`, `similarVoiceRequest`).
//
// Ported from the hotel app (components/assistant/chatStore.ts and voice/voiceConfirm.ts) without the check-in
// wizard, ID scan, task queue, live preview and one-time secrets.
import { CARD_TTL_MS, type LeoCardAction, type LeoQueueMeta, type LeoQueueResult } from "@/lib/leo/types";
import { claimsCard, hasAppNote, NO_CARD_FALLBACK, NO_CARD_NOTE, stripAppNotes } from "./app-notes";
import { matchConfirmationPhrase, type ConfirmationIntent } from "./confirm-phrases";
import type { CardStatus, ChatCard, ChatMsg, AskLeoVoiceResult, QueuedTask } from "./store";

export const HISTORY_TURNS = 20;
export const TURN_CHARS = 8000;
export const STORED_MESSAGES = 40;

export const uid = (): string => Math.random().toString(36).slice(2, 10);

/* ───────────── copy (no em dashes) ───────────── */

export const CANCELLED_MESSAGE = "Cancelled. Nothing was changed.";
export const DUPLICATE_NOTE = "This action had already been done, so it was not run again. The first result:";
export const STALE_CARD_MESSAGE =
  "This card expired: it was prepared more than 30 minutes ago and the data may have changed. Ask again to get a fresh one.";
export const INTERRUPTED_EXECUTION_MESSAGE =
  "The page was reloaded before the result arrived. Press Retry: an action that already went through is not run a second time.";
export const INTERRUPTED_ANSWER_NOTICE = "This answer was interrupted (the page was reloaded).";
export const NETWORK_EXECUTE_MESSAGE =
  "Could not reach the server, so the result is unknown. Press Retry: an action that already went through is not run a second time.";
export const REJECTED_EXECUTE_MESSAGE = "The server rejected this action.";
/** Shown instead of navigating when the route is not a page the user can open. */
export const OPEN_PAGE_FORBIDDEN_NOTICE = "Your role cannot open this page.";
/** Shown when no chat was mounted to navigate (the chip on the answer still opens the page). */
export const OPEN_PAGE_SKIPPED_NOTICE = "The page did not open. Use the ↗ link to open it.";
/** The notices that mean the page did NOT open: voice speaks this instead of "Opening <page>.". */
export const OPEN_PAGE_NOT_OPENED_NOTICES: readonly string[] = [OPEN_PAGE_FORBIDDEN_NOTICE, OPEN_PAGE_SKIPPED_NOTICE];
/** A bare spoken "haan" / "ok" never executes a card: Leo asks for a clear "confirm" instead. */
export const VOICE_CONFIRM_REMINDER =
  'Not confirmed yet. To go ahead, clearly say "confirm", or press Confirm on the card. Say "cancel" if you do not want it.';

/** Leo's answer to a spoken "confirm" for a card the user has not heard yet (it is read out first). */
export function unheardCardReminder(summary: string): string {
  const what = summary.trim() ? `: ${summary.trim()}` : "";
  return `First, here is the new card${what}. To go ahead, say "confirm" again, or press Confirm on the card.`;
}

/* ───────────── routes and chips ───────────── */

/** An in-app path only: starts with one "/", no backslash, no control characters, at most 512 chars. */
export function safeInternalRoute(route: unknown): string | null {
  if (typeof route !== "string") return null;
  const r = route.trim();
  if (!r || r.length > 512) return null;
  if (!/^\/(?![/\\])/.test(r) || r.includes("\\") || /[\u0000-\u001f\u007f]/.test(r) /* eslint-disable-line no-control-regex -- rejects control characters in routes */) return null;
  return r;
}

/** Quick-reply chips from the stream (or storage), validated: at most 12, label <= 80 and value <= 200 chars. */
export function sanitizeChips(raw: unknown): { label: string; value: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { label: string; value: string }[] = [];
  for (const c of raw.slice(0, 12)) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    const label = typeof r.label === "string" ? r.label.trim().slice(0, 80) : "";
    if (!label) continue;
    const value = typeof r.value === "string" && r.value.trim() ? r.value.trim().slice(0, 200) : label;
    out.push({ label, value });
  }
  return out;
}

/** The message whose chips are live: the LAST message, when it is a finished assistant message with chips. */
export function activeChipsMsgId(msgs: ChatMsg[]): string | null {
  const last = msgs[msgs.length - 1];
  return last && last.role === "assistant" && last.chips?.length && !last.streaming ? last.id : null;
}

/* ───────────── cards ───────────── */

const OPEN_STATUSES: ReadonlySet<CardStatus> = new Set<CardStatus>(["pending", "failed"]);

/** A card the user can still confirm (first attempt or a retry with the same id). */
export function isOpenCard(card: ChatCard): boolean {
  return OPEN_STATUSES.has(card.status);
}

/** When the card stops being confirmable (ms): the earlier of the server's expiresAt and arrival + 30 min. */
export function cardDeadline(card: ChatCard): number {
  const exp = Date.parse(card.action.expiresAt);
  const created = typeof card.receivedAt === "number" ? card.receivedAt : Date.parse(card.action.createdAt);
  const limits = [Number.isFinite(exp) ? exp : Infinity, Number.isFinite(created) ? created + CARD_TTL_MS : Infinity];
  return Math.min(...limits);
}

/**
 * Whether a card's last execute request may have gone through: it is still executing (or was, at a reload),
 * or it failed without a server answer. Its Retry always goes to the server, whose idempotent execute
 * returns the completed result (as a duplicate) or its own stale error.
 */
export function outcomeUnknown(card: ChatCard): boolean {
  return card.status === "executing" || (card.status === "failed" && card.outcomeUnknown === true);
}

/**
 * An open card that is too old to be executed; a card without any timestamp counts as old. A card whose
 * outcome is unknown never expires here: only the server can tell whether it already ran.
 */
export function isExpiredCard(card: ChatCard, now: number = Date.now()): boolean {
  if (!isOpenCard(card) || outcomeUnknown(card)) return false;
  const deadline = cardDeadline(card);
  return !Number.isFinite(deadline) || now > deadline;
}

/**
 * Attach an incoming card to the assistant message `botId`: it becomes `pending` and supersedes every other
 * card that was still open (in any message), so only the most recent card can be confirmed. The same card
 * again (a replayed event or queue-adopted card 1) keeps its current state and updates its queue badge.
 */
export function addActionCard(msgs: ChatMsg[], botId: string, action: LeoCardAction, now: number = Date.now()): ChatMsg[] {
  const card: ChatCard = { action, status: "pending", receivedAt: now };
  return msgs.map((m) => {
    let cards = m.cards;
    if (cards?.some((c) => isOpenCard(c) && c.action.id !== action.id)) {
      cards = cards.map((c) => (isOpenCard(c) && c.action.id !== action.id ? { ...c, status: "superseded" as const } : c));
    }
    if (m.id === botId) {
      const own = cards ?? [];
      if (own.some((c) => c.action.id === action.id)) {
        if (action.queue) {
          cards = own.map((c) => (c.action.id === action.id && !c.action.queue ? { ...c, action: { ...c.action, queue: action.queue } } : c));
        }
      } else {
        cards = [...own, card];
      }
    }
    return cards === m.cards ? m : { ...m, cards };
  });
}

/* ───────────── task queue helpers ───────────── */

export const QUEUE_STOPPED_MESSAGE = "Stopped this and the remaining tasks. Nothing was changed.";

/** Text sent to the server for an automatic queued task follow-up turn. */
export function queuedTaskTurn(q: QueuedTask): string {
  return `[Queued task ${q.position}/${q.total}] ${q.task}`;
}

/** Friendly plain-English line shown as a pill in chat before Leo prepares the next task. */
export function queuedTaskNote(q: QueuedTask, after: "completed" | "cancelled"): string {
  const lead = after === "completed" ? `${q.position - 1}/${q.total} done. ` : "";
  const tail = q.position < q.total ? ' (Say "stop the rest" to cancel remaining tasks.)' : "";
  return `${lead}Next task (${q.position}/${q.total}): ${q.task}${tail}`;
}

export function nextQueuedTask(server: LeoQueueResult | null | undefined): QueuedTask | null {
  if (!server || !server.next || server.done >= server.total) return null;
  return { position: server.done + 1, total: server.total, task: server.next };
}

const CANCEL_ALL_RE =
  /^\s*(?:(?:baa?ki|baqi|bache\s+hue|rest|remaining|aage\s+ke|agle)\s+(?:sab\s+|saare\s+|sare\s+|kaam\s+|tasks?\s+)*(?:rehne\s+do|rahne\s+do|rehne\s+dijiye|rahne\s+dijiye|chhod\s+do|chod\s+do|chhodo|chodo|cancel(?:\s+(?:kar|kr)\s*(?:do|de|dijiye))?|band\s+(?:kar|kr)\s*(?:do|de)|rok\s+do|mat\s+(?:karo|kro)|nahi(?:\s+karna)?|nhi(?:\s+karna)?|skip(?:\s+(?:kar|kr)\s*(?:do|de))?)|(?:cancel|stop|skip)\s+(?:all|everything|the\s+rest|rest|remaining|sab|baaki|baki)|sab\s+(?:cancel|rok|band|chhod|chod)\s*(?:kar|kr)?\s*(?:do|de|dijiye)?|(?:aur|or)\s+(?:kuch\s+)?(?:nahi|nhi|mat)\s+(?:karna|karo|kro))(?:\s+(?:please|plz|pls|ji|bhai|leo))*\s*[.!]*\s*$/i;

export function isCancelAllPhrase(text: string): boolean {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return !!t && t.length <= 60 && CANCEL_ALL_RE.test(t);
}

export function resolveCancelAll(msgs: ChatMsg[], text: string): { cardId: string } | null {
  if (!isCancelAllPhrase(text)) return null;
  const open = directOpenCard(msgs);
  if (!open || !open.card.action.queue) return null;
  return { cardId: open.card.action.id };
}

export function patchCard(msgs: ChatMsg[], cardId: string, patch: Partial<ChatCard>): ChatMsg[] {
  return msgs.map((m) =>
    m.cards?.some((c) => c.action.id === cardId)
      ? { ...m, cards: m.cards.map((c) => (c.action.id === cardId ? { ...c, ...patch } : c)) }
      : m,
  );
}

export interface CardRef {
  msg: ChatMsg;
  card: ChatCard;
  index: number;
}

export function findCard(msgs: ChatMsg[], cardId: string): CardRef | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const card = msgs[i].cards?.find((c) => c.action.id === cardId);
    if (card) return { msg: msgs[i], card, index: i };
  }
  return null;
}

/** The single card Confirm / Cancel / a typed reply applies to: the most recent open one. */
export function latestOpenCard(msgs: ChatMsg[]): CardRef | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const cards = msgs[i].cards;
    if (!cards) continue;
    for (let j = cards.length - 1; j >= 0; j--) {
      if (isOpenCard(cards[j])) return { msg: msgs[i], card: cards[j], index: i };
    }
  }
  return null;
}

/**
 * The open card a short reply can answer: the most recent open card, and only while it is the latest thing
 * the model said (nothing but app-written results and local confirm / cancel replies came after it). Once any
 * other message went to the model, a reply such as "confirm" or "ok" may answer whatever the model asked since,
 * so it must not commit an older card: it goes to the model, which knows about the open card from history.
 */
export function directOpenCard(msgs: ChatMsg[]): CardRef | null {
  const open = latestOpenCard(msgs);
  if (!open) return null;
  const direct = msgs.slice(open.index + 1).every((m) => m.kind === "action_result" || (m.role === "user" && m.local));
  return direct ? open : null;
}

export interface TypedConfirmation {
  intent: ConfirmationIntent;
  cardId: string;
}

/** A TYPED message that answers the open card: a short pure confirmation / cancellation (not a question). */
export function resolveTypedConfirmation(msgs: ChatMsg[], text: string): TypedConfirmation | null {
  const match = matchConfirmationPhrase(text);
  if (!match) return null;
  const open = directOpenCard(msgs);
  if (!open) return null;
  return { intent: match.intent, cardId: open.card.action.id };
}

export type VoiceCardReply =
  | { kind: "confirm"; cardId: string }
  | { kind: "cancel"; cardId: string }
  | { kind: "remind"; cardId: string };

/**
 * What a SPOKEN short reply does to the open card. Speech is less reliable than typing (fragments, other
 * people talking while the mic is open), so only an EXPLICIT "confirm kar do" executes; a bare "haan" / "ok"
 * gets a reminder; a cancel applies at once. Null: not an answer to a card (send it to the model).
 */
export function resolveVoiceCardReply(msgs: ChatMsg[], text: string): VoiceCardReply | null {
  const match = matchConfirmationPhrase(text);
  if (!match) return null;
  const open = directOpenCard(msgs);
  if (!open) return null;
  const cardId = open.card.action.id;
  if (match.intent === "cancel") return { kind: "cancel", cardId };
  return { kind: match.explicit ? "confirm" : "remind", cardId };
}

/**
 * The conversation after a bare spoken yes (or a spoken confirm of an unheard card): the user's words, then a
 * local reminder from Leo that now holds the still-open card (moved, not copied: one card, one Confirm button).
 */
export function remindOpenCard(msgs: ChatMsg[], cardId: string, userMsg: ChatMsg, reminder = VOICE_CONFIRM_REMINDER, now: number = Date.now()): ChatMsg[] {
  let card: ChatCard | undefined;
  const rest = msgs.map((m) => {
    const found = m.cards?.find((c) => c.action.id === cardId);
    if (!found) return m;
    card = found;
    return { ...m, cards: m.cards!.filter((c) => c.action.id !== cardId) };
  });
  if (!card) return [...msgs, userMsg];
  return [...rest, userMsg, { id: uid(), role: "assistant", content: reminder, at: now, cards: [card] }];
}

/** An app-written message reporting how a card ended. */
export function resultMessage(status: "completed" | "failed" | "cancelled", content: string, title: string, now: number = Date.now()): ChatMsg {
  return { id: uid(), role: "assistant", kind: "action_result", resultStatus: status, resultTitle: title, content, at: now };
}

/* ───────────── history ───────────── */

/**
 * How a card shows up in the model's history (the model never sees the cards themselves). Always an
 * `[App note: ...]` in square brackets; copied notes are removed from the model's own text (app-notes.ts).
 */
function cardHistoryLine(c: ChatCard): string {
  const summary = c.action.summary || c.action.title;
  if (isOpenCard(c)) return `[App note: card still waiting for the user's Confirm, NOT executed yet: ${summary}]`;
  if (c.status === "superseded") {
    // closed by the server's refusal (no longer the member's, closed, expired there, lost permission, ...)
    if (c.message && c.message !== STALE_CARD_MESSAGE) return `[App note: card closed without executing (refused, it cannot be retried): ${summary}]`;
    return `[App note: card closed without executing (replaced or expired): ${summary}]`;
  }
  if (c.status === "executing") return `[App note: card being executed now: ${summary}]`;
  if (c.status === "cancelled") return `[App note: card cancelled by the user: ${summary}]`;
  return `[App note: card shown to the user, outcome below: ${summary}]`;
}

/**
 * A model reply that has no card of its own while nothing after it (up to the user's next real message)
 * holds one: a voice reminder moves a card out of its message, which is not a missing card.
 */
function lacksCard(msgs: ChatMsg[], i: number): boolean {
  const hasCard = (m: ChatMsg) => (m.cards ?? []).length > 0;
  if (hasCard(msgs[i])) return false;
  for (let j = i + 1; j < msgs.length; j++) {
    const m = msgs[j];
    if (m.role === "user" && !m.local) break;
    if (hasCard(m)) return false;
  }
  return true;
}

function historyText(m: ChatMsg, noCard = false): string {
  // an answer that failed after its card arrived: only the cards go to the model (the card is still on screen)
  if (m.error) return m.role === "assistant" && !m.kind ? (m.cards ?? []).map(cardHistoryLine).join("\n") : "";
  const content = m.content.trim();
  if (m.role === "user") return m.queued ? queuedTaskTurn(m.queued) : content;
  if (m.kind === "action_result") {
    const what = m.resultTitle ? ` (${m.resultTitle})` : "";
    if (m.resultStatus === "completed") return `The user confirmed and the action${what} was executed. Result: ${content}`;
    if (m.resultStatus === "cancelled") return `The user cancelled the action${what}. Nothing was changed. ${content}`.trim();
    return `The action${what} was NOT completed. Reason: ${content}`;
  }
  // every card is listed so the model knows what is still open
  const cards = (m.cards ?? []).map(cardHistoryLine);
  // a note the model copied into its own text would read as a real card: only the app's own notes count
  const text = m.local ? content : stripAppNotes(content);
  // a card claim, or a copied note (it reads like a card), with no card behind it: say so to the model
  if (noCard && !cards.length && !m.local && (claimsCard(text) || hasAppNote(content) || text === NO_CARD_FALLBACK)) {
    cards.push(NO_CARD_NOTE);
  }
  return [text, ...cards].filter(Boolean).join("\n");
}

export type HistoryTurn = { role: "user" | "assistant"; content: string };

/**
 * The text-only history sent to the server. Action results are part of it, so the model knows on the next
 * turn that an action was done, failed (and why) or was cancelled. Messages with an error are skipped, except
 * for their cards (a card that arrived before the error is still open on screen, so the model must know it).
 * Consecutive turns of the same role are merged (providers reject two assistant turns in a row); the first
 * turn is the user's. The last `maxTurns` turns are kept; an over-long turn keeps its last `maxChars` chars.
 */
export function buildHistory(msgs: ChatMsg[], maxTurns = HISTORY_TURNS, maxChars = TURN_CHARS): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  for (const [i, m] of msgs.entries()) {
    const text = historyText(m, m.role === "assistant" && !m.kind && lacksCard(msgs, i));
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n\n${text}`;
    else turns.push({ role: m.role, content: text });
  }
  const out = turns.slice(-maxTurns).map((t) => ({
    role: t.role,
    // keep the END of an over-long merged turn: the newest text (an action result) matters most
    content: t.content.length > maxChars ? t.content.slice(-maxChars) : t.content,
  }));
  while (out.length > 1 && out[0].role === "assistant") out.shift();
  return out;
}

/* ───────────── storage shape ───────────── */

/** What goes to sessionStorage: the last 40 messages (cards hold no parameters: those stay on the server). */
export function toStorable(msgs: ChatMsg[]): ChatMsg[] {
  return msgs.slice(-STORED_MESSAGES);
}

const CARD_STATUSES: ReadonlySet<string> = new Set(["pending", "executing", "completed", "failed", "cancelled", "superseded"]);
const RESULT_STATUSES: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);
const str = (v: unknown): v is string => typeof v === "string";

function restoreAction(raw: unknown): LeoCardAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (a.kind !== "card" || !str(a.id) || !a.id || !str(a.type) || !str(a.title) || !str(a.summary)) return null;
  const action: LeoCardAction = {
    kind: "card",
    id: a.id,
    type: a.type,
    title: a.title,
    summary: a.summary,
    createdAt: str(a.createdAt) ? a.createdAt : "",
    expiresAt: str(a.expiresAt) ? a.expiresAt : "",
  };
  if (Array.isArray(a.lines)) {
    action.lines = a.lines.filter(
      (l): l is { label: string; value: string } => !!l && typeof l === "object" && str((l as { label?: unknown }).label) && str((l as { value?: unknown }).value),
    );
  }
  const route = safeInternalRoute(a.route);
  if (route) action.route = route;
  if (a.danger === true) action.danger = true;
  if (a.queue && typeof a.queue === "object") {
    const q = a.queue as Partial<LeoQueueMeta>;
    if (Number.isInteger(q.position) && Number.isInteger(q.total) && Number.isInteger(q.remaining)) {
      action.queue = { position: q.position!, total: q.total!, next: typeof q.next === "string" ? q.next : null, remaining: q.remaining! };
    }
  }
  return action;
}

/** Repair one stored card, or null when it is not usable (it is then dropped, never rendered). */
function restoreCard(raw: unknown, now: number): ChatCard | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<ChatCard>;
  if (!str(c.status) || !CARD_STATUSES.has(c.status)) return null;
  const action = restoreAction(c.action);
  if (!action) return null;
  const card: ChatCard = { action, status: c.status };
  if (str(c.message)) card.message = c.message;
  if (c.resultRoute !== undefined) card.resultRoute = safeInternalRoute(c.resultRoute);
  if (typeof c.receivedAt === "number" && Number.isFinite(c.receivedAt)) card.receivedAt = c.receivedAt;
  if (card.status === "failed" && c.outcomeUnknown === true) card.outcomeUnknown = true;
  if (card.status === "executing") {
    // the request may or may not have reached the server, even past the deadline: Retry asks the server,
    // whose execute with the same id is idempotent (the completed result, or its own stale error)
    card.status = "failed";
    card.message = INTERRUPTED_EXECUTION_MESSAGE;
    card.outcomeUnknown = true;
  } else if (isExpiredCard(card, now)) {
    card.status = "superseded";
    card.message = STALE_CARD_MESSAGE;
  }
  return card;
}

/** Validate and repair what was read back from storage (state after a reload). Never throws. */
export function fromStored(parsed: unknown, now: number = Date.now()): ChatMsg[] {
  if (!Array.isArray(parsed)) return [];
  const out: ChatMsg[] = [];
  for (const raw of parsed.slice(-STORED_MESSAGES)) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Partial<ChatMsg>;
    if ((m.role !== "user" && m.role !== "assistant") || !str(m.content) || !str(m.id)) continue;
    // a reply stored before a copied app note was dropped: the note is never shown
    const content = m.role === "assistant" && m.kind !== "action_result" ? stripAppNotes(m.content) : m.content;
    const msg: ChatMsg = { id: m.id, role: m.role, content, at: typeof m.at === "number" && Number.isFinite(m.at) ? m.at : 0 };
    if (Array.isArray(m.notices)) msg.notices = m.notices.filter(str);
    if (m.streaming) msg.notices = [...(msg.notices ?? []), INTERRUPTED_ANSWER_NOTICE];
    if (Array.isArray(m.tools)) {
      msg.tools = m.tools
        .filter((t) => !!t && str(t.name) && str(t.label))
        .map((t) => (typeof t.ok === "boolean" ? { name: t.name, label: t.label, ok: t.ok } : { name: t.name, label: t.label }));
    }
    if (str(m.error)) msg.error = m.error;
    if (m.local === true) msg.local = true;
    if (m.via === "voice") msg.via = "voice";
    if (m.role === "user" && m.queued && typeof m.queued === "object") {
      const q = m.queued as Partial<QueuedTask>;
      if (Number.isInteger(q.position) && Number.isInteger(q.total) && str(q.task) && q.task.trim()) {
        msg.queued = { position: q.position!, total: q.total!, task: q.task.slice(0, 300) };
      }
    }
    if (m.kind === "action_result" && str(m.resultStatus) && RESULT_STATUSES.has(m.resultStatus)) {
      msg.kind = "action_result";
      msg.resultStatus = m.resultStatus;
      if (str(m.resultTitle)) msg.resultTitle = m.resultTitle;
    }
    if (m.role === "assistant" && m.proposal && typeof m.proposal === "object" && Array.isArray(m.proposal.items) && m.proposal.week) {
      msg.proposal = m.proposal;
    }
    if (m.role === "assistant" && m.pageLink) {
      const route = safeInternalRoute(m.pageLink.route);
      const label = str(m.pageLink.label) ? m.pageLink.label.trim().slice(0, 80) : "";
      if (route && label) msg.pageLink = { label, route };
    }
    if (m.role === "assistant" && m.chips) {
      const chips = sanitizeChips(m.chips);
      if (chips.length) msg.chips = chips;
    }
    if (Array.isArray(m.cards)) {
      const cards = m.cards.map((c) => restoreCard(c, now)).filter((c): c is ChatCard => c !== null);
      if (cards.length) msg.cards = cards;
    }
    out.push(msg);
  }
  return out;
}

/* ───────────── voice bridge (pure parts) ───────────── */

const words = (t: string): string[] =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);

/** Hinglish / English words that carry no meaning of their own when two spoken requests are compared. */
const FILLER_WORDS: ReadonlySet<string> = new Set(
  (
    "ka ki ke ko se me mein mai par pe hai hain ho tha thi the hua hui hue gaya gayi gaye kya kaun kaunsa kaunse " +
    "kitna kitne kitni kis kisi kab kahan kaise abhi aaj jo ye yeh wo woh is us iss uss aur or and the an to of for " +
    "in on is are was batao bataiye bata dikhao dikha karo kar kardo krdo kro do de dena dijiye please plz ji leo " +
    "zara jara thoda sab saare sare bhi na nahi hi tum aap mujhe mera meri hum hamara what which who how tell me show"
  ).split(" "),
);

/**
 * Whether two spoken requests ask the same thing (the voice model re-asks a dropped question, often re-worded).
 * Every number must be the same ("TN-12" is never "TN-13") and the meaningful words must nearly all match
 * (Jaccard >= 0.8 once filler words like ka / hai / batao are dropped).
 */
export function similarVoiceRequest(a: string, b: string): boolean {
  const nums = (t: string) => [...new Set(String(t || "").match(/\d+(?:\.\d+)?/g) ?? [])].sort().join(" ");
  if (nums(a) !== nums(b)) return false;
  const x = new Set(words(String(a || "")).filter((w) => !FILLER_WORDS.has(w)));
  const y = new Set(words(String(b || "")).filter((w) => !FILLER_WORDS.has(w)));
  if (!x.size || !y.size) return false;
  let both = 0;
  x.forEach((w) => {
    if (y.has(w)) both++;
  });
  const union = x.size + y.size - both;
  return both / union >= 0.8;
}

/** What voice adds to a question with quick replies: the choices, so they can be answered by speaking. */
export function chipsVoiceHint(chips: { label: string }[] | undefined, reply: string): string | null {
  if (!chips?.length) return null;
  const labels = chips.map((c) => c.label);
  if (labels.every((l) => reply.includes(l))) return null;
  return `Say one of these: ${labels.join(", ")}.`;
}

/**
 * What a voice request did to the conversation, from the messages before and after it (pure).
 * Null when nothing was added (the request was not sent).
 */
export function summarizeVoiceTurn(before: ChatMsg[], after: ChatMsg[]): AskLeoVoiceResult | null {
  const known = new Set(before.map((m) => m.id));
  const fresh = after.filter((m) => !known.has(m.id));
  if (!fresh.length) return null;
  const freshIds = new Set(fresh.map((m) => m.id));

  const answers = fresh.filter((m) => m.role === "assistant" && m.kind !== "action_result");
  const results = fresh.filter((m) => m.kind === "action_result");
  const answer = answers[answers.length - 1];
  const result = results[results.length - 1];

  let reply = "";
  if (answer) {
    reply = answer.content.trim();
    // an open_page the chat did not carry out: never say "<page> khol raha hoon." for a page that stayed shut
    const notOpened = answer.notices?.find((n) => OPEN_PAGE_NOT_OPENED_NOTICES.includes(n));
    if (notOpened) reply = notOpened;
    if (answer.error) reply = reply ? `${reply}\n\nError: ${answer.error}` : `Error: ${answer.error}`;
    const hint = chipsVoiceHint(answer.chips, reply);
    if (hint) reply = reply ? `${reply}\n\n${hint}` : hint;
  }
  let executed: AskLeoVoiceResult["executed"] = null;
  if (result) {
    if (result.resultStatus === "completed") executed = { ok: true, message: result.content.trim() };
    else if (result.resultStatus === "failed") executed = { ok: false, message: result.content.trim() };
    if (!reply) reply = result.content;
  }
  const open = latestOpenCard(after);
  const pendingCard = open && freshIds.has(open.msg.id) ? { summary: (open.card.action.summary || open.card.action.title || "").trim() } : null;
  return { reply: reply.trim(), pendingCard, executed };
}
