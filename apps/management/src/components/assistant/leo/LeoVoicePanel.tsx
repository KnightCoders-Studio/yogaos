"use client";
/**
 * Voice mode of Assistant Leo (ported from the hotel app): the dock that replaces the chat composer while
 * a voice session is open (in the floating panel and on the full assistant page). The conversation stays
 * visible above it: what the user says goes through the same chat (cards stay tappable, an explicit spoken
 * "confirm" works like typing it), so this dock only shows the orb, the state, live captions and controls.
 *
 * Keys: Esc ends voice mode (the floating panel closes only on the next Esc; an open dialog, menu or select
 * on top closes first); with push-to-talk on, holding Space while the dock (or its hold button) has focus
 * talks, while Space on any other button still presses that button.
 */
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { AlertTriangle, Keyboard, RefreshCw, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LeoVoiceApi } from "@/lib/voice/types";
import { LeoOrb } from "./LeoOrb";
import { VoiceControls } from "./VoiceControls";
import { VOICE_SETTINGS_PATH, formatLatency, voiceErrorCopy, voiceFallbackNote, voiceStatusLine } from "./voice-copy";

export type LeoVoicePanelProps = {
  voice: LeoVoiceApi;
  /** "panel": the floating panel (or the phone full-screen panel); "page": the full assistant page. */
  variant?: "panel" | "page";
  /** The user may change AI settings: show the link to Settings > AI > Leo Voice. */
  canManage?: boolean;
  /** Live voice (Gemini) is set up for the organization; null while unknown. */
  liveConfigured?: boolean | null;
  /** Leave voice mode and go back to typing. */
  onTypeInstead: () => void;
  /** Called when the user follows a link out of the panel (the floating panel closes itself). */
  onNavigate?: () => void;
};

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Space on these keeps its native meaning (press the button / toggle), never push-to-talk. */
const isControlTarget = (t: EventTarget | null) =>
  t instanceof Element &&
  !t.closest("[data-ptt-hold]") &&
  !!t.closest('button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="option"], [role="tab"]');

/** Layers that own their own Esc: another dialog, a menu, a listbox, a popover. */
const LAYER_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

/** An Esc keydown that should end voice mode (`dock`: the voice dock element). */
export function isVoiceEscape(e: KeyboardEvent, dock: Element | null): boolean {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return false;
  const target = e.target instanceof Element ? e.target : null;
  const layer = target?.closest(LAYER_SELECTOR);
  // inside some other layer (the Leo panel itself is a non-modal dialog that holds the dock: that is fine)
  if (layer && !(dock && layer.contains(dock))) return false;
  return true;
}

