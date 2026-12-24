"use client";
/**
 * Assistant Leo: the chat (ported from the hotel app's AssistantChat, same gold look and behaviour).
 *
 * Two variants: "panel" fills the floating panel of the launcher (LeoLauncher), "page" is the full-height
 * chat of /assistant with its own header. Both show the same conversation: it lives in the per-user chat
 * store (./store), not in component state, so an answer or a card execution in flight survives a remount,
 * navigation and a reload (sessionStorage).
 *
 * Writes: the model only PREPARES a write, which arrives as a confirmation card. Nothing changes until the
 * user confirms (button, a short "confirm" typed right after the card, or an explicit spoken confirm); the
 * store then posts /api/ai/actions/:id/execute and the card shows "Done" only after the server said so.
 *
 * Voice: the composer's gold voice button (shown while nothing is typed; it becomes Send once there is text)
 * opens voice mode (useLeoVoice). What the user says arrives in THIS conversation through the store
 * (askLeoFromVoice), and the composer is replaced by the voice dock (LeoVoicePanel) while a session is open.
 */
import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowUp, ArrowUpRight, AudioLines, CalendarDays, Check, Copy, Database, FolderKanban, GitBranch,
  Info, ListTodo, Loader2, MessageSquarePlus, Mic, RefreshCw, Settings, Square, Target, X,
} from "lucide-react";
import { Avatar, Button, Select, Skeleton } from "@/components/ui";
import { useMe } from "@/components/providers";
import { Markdown } from "@/components/assistant/markdown";
import { useLeoStatus } from "@/lib/leo/useLeoStatus";
import { cn } from "@/lib/utils";
import { useLeoVoice } from "@/lib/voice/useLeoVoice";
import { useVoiceStatus } from "@/lib/voice/useVoiceStatus";
import { ActionCardView, ActionResult, EM_DASH_RE, isInternalRoute } from "./ActionCards";
import { LeoMark, LeoThinking } from "./LeoMark";
import { LeoVoicePanel } from "./LeoVoicePanel";
import { QuickReplies } from "./QuickReplies";
import { stripAppNotes } from "./app-notes";
import { useLeo, type ChatMsg } from "./store";
import { isVoiceActive, leoMarkStateFor, voiceErrorCopy } from "./voice-copy";

export type LeoChatVariant = "panel" | "page";

export type AiStatus = {
  configured: boolean; enabled: boolean; model: string | null; canManage?: boolean;
  providers?: { id: string; label: string; model: string; kind: string }[]; activeProviderId?: string | null;
};
export const AI_STATUS_KEY = ["ai", "status"] as const;

/** One short line, so it never wraps inside the composer. */
export const COMPOSER_PLACEHOLDER = "Ask Leo anything…";
/** The composer's voice-mode button (shown while nothing is typed; it becomes Send once there is text). */
export const VOICE_BUTTON_LABEL = "Talk to Leo (voice)";
const AI_SETTINGS_PATH = "/settings/ai";
const ORG_SETTINGS_PATH = "/settings";

/** Round icon buttons of the composer (bigger touch target on phones, visible keyboard focus). */
const COMPOSER_ICON_BTN =
  "flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-leo-surface sm:h-8 sm:w-8";

/* ───────────── greeting and starters ───────────── */

/** A random greeting that fits the time of day (local clock). {n} = first name. */
const GREETINGS: { from: number; to: number; lines: string[] }[] = [
  { from: 5, to: 11, lines: ["Good morning, {n}", "Rise and shine, {n}", "Morning, {n}! Coffee first?", "Fresh start today, {n}", "Early bird mode, {n}"] },
  { from: 12, to: 16, lines: ["Good afternoon, {n}", "Afternoon, {n}", "Hope lunch was good, {n}", "Halfway through the day, {n}", "Post-lunch push, {n}?"] },
  { from: 17, to: 20, lines: ["Good evening, {n}", "Evening, {n}", "Winding down, {n}?", "Golden hour, {n}", "One last check for today, {n}?"] },
  { from: 21, to: 23, lines: ["Working late, {n}?", "Evening shift, {n}", "Still at it, {n}?", "Late night planning, {n}?"] },
  { from: 0, to: 4, lines: ["Hello, night owl", "Burning the midnight oil, {n}?", "Can't sleep, {n}?", "Night owl mode, {n}", "Quiet hours, {n}"] },
];
const ANYTIME = ["What's on your mind, {n}?", "Back at it, {n}", "How can I help, {n}?", "Let's dig in, {n}"];
export function pickGreeting(name: string, hour: number, rnd = Math.random) {
  const slot = GREETINGS.find((g) => hour >= g.from && hour <= g.to) ?? GREETINGS[0];
  const pool = rnd() < 0.2 ? ANYTIME : slot.lines; // mostly time-based, sometimes a generic one
  return pool[Math.floor(rnd() * pool.length)].replace("{n}", name || "there");
}

