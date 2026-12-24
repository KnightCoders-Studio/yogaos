"use client";
// Assistant Leo: the chat conversation, kept OUTSIDE React (one store per signed-in user and tab).
//
// The chat is mounted in the floating panel and on /assistant, and both unmount on ordinary navigation. A
// module-level store keeps the conversation, an answer that is still streaming and a card execution alive
// across those remounts, and mirrors the messages to sessionStorage so a reload keeps them and every card's state.
//
// One turn at a time (`phase`): idle | streaming (an answer) | executing (a confirmed card).
// Writes only ever happen through a card: the model prepares it on the server (AiAction row), the user confirms
// it here (button, typed "confirm", or an explicit spoken "confirm kar do"), and the store posts
// /api/ai/actions/:id/execute. Typed and spoken confirm / cancel are handled locally, with no model call.
//
// The pure parts (cards, history, storage shape, voice summaries) live in ./history.ts.
import { useMemo, useSyncExternalStore } from "react";
import { apiErrorMessage, leoFetch } from "@/lib/leo/client";
import { useMe } from "@/components/providers";
/** Technova-only assignment proposals; YogaOS never sends them. */
type Proposal = never;
import { clearLiveCards, publishLiveCard, publishLiveDraft, settleLiveCard } from "@/lib/leo/live-preview";
import { OPEN_ASSISTANT_EVENT, type LeoAction, type LeoCancelResult, type LeoCardAction, type LeoExecuteResult, type LeoOpenPageAction, type LeoQueueResult } from "@/lib/leo/types";
import { stripCardEcho } from "./app-notes";
import {
  CANCELLED_MESSAGE,
  DUPLICATE_NOTE,
  NETWORK_EXECUTE_MESSAGE,
  OPEN_PAGE_FORBIDDEN_NOTICE,
  OPEN_PAGE_SKIPPED_NOTICE,
  QUEUE_STOPPED_MESSAGE,
  REJECTED_EXECUTE_MESSAGE,
  STALE_CARD_MESSAGE,
  addActionCard,
  buildHistory,
  findCard,
  fromStored,
  isExpiredCard,
  isOpenCard,
  latestOpenCard,
  nextQueuedTask,
  patchCard,
  queuedTaskNote,
  remindOpenCard,
  resolveCancelAll,
  resolveTypedConfirmation,
  resolveVoiceCardReply,
  resultMessage,
  safeInternalRoute,
  sanitizeChips,
  similarVoiceRequest,
  summarizeVoiceTurn,
  toStorable,
  uid,
  unheardCardReminder,
} from "./history";

export {
  activeChipsMsgId,
  buildHistory,
  directOpenCard,
  isExpiredCard,
  isOpenCard,
  latestOpenCard,
  safeInternalRoute,
  similarVoiceRequest,
  summarizeVoiceTurn,
} from "./history";

/* ───────────── types (CONTRACT §1.6) ───────────── */

export type CardStatus = "pending" | "executing" | "completed" | "failed" | "cancelled" | "superseded";
export type ChatCard = {
  action: LeoCardAction;
  status: CardStatus;
  /** Server message of the last attempt (shown on a failed card) or why it closed (superseded). */
  message?: string;
  /** Where the completed action lives (execute result's route, else the card's own route). */
  resultRoute?: string | null;
  /** When the card arrived here (ms, client clock): the 30 min expiry counts from it, so clock skew never matters. */
  receivedAt?: number;
  /**
   * A failed card whose last execute request may still have gone through (no server answer: network error,
   * reload mid-request). It never expires locally: its Retry goes to the server, which is idempotent.
   */
  outcomeUnknown?: boolean;
};
export type QueuedTask = {
  position: number;
  total: number;
  task: string;
};

export type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
  tools?: { name: string; label: string; ok?: boolean }[];
  notices?: string[];
  error?: string;
  streaming?: boolean;
  proposal?: { week: { from: string; to: string }; items: Proposal[] };
  cards?: ChatCard[];
  pageLink?: { label: string; route: string };
  chips?: { label: string; value: string }[];
  /** An assistant message written by the app (not the model) reporting how a card ended. */
  kind?: "action_result";
  resultStatus?: "completed" | "failed" | "cancelled";
  resultTitle?: string;
  /** A user message handled locally as Confirm / Cancel of a card (no model call). */
  local?: boolean;
  /** A user message that came from Leo's realtime voice (mic marker). */
  via?: "voice";
  /** Automatic follow-up turn for the next task in a queued multi-task request. */
  queued?: QueuedTask;
};
export type Phase = "idle" | "streaming" | "executing";
export type LeoSnapshot = { msgs: ChatMsg[]; phase: Phase; providerId: string | null };

