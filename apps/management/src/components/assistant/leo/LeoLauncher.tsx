"use client";
/**
 * Assistant Leo: the floating gold launcher (bottom right of every app page) and the popup panel with the
 * chat (ported from the hotel app's AssistantLauncher).
 *
 * The panel opens in the launcher's own corner and takes its place (the launcher is not shown while the panel
 * is open). Closing (X or Esc) brings it back with the focus. The lion badge animates while Leo is working,
 * also while the panel is closed, and while a voice session is open it follows the voice (thinking /
 * speaking / listening) and shows a small gold "live" dot. Esc first ends voice mode, then closes the panel.
 * Any part of the app can open it with `window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT))`.
 *
 * Like the hotel, the panel and the launcher are Leo's HUD (`data-ai-assistant-hud`): the app's Dialog / Sheet
 * ignore clicks and focus inside them, and one opened while the panel is open stays non-modal so the panel can be
 * used beside it (see ui/index.tsx). A followed link (a card's "Open page", a page chip) or Leo's open_page
 * closes the panel, and the closed launcher hides itself while a dialog is open, so it never covers its buttons.
 *
 * The launcher is mounted once in the (app) layout, so it also owns what must outlive the chat views: the
 * voice engine (`useLeoVoice`, a talk survives closing the panel), the store's query client (a completed card
 * refreshes every open list) and the store's navigator (Leo's `open_page`).
 */
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { GripVertical, Maximize2, MessageSquarePlus, X } from "lucide-react";
import { useMe } from "@/components/providers";
import { setAssistantHudOpen, useAnyDialogOpen } from "@/components/ui";
import { OPEN_ASSISTANT_EVENT } from "@/lib/leo/types";
import { LEO_DATA_CHANGED_EVENT } from "@/lib/leo/use-leo-refresh";
import { cn } from "@/lib/utils";
import { useLeoVoice } from "@/lib/voice/useLeoVoice";
import { LeoChat } from "./LeoChat";
import { LeoLiveBanner } from "./LeoLiveBanner";
import { LeoMark } from "./LeoMark";
import { setLeoQueryClient, useLeo } from "./store";
import { LAUNCHER_VOICE_CAPTION, LAUNCHER_VOICE_FALLBACK, VOICE_STATE_LABEL, isVoiceActive, isVoiceLive, leoMarkStateFor } from "./voice-copy";

export const ASSISTANT_PATH = "/assistant";
/** Below Tailwind's `sm` (40rem) the panel is full screen and behaves as a modal dialog. */
export const PHONE_QUERY = "(max-width: 639.98px)";

const LAUNCHER_POS_KEY = "yogaos_leo_launcher_pos_v1";
const PANEL_POS_KEY = "yogaos_leo_panel_pos_v1";
const MIN_TOP_Y = 38; // keeps dragged/snapped HUD clear of desktop top window controls
const EDGE_MARGIN_PX = 16;
/** On the Chats page the launcher stays above the message box, so that it never covers Send. */
const CHAT_COMPOSER_PX = 112;

type LauncherDockPos = { side: "left" | "right"; top: number };
type XY = { x: number; y: number };

function clamp(n: number, min: number, max: number) {
  return Math.min(Math.max(n, min), Math.max(min, max));
}

function launcherEdgePad(vw: number) {
  return vw >= 640 ? 24 : EDGE_MARGIN_PX;
}

function clampLauncherTop(top: number, pillHeight: number, vh: number) {
  return clamp(top, MIN_TOP_Y, vh - pillHeight - EDGE_MARGIN_PX);
}

function clampPanelXY(x: number, y: number, w: number, h: number, vw: number, vh: number): XY {
  return {
    x: clamp(x, 8, vw - w - 8),
    y: clamp(y, MIN_TOP_Y, vh - h - 8),
  };
}