type StarterGroup = { title: string; icon: ElementType; items: string[] };

/** Starter questions and requests for the studio team, picked by what the user can do. */
export function startersFor(can: (p: string) => boolean): StarterGroup[] {
  const desk = can("student:create");
  const money = can("billing:view_financials") || can("billing:record_payment");
  const yttc = can("institute:academics_manage");
  const store = can("institute:store_manage");
  return [
    { title: "Today at the studio", icon: CalendarDays, items: ["Aaj ka summary batao", "Aaj ki classes aur attendance dikhao", "Mark everyone present in today's morning class"] },
    { title: "Batches", icon: Target, items: ["Kaunse batches chal rahe hain aur fees kitni hai?", "Who is in the morning batch?", ...(desk ? ["Enroll Rahul in the morning batch"] : [])] },
    ...(desk
      ? [{ title: "Enquiries", icon: Target, items: ["Aaj kisko follow-up call karna hai?", "Add an enquiry: Priya Sharma, 9876543210, interested in morning hatha", "Make Priya Sharma a student"] }]
      : []),
    ...(money
      ? [{ title: "Fees & renewals", icon: ListTodo, items: ["Kiski fees baaki hai?", "Is mahine kitna collection hua?", "Mujhe kya kya confirm karna hai?"] }]
      : [{ title: "Open a page", icon: ArrowUpRight, items: ["Open the class schedule", "Students kholo", "Open enquiries"] }]),
    ...(yttc || store
      ? [{ title: yttc && store ? "YTTC & shop" : yttc ? "YTTC" : "Shop", icon: Target, items: [...(yttc ? ["YTTC trainees ki progress batao"] : []), ...(store ? ["Kaunsa product khatam ho raha hai?"] : [])] }]
      : []),
    { title: "Chats, help & reminders", icon: ListTodo, items: ["Mere naye messages dikhao", "Naya batch kaise banaye?", "Kal subah 10 baje fees check karna yaad dilana"] },
  ];
}

/* ───────────── entry: status gate ───────────── */

export type LeoChatProps = {
  variant?: LeoChatVariant;
  className?: string;
  /** Called when the user follows an in-app link inside the chat (the floating panel may close itself). */
  onNavigate?: () => void;
};