export interface LeoStore {
  getSnapshot(): LeoSnapshot;
  subscribe(fn: () => void): () => void;
  /** Resolves when the turn (or the local confirm / cancel) is over. */
  send(text: string, opts?: { via?: "voice" }): Promise<void>;
  stop(): void;
  confirm(cardId: string): Promise<void>;
  cancel(cardId: string): Promise<void>;
  reset(): void;
  setProvider(id: string | null): void;
  /**
   * The models the org has now (GET /api/ai/status: `providers` and `activeProviderId`). The UI calls it
   * whenever the status loads; a saved pick that is not among them is dropped (the server then uses the
   * active model). Until it is called, a pick the server rejects as unknown is dropped and the turn retried once.
   */
  setProviders(providers: readonly { id: string }[] | null | undefined, activeId?: string | null): void;
  /** Only this card's buttons are live (and only while phase === "idle"). */
  latestOpenCardId(): string | null;
  /** The mounted chat / launcher registers router.push; the newest registration is used. */
  registerNavigator(fn: (route: string, opts?: { live?: boolean }) => void): () => void;
  /** Registered by launcher to trigger router.refresh() on completed actions. */
  registerRefresher?(fn: () => void): () => void;
  /** A mounted chat view; askLeoFromVoice opens the panel when none is mounted. */
  registerView(): () => void;
  markVoiceCardUnheard(id: string): void;
  markVoiceCardHeard(id: string): void;
  isVoiceCardUnheard(id: string): boolean;
}

export type AskLeoVoiceResult = {
  reply: string;
  pendingCard: { summary: string } | null;
  executed: { ok: boolean; message: string } | null;
};
/** Abort reason of a voice call the voice model dropped: the chat answer goes on (same value as src/lib/voice/types.ts). */
export const VOICE_ABORT_DETACH = "leo_voice_detach";

export type VoiceBridgeErrorCode = "empty" | "busy" | "chat_unavailable";
export class VoiceBridgeError extends Error {
  readonly code: VoiceBridgeErrorCode;
  constructor(code: VoiceBridgeErrorCode, message: string) {
    super(message);
    this.name = "VoiceBridgeError";
    this.code = code;
  }
}

/* ───────────── constants ───────────── */

/** sessionStorage key of a conversation: `yogaos_leo_chat_v1:<userId>:<orgId>` (one per user and org). */
export const STORE_PREFIX = "yogaos_leo_chat_v1:";
/** The old chat's model pick (one key for every org): ignored and removed, a pick is kept per org now. */
export const LEGACY_PROVIDER_STORE = "yogaos_ai_provider_v1";
/** localStorage key of the model pick: `yogaos_ai_provider_v1:<orgId>` (a model id only means something in its org). */
export const providerStoreKey = (orgId: string): string => `${LEGACY_PROVIDER_STORE}:${orgId}`;
/** The server's 400 for a model id the org does not have (src/server/ai/providers/config.ts). */
const UNKNOWN_MODEL_RE = /unknown ai model/i;
const PERSIST_DELAY_MS = 400;
const NAVIGATED_MAX = 200;
/** Shown on an answer stopped with the Stop button. */
export const STOPPED_NOTICE = "Stopped.";
/** Shown on an answer a voice request started, stopped because a different spoken request came in. */
export const VOICE_SUPERSEDED_NOTICE = "A new request came in, so this answer was stopped. Ask again if you still need it.";
/** Shown on an answer a voice request started, stopped for any other reason. */
export const VOICE_STOPPED_NOTICE = "The voice request stopped before the answer was complete. Please ask again.";
export const NETWORK_CHAT_MESSAGE = "Network error, could not reach the server.";
/** How long a voice request waits for a chat view to mount after asking the panel to open. */
export const VOICE_VIEW_WAIT_MS = 3000;
/** How long a voice request waits for the chat to finish what it is doing. */
export const VOICE_IDLE_WAIT_MS = 180000;

/* ───────────── the query client (set once by the launcher) ───────────── */

/** Refreshes the open page after a confirmed change (set by the launcher). */
type DataRefresher = { invalidateQueries: () => unknown };
let queryClient: DataRefresher | null = null;
/** The UI calls this once (from the launcher) so a completed card refreshes every open list. */
export function setLeoQueryClient(qc: DataRefresher | null): void {
  queryClient = qc;
}

/* ───────────── stream events ───────────── */

type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "retract"; chars: number }
  | { type: "tool"; name: string; label: string; ok?: boolean }
  | { type: "proposal"; week: { from: string; to: string }; items: Proposal[] }
  | { type: "notice"; message: string }
  | { type: "action"; action: LeoAction }
  | { type: "done"; tools?: string[] }
  | { type: "error"; message: string };

const abortError = (): Error =>
  typeof DOMException !== "undefined" ? new DOMException("Aborted", "AbortError") : Object.assign(new Error("Aborted"), { name: "AbortError" });

const isAbort = (e: unknown) => !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";

function readLocal(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

function readStored(key: string): ChatMsg[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = sessionStorage.getItem(key);
    return raw ? fromStored(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/* ───────────── the store ───────────── */

function newConversationId(): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c?.randomUUID) return c.randomUUID();
  } catch {}
  return `${uid()}${uid()}${uid()}${uid()}`;
}