const dockButton =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-leo-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-leo-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function LeoVoicePanel({ voice, variant = "panel", canManage = false, liveConfigured = null, onTypeInstead, onNavigate }: LeoVoicePanelProps) {
  const s = voice.snapshot;
  const compact = variant === "panel";
  const rootRef = useRef<HTMLElement>(null);
  const voiceRef = useRef(voice);
  useEffect(() => {
    voiceRef.current = voice;
  });

  // focus the dock so Space (push-to-talk) works at once and Tab starts at the controls
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  // Esc ends voice mode, unless something on top owns it. Bubble phase on `document`: Radix dialogs, menus,
  // selects and popovers handle Esc earlier and mark it handled (defaultPrevented), so they close first.
  // Handling it here marks it too, so the floating panel's own Esc (a window listener, later) does not also
  // close the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isVoiceEscape(e, rootRef.current)) return;
      e.preventDefault();
      voiceRef.current.stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // release push-to-talk if the window loses focus mid-hold (the Space keyup would never arrive)
  useEffect(() => {
    if (!s.pttHeld) return;
    const release = () => voiceRef.current.pttUp();
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, [s.pttHeld]);

  const pttKey = (e: ReactKeyboardEvent) => e.key === " " && s.pushToTalk && !isTextTarget(e.target) && !isControlTarget(e.target);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!pttKey(e)) return;
    e.preventDefault();
    if (!e.repeat) voice.pttDown();
  };
  const onKeyUp = (e: ReactKeyboardEvent) => {
    if (!pttKey(e)) return;
    e.preventDefault();
    voice.pttUp();
  };

  const failed = s.state === "error";
  const err = failed ? voiceErrorCopy(s.error) : null;
  const latency = formatLatency(s.lastLatencyMs);
  const settingsLink = canManage ? (
    <Link
      href={VOICE_SETTINGS_PATH}
      onClick={() => {
        voice.stop();
        onNavigate?.();
      }}
      className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
    >
      <Settings className="h-3.5 w-3.5" /> AI settings &gt; Leo Voice
    </Link>
  ) : null;

  return (
    <section
      ref={rootRef}
      tabIndex={-1}
      aria-label="Leo voice mode"
      data-voice-panel
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      className={cn("leo-voice-dock relative border-t border-border outline-none", "px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]", compact ? "sm:px-3" : "sm:px-6")}
    >
      <div className="mx-auto flex max-w-xl flex-col items-center gap-2">
        <div className="flex w-full items-center justify-between gap-2 text-[11px]">
          <EngineBadge engine={s.engine} />
          {latency && !failed && (
            <span className="text-muted-foreground/80" title="Time from the end of your sentence to Leo's first word">~{latency}</span>
          )}
        </div>

        <LeoOrb state={s.state} muted={s.muted} getLevels={() => voice.getLevels()} size={compact ? 136 : 172} />

        <p role="status" aria-live="polite" data-voice-state={s.state} className={cn("text-center text-base font-semibold", failed ? "text-danger" : "text-foreground")}>
          {failed && err ? err.title : voiceStatusLine(s)}
        </p>

        {!failed && (
          <div className="min-h-[2.75rem] w-full space-y-1 text-center text-sm" data-voice-captions>
            {s.partialUser && (
              <p className="line-clamp-2 italic text-muted-foreground"><span className="sr-only">You: </span>{s.partialUser}</p>
            )}
            {s.partialLeo && (
              <p className="line-clamp-3 text-foreground"><span className="sr-only">Leo: </span>{s.partialLeo}</p>
            )}
          </div>
        )}

        {failed && err && (
          <div className="w-full rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger" role="alert">
            <p className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{err.body}</span></p>
            {err.kind === "not_configured" && (
              <p className="mt-1.5 text-xs">{settingsLink ?? "Ask an admin to set up Leo Voice."}</p>
            )}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {err.kind !== "unsupported" && err.kind !== "disabled" && err.kind !== "insecure" && (
                <button type="button" onClick={() => void voice.start().catch(() => undefined)} className={dockButton}>
                  <RefreshCw className="h-3.5 w-3.5" /> Try again
                </button>
              )}
              {voice.supported.browser && s.engine !== "browser" && ["quota", "network", "not_configured", "other"].includes(err.kind) && (
                <button type="button" onClick={() => void voice.start({ engine: "browser" }).catch(() => undefined)} className={dockButton}>
                  Basic browser voice
                </button>
              )}
              <button type="button" onClick={onTypeInstead} className={dockButton}>
                <Keyboard className="h-3.5 w-3.5" /> Type instead
              </button>
            </div>
          </div>
        )}

        {!failed && s.engine === "browser" && (
          <p className="text-center text-xs text-muted-foreground" data-browser-note>
            {voiceFallbackNote(s.error) ?? "Free browser voice is on"} (basic sound; better with headphones).
            {liveConfigured === false && (
              <> {settingsLink ? <>For live voice, add a free Gemini key in {settingsLink}.</> : "An admin can set up live voice."}</>
            )}
          </p>
        )}

        {!failed && <VoiceControls voice={voice} compact={compact} />}

        {!failed && (
          <button type="button" onClick={onTypeInstead} className="cursor-pointer text-xs text-muted-foreground/80 underline-offset-2 hover:text-foreground hover:underline">
            Rather type? Turn voice off (Esc)
          </button>
        )}
      </div>
    </section>
  );
}

export function EngineBadge({ engine }: { engine: "gemini_live" | "browser" | null }) {
  if (!engine) return <span />;
  const live = engine === "gemini_live";
  return (
    <span
      data-engine={engine}
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full border px-2 font-semibold uppercase tracking-[0.12em]",
        live ? "border-leo-accent-border bg-accent text-primary" : "border-border bg-leo-surface-2 text-muted-foreground",
      )}
      title={live ? "Gemini Live voice" : "Free browser voice (fallback)"}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", live ? "leo-live-dot bg-primary" : "bg-muted-foreground/80")} aria-hidden="true" />
      {live ? "Live" : "Browser"}
    </span>
  );
}