export function LeoChat({ variant = "page", className, onNavigate }: LeoChatProps) {
  const raw = useLeoStatus();
  const statusQuery = {
    ...raw,
    data: raw.data
      ? ({
          configured: raw.data.configured,
          enabled: !/turned off/i.test(raw.data.message ?? ""),
          model: raw.data.provider?.model ?? null,
          canManage: false,
          providers: raw.data.provider ? [{ id: "env", label: raw.data.provider.label, model: raw.data.provider.model, kind: "env" }] : [],
          activeProviderId: raw.data.provider ? "env" : null,
        } satisfies AiStatus)
      : undefined,
  };
  // the page fills the content area below the phone header (3rem) and the layout's py-6, so it never scrolls
  const size = variant === "page" ? "h-[calc(100dvh-6.5rem)] min-h-[420px] md:h-[calc(100dvh-3rem)]" : "h-full";
  const frame = cn("leo-theme flex flex-col overflow-hidden bg-leo-surface", size, variant === "page" && "rounded-lg border border-border", className);
  // setup / error states: one centred card, no empty bordered panel around it
  const stateFrame = cn("leo-theme flex flex-col overflow-y-auto p-4 sm:p-6", size, className);

  if (statusQuery.isLoading) {
    return (
      <div className={cn(frame, "gap-3 p-5")}>
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (statusQuery.isError || !statusQuery.data) {
    return (
      <div className={stateFrame}>
        <StateCard tone="error" title="Could not reach the assistant" body={statusQuery.error instanceof Error ? statusQuery.error.message : "Please try again in a moment."}>
          <Button size="sm" variant="outline" className="bg-leo-surface hover:bg-leo-surface-hover" onClick={() => statusQuery.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </StateCard>
      </div>
    );
  }
  const status = statusQuery.data;
  if (!status.enabled) return <div className={stateFrame}><SetupCard reason="disabled" canManage={!!status.canManage} onNavigate={onNavigate} /></div>;
  if (!status.configured) return <div className={stateFrame}><SetupCard reason="not_configured" canManage={!!status.canManage} onNavigate={onNavigate} /></div>;
  return <ChatSession status={status} frameClassName={frame} variant={variant} onNavigate={onNavigate} />;
}

/* ───────────── setup / error states ───────────── */

function StateCard({ tone, title, body, children }: { tone: "warning" | "error"; title: string; body: ReactNode; children?: ReactNode }) {
  return (
    <div className="m-auto w-full max-w-xl rounded-lg border border-border bg-leo-surface p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", tone === "error" ? "text-danger" : "text-warning")} />
        <div className="min-w-0 space-y-3 text-sm">
          <h2 className="font-semibold text-foreground">{title}</h2>
          <div className="text-muted-foreground">{body}</div>
          {children}
        </div>
      </div>
    </div>
  );
}

function SetupCard({ reason, canManage, onNavigate }: { reason: "disabled" | "not_configured"; canManage: boolean; onNavigate?: () => void }) {
  const link = (href: string, label: string) =>
    canManage ? (
      <Link href={href} onClick={onNavigate} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-leo-accent-hover">
        <Settings className="h-4 w-4" /> {label}
      </Link>
    ) : null;

  if (reason === "disabled") {
    return (
      <StateCard tone="warning" title="The AI assistant is turned off" body="Assistant Leo is switched off on this server (ASSISTANT_ENABLED=false). Ask your admin to turn it back on." />
    );
  }
  void link;
  return (
    <StateCard
      tone="warning"
      title="Assistant not set up yet"
      body={
        <div className="space-y-2">
          <p>Assistant Leo works with Google Gemini, Groq (free tier), any OpenAI-compatible API, a self-hosted model (Ollama, LM Studio), or Claude.</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Create an API key at <a className="text-primary underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>.</li>
            <li>Ask your admin to add <b className="text-foreground">AI_PROVIDER=gemini</b> and <b className="text-foreground">AI_API_KEY</b> to the API server&apos;s environment and restart it.</li>
            <li>For realtime voice, also add <b className="text-foreground">GEMINI_VOICE_API_KEY</b>.</li>
          </ol>
        </div>
      }
    >
      <p className="text-xs text-muted-foreground/80">Leo only works with data you are allowed to see, and it asks for your confirmation before changing anything.</p>
    </StateCard>
  );
}

/* ───────────── chat session ───────────── */

function ChatSession({ status, frameClassName, variant, onNavigate }: { status: AiStatus; frameClassName: string; variant: LeoChatVariant; onNavigate?: () => void }) {
  const me = useMe();
  const { snap, store } = useLeo();
  const { msgs, phase } = snap;
  const busy = phase !== "idle";
  const compact = variant === "panel";

  const [input, setInput] = useState("");
  // picked on the client (random + local time), so server and client renders never disagree
  const [greeting, setGreeting] = useState("");
  useEffect(() => { setGreeting(pickGreeting(me.member.name.split(" ")[0], new Date().getHours())); }, [me.member.name]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // a mounted chat view: a voice request opens the floating panel only when no chat is on screen
  useEffect(() => store.registerView(), [store]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs]);

  /* ── model picker (page header) ── */
  const providers = status.providers ?? [];
  const providerId = providers.some((p) => p.id === snap.providerId) ? snap.providerId : (status.activeProviderId ?? null);
  const activeProvider = providers.find((p) => p.id === providerId) ?? providers[0];
  // the saved model pick is checked against the org's current model list (a removed model is never sent)
  useEffect(() => {
    store.setProviders(status.providers, status.activeProviderId);
  }, [store, status.providers, status.activeProviderId]);

  /* ── voice mode: one engine per user and tab, owned by the launcher (it outlives this mount) ── */
  const voice = useLeoVoice();
  const voiceOn = isVoiceActive(voice.snapshot.state);
  const voiceStatus = useVoiceStatus();
  const vs = voiceStatus.data as unknown as { enabled?: boolean; configured?: boolean } | undefined;
  // an admin switched Leo Voice off: no mic (an unknown status still shows it; the engine reports errors)
  const voiceAllowed = vs?.enabled !== false;
  const voiceUnsupported = !voice.supported.browser && (!voice.supported.gemini || vs?.configured === false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const startVoice = () => {
    if (voiceUnsupported) {
      setVoiceNotice(voiceErrorCopy({ code: "unsupported" }).body);
      return;
    }
    setVoiceNotice(null);
    // started inside the click: browsers only open the mic / audio output from a user gesture
    void voice.start().catch(() => undefined);
  };
  const voiceOnRef = useRef(voiceOn);
  // leaving voice mode puts the cursor back in the composer
  useEffect(() => {
    if (voiceOnRef.current && !voiceOn) boxRef.current?.focus();
    voiceOnRef.current = voiceOn;
  }, [voiceOn]);

  const clearComposer = () => {
    setInput("");
    if (boxRef.current) boxRef.current.style.height = "auto";
  };

  /** `quiet`: do not focus the composer afterwards (a chip tap on a phone must not pop up the keyboard). */
  const send = async (text: string, quiet = false) => {
    const q = text.trim();
    if (!q || busy) return;
    clearComposer();
    await store.send(q);
    if (!quiet && !voiceOnRef.current) boxRef.current?.focus();
  };

  const newChat = () => {
    store.reset();
    clearComposer();
    boxRef.current?.focus();
  };

  const openCardId = phase === "idle" ? store.latestOpenCardId() : null;
  const last = msgs[msgs.length - 1];
  const chipsMsgId = phase === "idle" && last && last.role === "assistant" && last.chips?.length && !last.streaming ? last.id : null;
  let lastResultIdx = -1;
  msgs.forEach((m, i) => { if (m.kind === "action_result") lastResultIdx = i; });

  const empty = msgs.length === 0;
  const pad = compact ? "px-3" : "px-4 sm:px-5";
  const hasText = input.trim().length > 0;
  const starters = startersFor(me.can);

  return (
    <div className={frameClassName}>
      {/* header: full page only (the floating panel has its own header with New chat / Full page / Close) */}
      {!compact && (
        <div className={cn("flex items-center justify-between gap-3 border-b border-border bg-leo-surface/50 py-3 backdrop-blur-xs", pad)}>
          <div className="flex min-w-0 items-center gap-3">
            <LeoMark size={40} state={busy ? "thinking" : voiceOn ? leoMarkStateFor(voice.snapshot.state) : "idle"} />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold leading-tight text-foreground sm:text-base">
                Assistant <span className="leo-gold-text leo-gold-text--on-light">Leo</span>
              </h1>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {providers.length > 1 ? (
              <Select value={providerId ?? ""} onChange={(e) => store.setProvider(e.target.value || null)} disabled={busy} aria-label="AI model" className="h-8 w-auto min-w-0 max-w-40 rounded-full text-xs sm:max-w-60">
                {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </Select>
            ) : activeProvider ? (
              <span className="hidden max-w-60 items-center gap-1.5 truncate rounded-full border border-border bg-leo-surface px-2.5 py-1 text-xs text-muted-foreground md:inline-flex" title={`${activeProvider.label} · ${activeProvider.model}`}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />{activeProvider.label}
              </span>
            ) : null}
            {!empty && (
              <Button size="sm" variant="outline" className="shrink-0 rounded-full bg-leo-surface hover:bg-leo-surface-hover" onClick={newChat} disabled={busy} title="Start a new chat">
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New chat</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* messages */}
      <div className="flex-1 overflow-y-auto overscroll-contain bg-background/40" aria-live="polite">
        {empty ? (
          <div className={cn("mx-auto flex min-h-full max-w-3xl flex-col justify-center py-8", pad)}>
            <div className="pb-2 pt-2 text-center">
              <div className="mx-auto mb-4 flex justify-center">
                <LeoMark size={compact ? 64 : 76} label="Assistant Leo" />
              </div>
              <h2 className={cn("min-h-8 font-bold tracking-tight text-foreground", compact ? "text-xl" : "text-2xl sm:text-3xl")}>{greeting}</h2>
              <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
                I&apos;m Leo. Ask me about today&apos;s classes and attendance, batches and fees, students, enquiries, YTTC, shop orders or teacher pay, how to do something in the app, or tell me what to do. I show a confirmation card before changing anything.
              </p>
            </div>
            <div className={cn("mt-6 grid gap-4", !compact && "sm:grid-cols-2")}>
              {starters.map((g) => (
                <div key={g.title} className="flex flex-col rounded-2xl border border-border/80 bg-leo-surface p-4 shadow-xs transition-all hover:border-primary/40 hover:shadow-sm sm:p-5">
                  <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                    <g.icon className="h-4 w-4 text-primary" />
                    <span>{g.title}</span>
                  </p>
                  <div className="flex flex-col gap-1">
                    {g.items.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void send(q)}
                        className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm text-foreground/80 transition-colors hover:bg-leo-surface-2 hover:text-foreground"
                      >
                        <span className="font-normal">{q}</span>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground/80 opacity-0 transition-opacity group-hover:opacity-100" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={cn("mx-auto max-w-4xl space-y-5 py-5", pad)}>
            {msgs.map((m, i) =>
              m.role === "user" && m.queued ? (
                <div key={m.id} data-queued-task={`${m.queued.position}/${m.queued.total}`} className="flex justify-center">
                  <p className="max-w-[90%] rounded-full border border-leo-accent-border bg-accent px-3 py-1 text-center text-xs font-medium text-primary">
                    {m.content}
                  </p>
                </div>
              ) : m.role === "user" ? (
                <div key={m.id} className="flex justify-end gap-2.5">
                  <div className="max-w-[85%] rounded-lg rounded-tr-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                    <p className="whitespace-pre-wrap break-words">
                      {m.via === "voice" && (
                        <span data-voice-msg title="Said by voice">
                          <Mic className="mr-1.5 inline-block h-3.5 w-3.5 align-[-2px] opacity-80" aria-hidden="true" />
                          <span className="sr-only">(voice) </span>
                        </span>
                      )}
                      {m.content}
                    </p>
                  </div>
                  {!compact && <Avatar name={me.member.name} src={me.user.avatarUrl} size={32} className="mt-0.5 shrink-0" />}
                </div>
              ) : (
                <AssistantBubble
                  key={m.id}
                  m={m}
                  compact={compact}
                  openCardId={openCardId}
                  chipsActive={m.id === chipsMsgId}
                  resultBelow={i < lastResultIdx}
                  onChip={(value) => void send(value, true)}
                  onNavigate={onNavigate}
                  onConfirm={(id) => void store.confirm(id)}
                  onCancel={(id) => void store.cancel(id)}
                />
              ),
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* voice dock (voice mode) or composer */}
      {voiceOn ? (
        <LeoVoicePanel
          voice={voice}
          variant={variant}
          canManage={!!status.canManage}
          liveConfigured={vs && typeof vs.configured === "boolean" ? vs.configured : null}
          onTypeInstead={() => voice.stop()}
          onNavigate={onNavigate}
        />
      ) : (
        <form
          className={cn(
            "border-t border-border bg-leo-surface/60 pt-3 backdrop-blur-xs",
            // the floating panel is full screen on phones: keep the composer above the home indicator
            compact ? "pb-[max(0.5rem,env(safe-area-inset-bottom))]" : "pb-2",
            pad,
          )}
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <div className="mx-auto max-w-3xl">
            {voiceNotice && (
              <p role="alert" className="mb-2 flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{voiceNotice}</span>
                <button type="button" onClick={() => setVoiceNotice(null)} className="cursor-pointer font-medium underline">OK</button>
              </p>
            )}
            <div
              data-composer
              className="flex items-end gap-1 rounded-3xl border border-border bg-leo-surface py-1 pl-3 pr-1.5 shadow-xs transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
            >
              <textarea
                ref={boxRef}
                value={input}
                rows={1}
                maxLength={4000}
                placeholder={COMPOSER_PLACEHOLDER}
                aria-label="Message"
                onChange={(e) => {
                  setInput(e.target.value);
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 140)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                className="block max-h-[140px] min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground/80"
              />
              <div className="flex shrink-0 items-center self-end py-0.5">
                {phase === "streaming" ? (
                  <button type="button" onClick={() => store.stop()} aria-label="Stop" title="Stop" className={cn(COMPOSER_ICON_BTN, "border border-border bg-leo-surface text-foreground hover:bg-leo-surface-hover")}>
                    <Square className="h-3 w-3 fill-current" />
                  </button>
                ) : phase === "executing" || hasText || !voiceAllowed ? (
                  <button
                    type="submit"
                    disabled={!hasText || busy}
                    aria-label="Send"
                    title={phase === "executing" ? "Waiting for the action to finish" : "Send"}
                    className={cn(COMPOSER_ICON_BTN, "bg-primary text-primary-foreground shadow-sm hover:bg-leo-accent-hover disabled:pointer-events-none disabled:opacity-40")}
                  >
                    {phase === "executing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4 stroke-[2.5]" />}
                  </button>
                ) : (
                  // nothing typed yet: the gold button talks to Leo (it turns into Send as soon as there is text)
                  <button
                    type="button"
                    onClick={startVoice}
                    aria-label={VOICE_BUTTON_LABEL}
                    title={VOICE_BUTTON_LABEL}
                    data-voice-start
                    className={cn(COMPOSER_ICON_BTN, "bg-primary text-primary-foreground shadow-sm hover:bg-leo-accent-hover")}
                  >
                    <AudioLines className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

/* ───────────── assistant message ───────────── */

function AssistantBubble({ m, compact, openCardId, chipsActive, resultBelow, onChip, onNavigate, onConfirm, onCancel }: {
  m: ChatMsg;
  compact: boolean;
  /** The one card Confirm / Cancel apply to right now (null while something is running). */
  openCardId: string | null;
  /** This message's quick replies are live (the latest message, nothing running). */
  chipsActive: boolean;
  /** An action-result message follows this one. */
  resultBelow: boolean;
  onChip: (value: string) => void;
  onNavigate?: () => void;
  onConfirm: (cardId: string) => void;
  onCancel: (cardId: string) => void;
}) {
  const avatar = !compact && (
    <div className="mt-0.5">
      <LeoMark size={32} state={m.streaming ? "thinking" : "still"} />
    </div>
  );

  if (m.kind === "action_result") {
    return (
      <div className="flex gap-2.5">
        {avatar}
        <div className="min-w-0 flex-1"><ActionResult m={m} /></div>
      </div>
    );
  }

  const tools = [...new Map((m.tools ?? []).map((t) => [t.label, t])).values()];
  // an app note the model copied into its text is never shown (also while it streams)
  const text = stripAppNotes(m.content);
  return (
    <div className="flex gap-2.5">
      {avatar}
      <div className="min-w-0 flex-1 rounded-lg rounded-tl-sm border border-border bg-leo-surface px-4 py-3">
        {tools.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {tools.map((t, i) => {
              const running = m.streaming && !m.content && i === tools.length - 1;
              return (
                <span
                  key={t.label}
                  title={t.name}
                  className={cn(
                    "inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px]",
                    running ? "border-leo-accent-border bg-accent text-primary" : "border-border bg-leo-surface-2 text-muted-foreground",
                  )}
                >
                  {running ? <Loader2 className="h-3 w-3 animate-spin" /> : t.ok === false ? <X className="h-3 w-3 text-danger" /> : <Check className="h-3 w-3 text-success" />}
                  {t.label}
                </span>
              );
            })}
          </div>
        )}

        {m.streaming && !m.content && !m.error && !m.cards?.length && (
          <LeoThinking text={tools.length ? tools[tools.length - 1].label : "Leo is thinking"} />
        )}

        {text && <Markdown text={text.replace(EM_DASH_RE, ", ")} className="text-[0.9rem]" />}
        {m.streaming && text && <span className="ml-0.5 inline-block h-4 w-0.5 rounded-sm bg-muted-foreground/80 align-middle" />}

        {m.pageLink && isInternalRoute(m.pageLink.route) && (
          <Link
            href={m.pageLink.route}
            onClick={onNavigate}
            data-page-link={m.pageLink.route}
            className="mt-2 inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-leo-accent-border bg-accent px-2.5 text-xs font-medium text-primary transition-colors hover:bg-leo-accent-soft-hover"
          >
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{m.pageLink.label}</span>
          </Link>
        )}

        {m.chips?.length ? <QuickReplies chips={m.chips} active={chipsActive} onChip={(c) => onChip((c.value || c.label).trim())} /> : null}


        {m.cards?.map((card) => (
          <ActionCardView
            key={card.action.id}
            card={card}
            actionable={card.action.id === openCardId}
            onConfirm={onConfirm}
            onCancel={onCancel}
            onNavigate={onNavigate}
            resultBelow={resultBelow}
          />
        ))}

        {m.notices?.map((n, i) => (
          <p key={i} className="mt-3 flex items-start gap-1.5 rounded-md bg-leo-surface-2 px-2.5 py-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{n}
          </p>
        ))}

        {m.error && (
          <p className="mt-2 flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{m.error}
          </p>
        )}

        {!m.streaming && text && (
          <div className="mt-3 flex items-center gap-1 border-t border-border/60 pt-2">
            <CopyButton text={text} />
            {tools.length > 0 && (
              <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground/80">
                <Database className="h-3 w-3" />
                Live data · {tools.length} lookup{tools.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-leo-surface-hover hover:text-foreground"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}