function readConvId(key: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    const v = sessionStorage.getItem(key);
    return v && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

class ChatStore implements LeoStore {
  private snap: LeoSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly viewListeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ctrl: AbortController | null = null;
  private readonly abortNotices = new WeakMap<AbortController, string>();
  private navigators: ((route: string, opts?: { live?: boolean }) => void)[] = [];
  private refreshers: (() => void)[] = [];
  private views = 0;
  /** A card cancel still on its way to the server: the next model turn waits for it. */
  private cancelSync: Promise<unknown> | null = null;
  /** open_page actions and live card routes already carried out. */
  private readonly navigated = new Set<string>();
  /** Cards a voice request created whose ask_leo result never reached the voice model (not heard yet). */
  private readonly unheardVoiceCards = new Set<string>();
  /** askLeoFromVoice requests run one after the other. */
  voiceQueue: Promise<unknown> = Promise.resolve();
  /** A voice request the voice model dropped while its answer was still running (VOICE_ABORT_DETACH). */
  detachedVoice: { text: string; result: Promise<AskLeoVoiceResult>; stop: () => void } | null = null;
  readonly storageKey: string;
  readonly convKey: string;
  readonly orgId: string | null;
  private convId: string;
  /** Where the model pick lives (per org); null: the org is not known, the pick is kept in memory only. */
  private readonly providerKey: string | null;
  /** The org's model ids from the last setProviders (null: not known yet). */
  private knownProviders: Set<string> | null = null;
  /** Dropped (sign-out, another user or org): nothing is written to storage any more. */
  private discarded = false;

  constructor(userId: string, orgId: string | null = null) {
    this.orgId = orgId;
    this.storageKey = chatStorageKey(userId, orgId);
    this.convKey = `${this.storageKey}:cid`;
    this.providerKey = orgId ? providerStoreKey(orgId) : null;
    // a pick saved under the old key could name another org's model (or a deleted one): never sent
    writeLocal(LEGACY_PROVIDER_STORE, null);
    this.convId = readConvId(this.convKey) ?? newConversationId();
    this.persistConvId();
    this.snap = { msgs: readStored(this.storageKey), phase: "idle", providerId: this.providerKey ? readLocal(this.providerKey) : null };
  }

  private persistConvId(): void {
    try {
      if (typeof window !== "undefined") sessionStorage.setItem(this.convKey, this.convId);
    } catch {}
  }

  /* ── snapshot ── */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = (): LeoSnapshot => this.snap;

  private emit(next: LeoSnapshot): void {
    this.snap = next;
    this.listeners.forEach((l) => l());
  }

  setMsgs(fn: (msgs: ChatMsg[]) => ChatMsg[]): void {
    const msgs = fn(this.snap.msgs);
    if (msgs === this.snap.msgs) return;
    this.emit({ ...this.snap, msgs });
    this.schedulePersist();
  }

  updateMsg(id: string, fn: (m: ChatMsg) => ChatMsg): void {
    this.setMsgs((all) => (all.some((m) => m.id === id) ? all.map((m) => (m.id === id ? fn(m) : m)) : all));
  }

  private setPhase(phase: Phase): void {
    if (phase === this.snap.phase) return;
    this.emit({ ...this.snap, phase });
    if (phase === "idle") this.flush();
  }

  setProvider = (id: string | null): void => {
    if (this.providerKey) writeLocal(this.providerKey, id);
    if (id !== this.snap.providerId) this.emit({ ...this.snap, providerId: id });
  };

  setProviders = (providers: readonly { id: string }[] | null | undefined, activeId?: string | null): void => {
    if (!providers) return;
    const ids = new Set(providers.map((p) => p?.id).filter((id): id is string => typeof id === "string" && !!id));
    if (activeId) ids.add(activeId);
    this.knownProviders = ids;
    const picked = this.snap.providerId;
    if (picked && !ids.has(picked)) this.setProvider(null);
  };

  /** The pick to send: never one the org's model list does not have. */
  private providerToSend(): string | null {
    const picked = this.snap.providerId;
    if (!picked) return null;
    if (this.knownProviders && !this.knownProviders.has(picked)) {
      this.setProvider(null);
      return null;
    }
    return picked;
  }

  latestOpenCardId = (): string | null => latestOpenCard(this.snap.msgs)?.card.action.id ?? null;

  /* ── registrations ── */

  registerNavigator = (fn: (route: string, opts?: { live?: boolean }) => void): (() => void) => {
    this.navigators.push(fn);
    return () => {
      this.navigators = this.navigators.filter((n) => n !== fn);
    };
  };

  registerRefresher = (fn: () => void): (() => void) => {
    this.refreshers.push(fn);
    return () => {
      this.refreshers = this.refreshers.filter((r) => r !== fn);
    };
  };

  registerView = (): (() => void) => {
    this.views++;
    this.viewListeners.forEach((l) => l());
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.views--;
      this.viewListeners.forEach((l) => l());
    };
  };

  hasView(): boolean {
    return this.views > 0;
  }

  onViewChange(fn: () => void): () => void {
    this.viewListeners.add(fn);
    return () => {
      this.viewListeners.delete(fn);
    };
  }

  markVoiceCardUnheard = (id: string): void => {
    this.unheardVoiceCards.add(id);
  };
  markVoiceCardHeard = (id: string): void => {
    this.unheardVoiceCards.delete(id);
  };
  isVoiceCardUnheard = (id: string): boolean => this.unheardVoiceCards.has(id);

  /* ── streams ── */

  private beginStream(): AbortController {
    this.ctrl?.abort();
    this.ctrl = new AbortController();
    this.setPhase("streaming");
    return this.ctrl;
  }

  private endStream(ctrl: AbortController): void {
    // an older stream ending late (after "New chat" started another one) never ends the newer stream's phase
    if (this.ctrl !== ctrl) return;
    this.ctrl = null;
    if (this.snap.phase === "streaming") this.setPhase("idle");
  }

  /** Stop the in-flight answer. A card execution is never aborted. */
  abort(notice?: string): void {
    if (this.ctrl && notice) this.abortNotices.set(this.ctrl, notice);
    this.ctrl?.abort();
  }

  stop = (): void => this.abort(STOPPED_NOTICE);

  isStreaming(ctrl?: AbortController | null): boolean {
    return this.ctrl !== null && (ctrl === undefined || this.ctrl === ctrl);
  }

  get streamController(): AbortController | null {
    return this.ctrl;
  }

  /** "New chat". Never in the middle of a card execution (its result must land in this conversation). */
  reset = (): void => {
    if (this.snap.phase === "executing") return;
    this.abort(STOPPED_NOTICE);
    this.ctrl = null;
    this.cancelPersist();
    this.unheardVoiceCards.clear();
    clearLiveCards();
    this.convId = newConversationId();
    this.persistConvId();
    this.emit({ ...this.snap, msgs: [], phase: "idle" });
    try {
      sessionStorage.removeItem(this.storageKey);
    } catch {
      /* storage unavailable */
    }
  };

  /** Drop the conversation without writing it back (sign-out / another user or org), now and later. */
  discard(): void {
    this.discarded = true;
    this.abort();
    this.cancelPersist();
    this.emit({ ...this.snap, msgs: [], phase: "idle" });
  }

  /* ── persistence ── */

  cancelPersist(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedulePersist(): void {
    if (this.discarded || this.timer !== null || typeof window === "undefined") return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, PERSIST_DELAY_MS);
  }

  /** Write the conversation to sessionStorage now (also on idle and page hide). */
  flush(): void {
    this.cancelPersist();
    if (this.discarded || typeof window === "undefined") return;
    try {
      if (!this.snap.msgs.length) sessionStorage.removeItem(this.storageKey);
      else sessionStorage.setItem(this.storageKey, JSON.stringify(toStorable(this.snap.msgs)));
    } catch {
      /* storage unavailable or full: the in-memory conversation is unaffected */
    }
  }

  /* ── cards ── */

  /** Open the action's page live in front of the user once per key. */
  private navigateLive(routeRaw: unknown, key: string): void {
    const route = safeInternalRoute(routeRaw);
    if (!route || typeof window === "undefined") return;
    if (this.navigated.has(key)) return;
    this.navigated.add(key);
    if (this.navigated.size > NAVIGATED_MAX) this.navigated.delete(this.navigated.values().next().value as string);
    const navigate = this.navigators[this.navigators.length - 1];
    if (!navigate) return;
    const here = (window.location.pathname || "/") + (window.location.search || "");
    if (here === route) return;
    try {
      navigate(route, { live: true });
    } catch {
      /* ignore navigation error */
    }
  }

  /** Automatically advance to the next queued task while keeping phase locked until it lands. */
  private async runQueuedTask(task: QueuedTask, after: "completed" | "cancelled"): Promise<void> {
    const userMsg: ChatMsg = { id: uid(), role: "user", content: queuedTaskNote(task, after), at: Date.now(), queued: task };
    await this.streamTurn(userMsg, { managePhase: false });
  }

  /** Execute the open card `cardId` (Confirm button, Retry, or a typed / spoken confirmation). */
  confirm = async (cardId: string): Promise<void> => {
    const snap = this.snap;
    if (snap.phase !== "idle") return; // one thing at a time: no double execution from a double click
    const open = latestOpenCard(snap.msgs);
    if (!open || open.card.action.id !== cardId) return; // only the most recent open card is confirmable
    const card = open.card;

    if (isExpiredCard(card)) {
      // prepared long ago: the data may have changed since, so it is not executed (the server refuses it too)
      settleLiveCard(cardId, "cancelled");
      this.setMsgs((ms) => [...patchCard(ms, cardId, { status: "superseded", message: STALE_CARD_MESSAGE }), resultMessage("failed", STALE_CARD_MESSAGE, card.action.title)]);
      return;
    }

    this.setPhase("executing");
    this.setMsgs((ms) => patchCard(ms, cardId, { status: "executing", message: undefined }));
    let queued: QueuedTask | null = null;
    try {
      const outcome = await executeCard(cardId);
      if (outcome.status === "completed") {
        const route = safeInternalRoute(outcome.route) ?? card.action.route ?? null;
        const text = outcome.duplicate ? `${DUPLICATE_NOTE}\n${outcome.message}` : outcome.message;
        settleLiveCard(cardId, "executed");
        this.setMsgs((ms) => [
          ...patchCard(ms, cardId, { status: "completed", message: outcome.message, resultRoute: route, outcomeUnknown: undefined }),
          resultMessage("completed", text, card.action.title),
        ]);
        // every open page refetches what it shows
        void queryClient?.invalidateQueries();
        this.refreshers.forEach((r) => { try { r(); } catch {} });
        if (route) this.navigateLive(route, `done:${cardId}@${route}`);
        if (!outcome.duplicate) queued = nextQueuedTask(outcome.queue);
      } else if (outcome.retryable === false) {
        // the server will never run this card (closed, expired, not this member's, no permission, invalid):
        // it closes with no Retry, and the history tells the model it is no longer waiting
        this.unheardVoiceCards.delete(cardId);
        settleLiveCard(cardId, "cancelled");
        this.setMsgs((ms) => [
          ...patchCard(ms, cardId, { status: "superseded", message: outcome.message, outcomeUnknown: undefined }),
          resultMessage("failed", outcome.message, card.action.title),
        ]);
      } else {
        this.setMsgs((ms) => [
          ...patchCard(ms, cardId, { status: "failed", message: outcome.message, outcomeUnknown: outcome.unknown ? true : undefined }),
          resultMessage("failed", outcome.message, card.action.title),
        ]);
      }
    } catch {
      const message = "Something went wrong while showing the result. Press Retry: a finished action is not run twice.";
      this.setMsgs((ms) => patchCard(ms, cardId, { status: "failed", message, outcomeUnknown: true }));
      queued = null;
    }
    try {
      if (queued) await this.runQueuedTask(queued, "completed");
    } finally {
      this.setPhase("idle");
    }
  };

  /** Cancel the open card `cardId` (button, typed or spoken "cancel"). Nothing is written. */
  cancel = async (cardId: string, opts: { all?: boolean } = {}): Promise<void> => {
    if (this.snap.phase !== "idle") return;
    const ref = findCard(this.snap.msgs, cardId);
    if (!ref || !isOpenCard(ref.card)) return;
    const meta = ref.card.action.queue;
    const queuedCard = !!(meta && meta.next && meta.position < meta.total);
    settleLiveCard(cardId, "cancelled");
    this.setMsgs((ms) => [
      ...patchCard(ms, cardId, { status: "cancelled" }),
      resultMessage("cancelled", opts.all && queuedCard ? QUEUE_STOPPED_MESSAGE : CANCELLED_MESSAGE, ref.card.action.title),
    ]);
    this.unheardVoiceCards.delete(cardId);
    // the server closes its row too; the next model turn waits for it (fire and forget unless advancing a queue)
    const sync: Promise<LeoCancelResult | null> = leoFetch(`/assistant/actions/${encodeURIComponent(cardId)}/cancel`, {
      method: "POST",
      body: "{}",
    })
      .then(async (r) => (r.ok ? (((await r.json()) as { data?: LeoCancelResult }).data ?? null) : null))
      .catch(() => null);
    this.cancelSync = sync;
    void sync.finally(() => {
      if (this.cancelSync === sync) this.cancelSync = null;
    });
    if (!meta || opts.all) return;
    this.setPhase("executing");
    try {
      const res = await sync;
      const queued = nextQueuedTask(res?.queue);
      if (queued) await this.runQueuedTask(queued, "cancelled");
    } finally {
      this.setPhase("idle");
    }
  };

  /* ── open_page ── */

  /** An `open_page` action: a chip on the message and one navigation per action id. */
  private onOpenPage(botId: string, action: LeoOpenPageAction): void {
    if (action.id && this.navigated.has(action.id)) return;
    const route = safeInternalRoute(action.route);
    if (!route) {
      this.updateMsg(botId, (m) => ({ ...m, notices: [...(m.notices ?? []), OPEN_PAGE_FORBIDDEN_NOTICE] }));
      return;
    }
    if (action.id) {
      this.navigated.add(action.id);
      if (this.navigated.size > NAVIGATED_MAX) this.navigated.delete(this.navigated.values().next().value as string);
    }
    const label = String(action.label || "Page").trim().slice(0, 80) || "Page";
    this.updateMsg(botId, (m) => ({ ...m, pageLink: { label, route } }));
    const navigate = this.navigators[this.navigators.length - 1];
    if (!navigate || typeof window === "undefined") {
      // no chat mounted to navigate: nothing opened; the chip stays clickable
      this.updateMsg(botId, (m) => ({ ...m, notices: [...(m.notices ?? []), OPEN_PAGE_SKIPPED_NOTICE] }));
      return;
    }
    const here = window.location.pathname + window.location.search;
    if (here === route) return;
    try {
      navigate(route);
    } catch {
      this.updateMsg(botId, (m) => ({ ...m, notices: [...(m.notices ?? []), OPEN_PAGE_SKIPPED_NOTICE] }));
    }
  }

  private onAction(botId: string, action: LeoAction): void {
    if (!action || typeof action !== "object") return;
    if (action.kind === "card") {
      if (!action.id) return;
      this.setMsgs((ms) => addActionCard(ms, botId, action));
      publishLiveCard(action);
      if (action.route) this.navigateLive(action.route, `card:${action.id}@${action.route.split(/[?#]/)[0]}`);
    } else if (action.kind === "draft") {
      publishLiveDraft(action);
      if (action.route) this.navigateLive(action.route, `draft:${action.id}:${action.activeField ?? "done"}`);
    } else if (action.kind === "open_page") {
      this.onOpenPage(botId, action);
    } else if (action.kind === "quick_replies") {
      const chips = sanitizeChips(action.chips);
      if (chips.length) this.updateMsg(botId, (m) => ({ ...m, chips }));
    }
  }

  /* ── sending ── */

  /**
   * Post a message (typed, a chip, a starter, or a request from voice: `via: "voice"`). A short pure
   * "confirm" / "cancel" right after the card answers it locally, without a model call. Resolves when the turn is over.
   */
  send = async (text: string, opts: { via?: "voice" } = {}): Promise<void> => {
    const q = String(text ?? "").trim();
    if (!q) return;
    const snap = this.snap; // always the current conversation
    if (snap.phase !== "idle") return;
    const fromVoice = opts.via === "voice";
    const mark: Partial<ChatMsg> = fromVoice ? { via: "voice" } : {};

    const stopAll = resolveCancelAll(snap.msgs, q);
    if (stopAll) {
      this.setMsgs((ms) => [...ms, { id: uid(), role: "user", content: q, at: Date.now(), local: true, ...mark }]);
      await this.cancel(stopAll.cardId, { all: true });
      return;
    }

    if (fromVoice) {
      // spoken: only an EXPLICIT "confirm kar do" executes; a bare "haan" / "ok" gets a reminder
      const spoken = resolveVoiceCardReply(snap.msgs, q);
      if (spoken) {
        const said: ChatMsg = { id: uid(), role: "user", content: q, at: Date.now(), local: true, ...mark };
        if (spoken.kind === "remind") {
          this.setMsgs((ms) => remindOpenCard(ms, spoken.cardId, said));
          return;
        }
        if (spoken.kind === "confirm" && this.isVoiceCardUnheard(spoken.cardId)) {
          // the card came up inside a voice request whose answer never reached the voice model: read it out first
          const ref = findCard(snap.msgs, spoken.cardId);
          const summary = ref ? ref.card.action.summary || ref.card.action.title || "" : "";
          this.setMsgs((ms) => remindOpenCard(ms, spoken.cardId, said, unheardCardReminder(summary)));
          return;
        }
        this.setMsgs((ms) => [...ms, said]);
        if (spoken.kind === "confirm") await this.confirm(spoken.cardId);
        else await this.cancel(spoken.cardId);
        return;
      }
    } else {
      const typed = resolveTypedConfirmation(snap.msgs, q);
      if (typed) {
        this.setMsgs((ms) => [...ms, { id: uid(), role: "user", content: q, at: Date.now(), local: true }]);
        if (typed.intent === "confirm") await this.confirm(typed.cardId);
        else await this.cancel(typed.cardId);
        return;
      }
    }

    await this.streamTurn({ id: uid(), role: "user", content: q, at: Date.now(), ...mark });
  };

  /** One model turn for `userMsg`: stream Leo's answer into a new assistant message. */
  private async streamTurn(userMsg: ChatMsg, opts: { managePhase?: boolean } = {}): Promise<void> {
    const managePhase = opts.managePhase !== false;
    const bot: ChatMsg = { id: uid(), role: "assistant", content: "", at: Date.now(), tools: [], notices: [], streaming: true };
    const history = buildHistory([...this.snap.msgs, userMsg]);
    const providerId = this.providerToSend();
    this.setMsgs((ms) => [...ms, userMsg, bot]);
    const ctrl = this.beginStream();
    let afterTool = false;

    const onEvent = (e: StreamEvent) => {
      if (e.type === "text") {
        const sep = afterTool ? "\n\n" : "";
        afterTool = false;
        this.updateMsg(bot.id, (m) => ({ ...m, content: m.content + (m.content && sep ? sep : "") + e.delta }));
      } else if (e.type === "retract") {
        const n = e.chars;
        this.updateMsg(bot.id, (m) => ({ ...m, content: m.content.slice(0, Math.max(0, m.content.length - n)) }));
      } else if (e.type === "tool") {
        afterTool = true;
        const chip = typeof e.ok === "boolean" ? { name: e.name, label: e.label, ok: e.ok } : { name: e.name, label: e.label };
        this.updateMsg(bot.id, (m) => ({ ...m, tools: [...(m.tools ?? []), chip] }));
      } else if (e.type === "proposal") {
        this.updateMsg(bot.id, (m) => ({ ...m, proposal: { week: e.week, items: e.items } }));
      } else if (e.type === "notice") {
        this.updateMsg(bot.id, (m) => ({ ...m, notices: [...(m.notices ?? []), e.message] }));
      } else if (e.type === "error") {
        this.updateMsg(bot.id, (m) => ({ ...m, error: e.message || "Something went wrong." }));
      } else if (e.type === "action") {
        this.onAction(bot.id, e.action);
      }
    };

    try {
      // a card cancelled just before must have reached the server first
      const cancelSync = this.cancelSync;
      if (cancelSync) {
        this.cancelSync = null;
        await cancelSync;
      }
      if (ctrl.signal.aborted) throw abortError();
      // YogaOS: the AI service is chosen on the API server (env), so no model id is sent
      const post = (_pid: string | null) =>
        leoFetch("/assistant/chat", {
          method: "POST",
          body: JSON.stringify({ messages: history, conversationId: this.convId, page: window.location.pathname }),
          signal: ctrl.signal,
        });
      let res = await post(providerId);
      let j: unknown = null;
      if (!res.ok && res.status === 400 && providerId) {
        j = await res.json().catch(() => ({}));
        if (UNKNOWN_MODEL_RE.test(apiErrorMessage(j, ""))) {
          // the saved pick is gone (deleted by an admin, or another org's model): forget it, use the active model
          if (this.snap.providerId === providerId) this.setProvider(null);
          j = null;
          res = await post(null);
        }
      }
      if (!res.ok || !res.body) {
        j ??= await res.json().catch(() => ({}));
        let message = apiErrorMessage(j, `Request failed (${res.status})`);
        const retryAfter = Number(res.headers.get("retry-after"));
        if (res.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) message = `${message} Try again in about ${Math.ceil(retryAfter / 60)} min.`;
        throw new Error(message);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const drain = () => {
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let e: StreamEvent;
          try {
            e = JSON.parse(line) as StreamEvent;
          } catch {
            continue;
          }
          if (e && typeof e === "object") onEvent(e);
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        drain();
      }
      buf += dec.decode();
      if (buf.trim()) {
        buf += "\n";
        drain();
      }
    } catch (err) {
      if (isAbort(err)) {
        const notice = this.abortNotices.get(ctrl) ?? STOPPED_NOTICE;
        this.updateMsg(bot.id, (m) => ({ ...m, notices: [...(m.notices ?? []), notice] }));
      } else {
        const message = err instanceof TypeError ? NETWORK_CHAT_MESSAGE : err instanceof Error ? err.message : String(err);
        this.updateMsg(bot.id, (m) => ({ ...m, error: message }));
      }
    } finally {
      // the card already shows its summary: a repeat of it at the end of the text is dropped
      this.updateMsg(bot.id, (m) => ({ ...m, streaming: false, content: stripCardEcho(m.content, !!m.cards?.length) }));
      if (managePhase) this.endStream(ctrl);
      else if (this.ctrl === ctrl) this.ctrl = null;
    }
  }
}

/**
 * POST /api/ai/actions/:id/execute. Never throws: a network or HTTP failure is a retryable error. `unknown`:
 * no answer from the action itself (network error, server or gateway failure), so the card may have run.
 * `retryable: false` comes only from the server: the card can never run.
 */
async function executeCard(cardId: string): Promise<LeoExecuteResult & { unknown?: boolean }> {
  let res: Response;
  try {
    res = await leoFetch(`/assistant/actions/${encodeURIComponent(cardId)}/execute`, {
      method: "POST",
      body: "{}",
    });
  } catch {
    return { status: "error", message: NETWORK_EXECUTE_MESSAGE, retryable: true, unknown: true };
  }
  const raw: unknown = await res.json().catch(() => null);
  const json = ((raw as { data?: unknown } | null)?.data ?? null) as { status?: string; message?: unknown; route?: unknown; duplicate?: unknown; error?: unknown; retryable?: unknown } | null;
  if (!res.ok) {
    const failed = res.status >= 500;
    const message = apiErrorMessage(raw, failed ? NETWORK_EXECUTE_MESSAGE : REJECTED_EXECUTE_MESSAGE);
    return { status: "error", message, retryable: true, ...(failed ? { unknown: true } : {}) };
  }
  if (json && json.status === "completed") {
    return { status: "completed", message: String(json.message ?? "Done."), route: typeof json.route === "string" ? json.route : null, duplicate: json.duplicate === true, queue: (json as { queue?: LeoQueueResult | null }).queue ?? null };
  }
  return { status: "error", message: (json && typeof json.message === "string" && json.message) || REJECTED_EXECUTE_MESSAGE, retryable: json?.retryable !== false };
}

/* ───────────── one store per user ───────────── */

/** One store per signed-in user (the voice bridge only knows the user id); each store knows its org. */
const stores = new Map<string, ChatStore>();
let lifecycleBound = false;

function chatStorageKey(userId: string, orgId: string | null): string {
  return orgId ? `${STORE_PREFIX}${userId}:${orgId}` : `${STORE_PREFIX}${userId}`;
}

/** Discard every store and stored conversation except the one under `keepKey`. */
function dropChats(keepKey?: string): void {
  stores.forEach((store, id) => {
    if (keepKey !== undefined && store.storageKey === keepKey) return;
    store.discard();
    stores.delete(id);
  });
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(STORE_PREFIX) && k !== keepKey) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Forget conversations in memory and in sessionStorage: all of them, or all but `keepUserId`'s current one.
 * Every sign-out calls it before leaving the page (the stores are dropped, so the pagehide flush writes
 * nothing), so the next person on a shared machine cannot read the previous user's chat.
 */
export function clearLeoChats(keepUserId?: string): void {
  if (keepUserId === undefined) return dropChats();
  dropChats(stores.get(keepUserId)?.storageKey ?? chatStorageKey(keepUserId, null));
}

function getStore(userId: string, orgId?: string | null): ChatStore {
  let store = stores.get(userId);
  // the same user, now signed in to another org on this tab: that org's conversation, never the old one
  if (store && orgId && store.orgId !== orgId) store = undefined;
  if (!store) {
    const org = orgId || null;
    // another person (or org) on this tab: the previous conversation must not linger
    dropChats(chatStorageKey(userId, org));
    store = new ChatStore(userId, org);
    stores.set(userId, store);
  }
  if (!lifecycleBound && typeof window !== "undefined") {
    lifecycleBound = true;
    // a reload / tab close in the middle of an answer still keeps what arrived so far
    window.addEventListener("pagehide", () => stores.forEach((s) => s.flush()));
  }
  return store;
}

export function getLeoStore(userId: string, orgId?: string | null): LeoStore {
  return getStore(userId, orgId);
}

const EMPTY: LeoSnapshot = Object.freeze({ msgs: [], phase: "idle", providerId: null }) as LeoSnapshot;
const getServerSnapshot = (): LeoSnapshot => EMPTY;

/** The signed-in user's chat (only under the app layout: uses useMe). */
export function useLeo(): { snap: LeoSnapshot; store: LeoStore } {
  const me = useMe();
  const orgId = me.org?.id ?? null;
  const store = useMemo(() => getStore(me.user.id, orgId), [me.user.id, orgId]);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
  return { snap, store };
}

/* ───────────── realtime voice bridge ───────────── */

function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

function waitUntil(check: () => boolean, subscribe: (l: () => void) => () => void, signal: AbortSignal, timeoutMs: number, onTimeout: () => Error): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  if (check()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (err?: Error) => {
      clearTimeout(timer);
      unsubscribe();
      signal.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => finish(abortError());
    const unsubscribe = subscribe(() => {
      if (check()) finish();
    });
    const timer = setTimeout(() => finish(onTimeout()), timeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** The card a voice result reported as waiting (result object -> card id). */
const reportedVoiceCards = new WeakMap<AskLeoVoiceResult, string>();

async function runVoiceTurn(store: ChatStore, q: string, signal: AbortSignal): Promise<AskLeoVoiceResult> {
  const idle = () => store.getSnapshot().phase === "idle";
  const busy = () => new VoiceBridgeError("busy", "Leo is still busy with the previous request.");
  await waitUntil(idle, store.subscribe, signal, VOICE_IDLE_WAIT_MS, busy);

  if (!store.hasView()) {
    // no chat on screen: open the assistant panel (the cards must be visible to be confirmed)
    if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));
    await waitUntil(
      () => store.hasView(),
      (l) => store.onViewChange(l),
      signal,
      VOICE_VIEW_WAIT_MS,
      () => new VoiceBridgeError("chat_unavailable", "The assistant chat is not available."),
    );
    await waitUntil(idle, store.subscribe, signal, VOICE_IDLE_WAIT_MS, busy);
  }

  const before = store.getSnapshot().msgs;
  // the answer stream this request starts (only ours: the chat was idle when it was sent)
  let streamCtrl: AbortController | null = null;
  const unsubscribe = store.subscribe(() => {
    if (!streamCtrl && store.getSnapshot().phase === "streaming") streamCtrl = store.streamController;
  });
  const sending = store.send(q, { via: "voice" });
  const finished = sending.then(() => {
    const after = store.getSnapshot().msgs;
    const summary = summarizeVoiceTurn(before, after);
    if (!summary) throw busy();
    // the card this request left waiting is "heard" only once this result reaches the voice model
    const open = summary.pendingCard ? latestOpenCard(after) : null;
    if (open) {
      store.markVoiceCardUnheard(open.card.action.id);
      reportedVoiceCards.set(summary, open.card.action.id);
    }
    return summary;
  });
  finished.catch(() => undefined);
  // Cancelling a voice request stops its answer stream (a card execution is never aborted), except when the
  // voice model only dropped the call (VOICE_ABORT_DETACH): the answer then goes on in the chat, and a repeat
  // of the question joins it (askLeoFromVoice) instead of showing "Stopped." and asking again.
  const stopStream = (notice: string) => {
    if (streamCtrl && store.isStreaming(streamCtrl)) store.abort(notice);
  };
  const onAbort = () => {
    if (signal.reason === VOICE_ABORT_DETACH && !idle()) {
      const entry = { text: q, result: finished, stop: () => stopStream(VOICE_SUPERSEDED_NOTICE) };
      store.detachedVoice = entry;
      void finished
        .catch(() => undefined)
        .finally(() => {
          if (store.detachedVoice === entry) store.detachedVoice = null;
        });
      return;
    }
    stopStream(VOICE_STOPPED_NOTICE);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    await raceAbort(sending, signal);
  } finally {
    unsubscribe();
    signal.removeEventListener("abort", onAbort);
  }
  return finished;
}

/**
 * Leo's realtime voice asks the text agent (ONE BRAIN): `text` is posted into the user's chat exactly like a
 * typed message (marked `via: "voice"`), so the history and cards are shared; an explicit "haan confirm kar do"
 * right after a card executes it locally. Resolves when Leo's turn ends with the reply, the card now waiting
 * (if any) and the execution result (if any). Aborting `signal` stops the answer stream, never a card execution
 * that already started. Requests run one after the other.
 */
export function askLeoFromVoice(userId: string, text: string, signal: AbortSignal): Promise<AskLeoVoiceResult> {
  const q = String(text || "").trim();
  if (signal.aborted) return Promise.reject(abortError());
  if (!q) return Promise.reject(new VoiceBridgeError("empty", "Nothing to send."));
  const store = getStore(userId);
  // delivered to the voice model: the card it reports has been heard now (an aborted call delivers nothing)
  const delivered = (r: AskLeoVoiceResult): AskLeoVoiceResult => {
    const id = reportedVoiceCards.get(r);
    if (id) store.markVoiceCardHeard(id);
    return r;
  };
  const detached = store.detachedVoice;
  if (detached) {
    // the same question again (the voice model dropped it while a slow answer was running): wait for that answer
    if (similarVoiceRequest(detached.text, q)) return raceAbort(detached.result, signal).then(delivered);
    // the user moved on: the dropped answer stops (with a clear notice) and the new request runs
    store.detachedVoice = null;
    detached.stop();
  }
  const run = store.voiceQueue.catch(() => undefined).then(() => runVoiceTurn(store, q, signal));
  store.voiceQueue = run.catch(() => undefined);
  return raceAbort(run, signal).then(delivered);
}