const pathOf = (route: string) => (route.split(/[?#]/)[0].replace(/\/+$/, "") || "/");
const isAssistantPath = (p: string | null | undefined) => !!p && pathOf(p) === ASSISTANT_PATH;
const isChatsPath = (p: string | null | undefined) => !!p && (pathOf(p) === "/chats" || pathOf(p).startsWith("/chats/"));
const isVoicePath = (p: string | null | undefined) => !!p && (pathOf(p) === "/voice" || pathOf(p).startsWith("/voice/"));
const isMusicPath = (p: string | null | undefined) => !!p && (pathOf(p) === "/music" || pathOf(p).startsWith("/music/"));
const MEETING_STATIC_SUBPAGES = new Set([
  "/meetings/calendar",
  "/meetings/journal",
  "/meetings/decisions",
  "/meetings/actions",
  "/meetings/memory",
  "/meetings/intelligence",
  "/meetings/analytics",
  "/meetings/settings",
]);
const isMeetingDetailPath = (p: string | null | undefined) =>
  !!p && pathOf(p).startsWith("/meetings/") && !MEETING_STATIC_SUBPAGES.has(pathOf(p));

/** Full-height pages (an embedded editor / chat / voice / music / live meeting workspace) where the content must not get wrapper padding or launcher overlap. */
const isFullHeightPath = (p: string | null | undefined) =>
  !!p &&
  (pathOf(p) === "/notes" ||
    pathOf(p).startsWith("/notes/") ||
    isChatsPath(p) ||
    isVoicePath(p) ||
    isMusicPath(p) ||
    isMeetingDetailPath(p));

/** YogaOS screens without Leo: sign-in pages, the self check-in kiosk and the live class / conductor displays. */
const HIDDEN_PREFIXES = ["/login", "/superadmin", "/forgot-password", "/reset-password", "/verify-sign-in", "/accept-invite", "/unauthorized", "/kiosk", "/live", "/conductor", "/conductor-v2"];
const isHiddenPath = (p: string | null | undefined) => !!p && HIDDEN_PREFIXES.some((b) => pathOf(p) === b || pathOf(p).startsWith(`${b}/`));

function subscribePhone(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener?.("change", onChange);
  return () => mq.removeEventListener?.("change", onChange);
}
function isPhoneNow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
}
function useIsPhone(): boolean {
  return useSyncExternalStore(subscribePhone, isPhoneNow, () => false);
}

const TABBABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** The panel's keyboard stops in DOM order (the focus guards and hidden controls left out). */
function tabbablesIn(panel: HTMLElement): HTMLElement[] {
  const all = Array.from(panel.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => !el.hasAttribute("data-focus-guard") && !el.closest('[inert],[aria-hidden="true"]'),
  );
  const shown = all.filter((el) => el.getClientRects().length > 0);
  return shown.length > 0 ? shown : all;
}

/** The panel header's icon buttons (gold on the dark header, visible keyboard focus). */
const HEAD_BTN =
  "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#D9C48F] transition-colors hover:bg-white/10 hover:text-[#FFE08A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B82E] disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8";

/**
 * The (app) layout's content wrapper: it gets bottom padding so the last row of a page clears the floating
 * launcher (not on the full-page assistant, not on full-height pages, not when the user has no Leo).
 */
export function LeoContentArea({ children }: { children: ReactNode }) {
  const me = useMe();
  const pathname = usePathname();
  if (isChatsPath(pathname) || isVoicePath(pathname) || isMusicPath(pathname) || isMeetingDetailPath(pathname)) {
    return <>{children}</>;
  }
  const pad = me.can("ai.use") && !isAssistantPath(pathname) && !isFullHeightPath(pathname);
  return (
    <div className={cn("mx-auto max-w-[1440px] px-4 py-6 md:px-8", pad && "pb-24")}>
      {me.can("ai.use") && <LeoLiveBanner />}
      {children}
    </div>
  );
}

export function LeoLauncher() {
  const me = useMe();
  const pathname = usePathname();
  const allowed = me.can("ai.use") && !isHiddenPath(pathname) && !isVoicePath(pathname) && !isMusicPath(pathname);
  return allowed ? <Launcher /> : null;
}

function Launcher() {
  const router = useRouter();
  const pathname = usePathname();
  // a confirmed change refreshes the open page (YogaOS pages load their own data; a soft refresh + event)
  const queryClient = useRef({
    invalidateQueries: () => {
      window.dispatchEvent(new Event(LEO_DATA_CHANGED_EVENT));
      router.refresh();
    },
  }).current;
  const { snap, store } = useLeo();
  const busy = snap.phase !== "idle";
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  /** The user closed the panel (X / Esc): the launcher gets the focus back once it is shown again. */
  const refocusLauncher = useRef(false);
  const phone = useIsPhone();
  const onAssistantPage = isAssistantPath(pathname);
  const compactLauncher = isFullHeightPath(pathname);
  const onChatsPage = isChatsPath(pathname);
  const dialogOpen = useAnyDialogOpen();

  // Persistent draggable state:
  // - Launcher pill can be dragged anywhere and snaps cleanly to the left or right edge on release.
  // - Popup panel (!phone) can be dragged by its header anywhere on the screen and stays where dropped.
  const [launcherDock, setLauncherDock] = useState<LauncherDockPos | null>(null);
  const [launcherDrag, setLauncherDrag] = useState<XY | null>(null);
  const [launcherPillSize, setLauncherPillSize] = useState<{ w: number; h: number }>({ w: 112, h: 56 });
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 1280, h: 800 });
  const [panelPos, setPanelPos] = useState<XY | null>(null);
  const [panelDrag, setPanelDrag] = useState<XY | null>(null);
  const suppressLauncherClickRef = useRef(false);

  useEffect(() => {
    const syncViewport = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewportSize({ w: vw, h: vh });
      setLauncherDock((cur) => (cur ? { side: cur.side, top: clampLauncherTop(cur.top, launcherPillSize.h, vh) } : cur));
      setPanelPos((cur) => {
        if (!cur) return cur;
        const rect = panelRef.current?.getBoundingClientRect();
        const pw = rect?.width || 400;
        const ph = rect?.height || Math.min(620, vh - 96);
        return clampPanelXY(cur.x, cur.y, pw, ph, vw, vh);
      });
    };

    try {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewportSize({ w: vw, h: vh });
      const rawLauncher = localStorage.getItem(LAUNCHER_POS_KEY);
      if (rawLauncher) {
        const parsed = JSON.parse(rawLauncher) as Partial<LauncherDockPos>;
        if ((parsed.side === "left" || parsed.side === "right") && typeof parsed.top === "number" && Number.isFinite(parsed.top)) {
          setLauncherDock({ side: parsed.side, top: clampLauncherTop(parsed.top, 56, vh) });
        }
      }
      const rawPanel = localStorage.getItem(PANEL_POS_KEY);
      if (rawPanel) {
        const parsed = JSON.parse(rawPanel) as Partial<XY>;
        if (typeof parsed.x === "number" && Number.isFinite(parsed.x) && typeof parsed.y === "number" && Number.isFinite(parsed.y)) {
          const ph = Math.min(620, Math.max(320, vh - 96));
          setPanelPos(clampPanelXY(parsed.x, parsed.y, 400, ph, vw, vh));
        }
      }
    } catch {}

    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, [launcherPillSize.h]);

  const onLauncherPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !launcherRef.current) return;
    const rect = launcherRef.current.getBoundingClientRect();
    const pillW = Math.round(rect.width) || launcherPillSize.w;
    const pillH = Math.round(rect.height) || launcherPillSize.h;
    setLauncherPillSize({ w: pillW, h: pillH });

    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;
    let moved = false;
    let latest: XY = { x: origLeft, y: origTop };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      suppressLauncherClickRef.current = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      latest = {
        x: clamp(origLeft + dx, 8, vw - pillW - 8),
        y: clampLauncherTop(origTop + dy, pillH, vh),
      };
      setLauncherDrag(latest);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const side: "left" | "right" = latest.x + pillW / 2 < vw / 2 ? "left" : "right";
      const snapped: LauncherDockPos = { side, top: clampLauncherTop(latest.y, pillH, vh) };
      setLauncherDrag(null);
      setLauncherDock(snapped);
      try {
        localStorage.setItem(LAUNCHER_POS_KEY, JSON.stringify(snapped));
      } catch {}
      window.setTimeout(() => {
        suppressLauncherClickRef.current = false;
      }, 80);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const onPanelHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (phone || e.button !== 0 || !panelRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;

    const rect = panelRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;
    const pw = rect.width;
    const ph = rect.height;
    let moved = false;
    let latest: XY = { x: origLeft, y: origTop };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      latest = clampPanelXY(origLeft + dx, origTop + dy, pw, ph, window.innerWidth, window.innerHeight);
      setPanelDrag(latest);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) return;
      setPanelDrag(null);
      setPanelPos(latest);
      try {
        localStorage.setItem(PANEL_POS_KEY, JSON.stringify(latest));
      } catch {}
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const resetPanelPosition = (e: ReactPointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    if (phone) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a")) return;
    setPanelDrag(null);
    setPanelPos(null);
    try {
      localStorage.removeItem(PANEL_POS_KEY);
    } catch {}
  };

  // the voice engine lives as long as the launcher (mounted by the app layout), so a talk survives closing
  // the panel; the chat inside the panel (or the full page) shows the voice dock
  const voice = useLeoVoice();
  const voiceState = voice.snapshot.state;
  const voiceOn = isVoiceActive(voiceState);
  const voiceLive = isVoiceLive(voiceState);
  const voiceRef = useRef(voice);
  useEffect(() => {
    voiceRef.current = voice;
  });

  useEffect(() => {
    if (open) return;
    const el = launcherRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setLauncherPillSize((prev) =>
        Math.abs(prev.w - rect.width) > 2 || Math.abs(prev.h - rect.height) > 2
          ? { w: Math.round(rect.width), h: Math.round(rect.height) }
          : prev,
      );
    }
  }, [open, compactLauncher, voiceLive]);

  // a completed card refreshes every open list (the store invalidates through this client)
  useEffect(() => {
    setLeoQueryClient(queryClient);
  }, [queryClient]);

  // Leo's open_page: navigate here. An open panel closes (like the hotel: the opened page, often a sheet or a
  // dialog, gets the screen); from the full page, the conversation goes on in the panel on the opened page
  // (not on phones, where it would cover the page). The HUD flag is set before the push, so a dialog the new
  // page opens right away already knows whether the panel is there.
  const live = useRef({ open, phone, pathname });
  useEffect(() => {
    live.current = { open, phone, pathname };
  });
  useEffect(
    () =>
      store.registerNavigator((route, opts) => {
        const { open: isOpen, phone: isPhone, pathname: here } = live.current;
        const toAssistant = isAssistantPath(route);
        if (toAssistant || (isPhone && !opts?.live)) {
          if (isOpen) {
            setAssistantHudOpen(false);
            setOpen(false);
          }
        } else if (isAssistantPath(here) && !toAssistant && !isPhone) {
          setAssistantHudOpen(true);
          setOpen(true);
        } else if (opts?.live && isOpen) {
          setAssistantHudOpen(true);
        }
        router.push(route);
      }),
    [store, router],
  );
  useEffect(() => store.registerRefresher?.(() => router.refresh()), [store, router]);

  useEffect(() => {
    const onOpen = (ev: Event) => {
      if (!isAssistantPath(live.current.pathname)) setOpen(true);
      const prompt = (ev as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (prompt?.trim()) void store.send(prompt.trim());
    };
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen);
  }, [store]);

  // the full page shows the chat itself: no panel on top of it
  useEffect(() => {
    if (onAssistantPage) setOpen(false);
  }, [onAssistantPage]);

  // the app's dialogs read this when they open (non-modal beside the panel); cleared when the launcher goes away.
  // Only `open` counts: on the way from /assistant to a page Leo opened, the panel is already open (and the
  // flag set by the navigator) while the pathname is still /assistant.
  useEffect(() => {
    setAssistantHudOpen(open);
  }, [open]);
  useEffect(() => () => setAssistantHudOpen(false), []);

  /** Close the panel; `refocus` returns the focus to the launcher (X / Esc, not a followed link). */
  const closePanel = (refocus: boolean) => {
    refocusLauncher.current = refocus;
    setOpen(false);
  };

  useEffect(() => {
    if (!open) {
      // the launcher is rendered again only now: give it the focus after an X / Esc close
      if (refocusLauncher.current) {
        refocusLauncher.current = false;
        launcherRef.current?.focus();
      }
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.stopPropagation();
      // voice mode ends first (the voice dock normally handles this Esc itself); the next Esc closes
      if (isVoiceActive(voiceRef.current.snapshot.state)) {
        voiceRef.current.stop();
        return;
      }
      refocusLauncher.current = true;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    // The focused launcher is gone now: put the focus on the panel itself right away (never on <body>), then
    // on the voice dock / composer as soon as the chat renders one (it may still be loading, or show a setup
    // card only). Once the user has moved the focus, it is left where it is.
    const panel = panelRef.current;
    let observer: MutationObserver | null = null;
    const focusChat = (): boolean => {
      if (!panel) return true;
      const active = document.activeElement;
      if (active && active !== panel && active !== document.body) return true;
      const target = panel.querySelector<HTMLElement>("[data-voice-panel]") ?? panel.querySelector<HTMLTextAreaElement>("textarea");
      if (!target) return false;
      target.focus();
      return true;
    };
    panel?.focus({ preventScroll: true });
    if (panel && !focusChat() && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        if (focusChat()) observer?.disconnect();
      });
      observer.observe(panel, { childList: true, subtree: true });
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      observer?.disconnect();
    };
  }, [open]);

  // Phones: the full-screen panel is modal. The page behind does not scroll and Tab stays inside the panel.
  useEffect(() => {
    if (!open || !phone) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, phone]);

  // the launcher goes away (sign-out, lost access): the session must not keep the mic open
  useEffect(
    () => () => {
      if (isVoiceActive(voiceRef.current.snapshot.state)) voiceRef.current.stop();
    },
    [],
  );

  /** A focus guard got the focus (Tab left the panel's first / last stop): wrap to the other end. */
  const wrapFocus = (to: "first" | "last") => {
    const panel = panelRef.current;
    if (!panel) return;
    const items = tabbablesIn(panel);
    (to === "first" ? items[0] : items[items.length - 1])?.focus();
  };

  if (onAssistantPage) return null;

  const markState = busy && !voiceLive ? "thinking" : voiceLive ? leoMarkStateFor(voiceState) : "idle";
  const caption = voiceLive ? (LAUNCHER_VOICE_CAPTION[voiceState] ?? LAUNCHER_VOICE_FALLBACK) : busy ? "Thinking" : "Assistant";
  const headerLine = voiceOn ? VOICE_STATE_LABEL[voiceState] : busy ? "Working on it…" : "Your studio assistant";
  const hasMessages = snap.msgs.length > 0;

  const newChat = () => {
    store.reset();
    panelRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  };

  if (open) {
    const activePanelXY = !phone ? (panelDrag ?? panelPos) : null;
    const defaultLeftSide = !phone && !activePanelXY && launcherDock?.side === "left";
    return (
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={phone}
        aria-label="Assistant Leo"
        tabIndex={-1}
        data-leo-panel
        // Leo's own surface: the app's Dialog / Sheet ignore clicks and focus in here (ui/index.tsx)
        data-ai-assistant-hud
        style={activePanelXY ? { left: `${activePanelXY.x}px`, top: `${activePanelXY.y}px` } : undefined}
        className={cn(
          // pointer-events-auto: stays clickable even under a modal dialog (Radix sets body pointer-events: none)
          "leo-theme leo-panel pointer-events-auto fixed z-[60] flex flex-col overflow-hidden overscroll-contain bg-leo-surface shadow-2xl ring-1 ring-[#C88A12]/25 outline-none",
          !panelDrag && "leo-pop animate-popover-enter",
          // phones: full screen; larger screens: floating panel (follows saved custom drop position or launcher corner)
          activePanelXY
            ? "sm:h-[min(620px,calc(100dvh-6rem))] sm:w-[400px] sm:rounded-2xl"
            : defaultLeftSide
              ? "inset-0 sm:inset-auto sm:left-6 sm:bottom-6 sm:h-[min(620px,calc(100dvh-6rem))] sm:w-[400px] sm:rounded-2xl"
              : "inset-0 sm:inset-auto sm:right-6 sm:bottom-6 sm:h-[min(620px,calc(100dvh-6rem))] sm:w-[400px] sm:rounded-2xl",
        )}
      >
        {phone && <span tabIndex={0} data-focus-guard="start" aria-hidden="true" className="sr-only" onFocus={() => wrapFocus("last")} />}
        <div
          onPointerDown={onPanelHeaderPointerDown}
          onDoubleClick={resetPanelPosition}
          title={!phone ? "Drag anywhere on screen (double-click to reset position)" : undefined}
          className={cn(
            "leo-panel-head flex items-center justify-between gap-2 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:pt-2.5",
            !phone && "select-none sm:cursor-grab sm:active:cursor-grabbing",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            {!phone && <GripVertical className="hidden h-3.5 w-3.5 shrink-0 text-[#BFA874]/60 sm:block" aria-hidden="true" />}
            <LeoMark size={32} state={markState} />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-[#F6E7C1]">
                Assistant <span className="leo-gold-text">Leo</span>
              </p>
              <p className="truncate text-[11px] text-[#BFA874]">{headerLine}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {hasMessages && (
              <button type="button" onClick={newChat} disabled={busy} aria-label="New chat" title="New chat" data-panel-new-chat className={HEAD_BTN}>
                <MessageSquarePlus className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={() => closePanel(true)} aria-label="Close Assistant Leo" title="Close (Esc)" className={HEAD_BTN}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {/* a followed link closes the panel (like the hotel): the opened page, often a sheet or a dialog, gets the screen */}
          <LeoChat variant="panel" onNavigate={() => closePanel(false)} />
        </div>
        {phone && <span tabIndex={0} data-focus-guard="end" aria-hidden="true" className="sr-only" onFocus={() => wrapFocus("first")} />}
      </div>
    );
  }

  // a Dialog / Sheet is open: the badge would sit over its bottom-right buttons, and a click on it would land on
  // the dialog's overlay (closing it and losing its input) instead of opening Leo
  if (dialogOpen) return null;

  const padX = launcherEdgePad(viewportSize.w);
  const dockedLeft = launcherDock
    ? launcherDock.side === "left"
      ? padX
      : Math.max(padX, viewportSize.w - launcherPillSize.w - padX)
    : null;
  const activeLauncherStyle = launcherDrag
    ? { left: `${launcherDrag.x}px`, top: `${launcherDrag.y}px` }
    : launcherDock && dockedLeft !== null
      ? { left: `${dockedLeft}px`, top: `${onChatsPage ? Math.max(MIN_TOP_Y, Math.min(launcherDock.top, viewportSize.h - launcherPillSize.h - CHAT_COMPOSER_PX)) : launcherDock.top}px` }
      : undefined;

  return (
    <button
      ref={launcherRef}
      type="button"
      onPointerDown={onLauncherPointerDown}
      onClick={() => {
        if (suppressLauncherClickRef.current) return;
        setOpen(true);
      }}
      aria-label={`Open Assistant Leo${voiceLive ? " (voice is on)" : ""}`}
      aria-expanded={false}
      aria-haspopup="dialog"
      title="Click to open Leo • Drag to snap Left or Right"
      data-voice-live={voiceLive || undefined}
      data-leo-launcher
      data-ai-assistant-hud
      style={activeLauncherStyle}
      className={cn(
        "leo-launcher group fixed z-[61] flex h-14 select-none touch-none items-center gap-2.5 rounded-full pl-1.5 pr-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B82E] focus-visible:ring-offset-2",
        !activeLauncherStyle && cn("right-4 sm:right-6", onChatsPage ? "bottom-28" : "bottom-6"),
        launcherDrag ? "cursor-grabbing transition-none" : "cursor-grab transition-[left,top,box-shadow] duration-300 ease-out",
        !compactLauncher && "sm:pr-5",
      )}
    >
      <LeoMark size={44} state={markState} />
      {voiceLive && <span className="leo-launcher__live leo-live-dot" aria-hidden="true" data-live-dot />}
      {!compactLauncher && (
        <span className="hidden flex-col items-start leading-tight sm:flex">
          <span className="leo-gold-text text-sm font-semibold tracking-wide">Leo</span>
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#BFA874]">{caption}</span>
        </span>
      )}
    </button>
  );
}
