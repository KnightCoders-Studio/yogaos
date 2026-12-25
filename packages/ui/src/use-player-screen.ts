'use client';

import { useEffect, useRef, useState } from 'react';

const PORTRAIT_PHONE = '(orientation: portrait) and (max-width: 900px)', PHONE = '(max-width: 900px), (max-height: 500px)';
type LockableOrientation = ScreenOrientation & { lock?: (to: 'landscape' | 'portrait') => Promise<void> };

/** Turns the screen of a phone. Works only in full screen and not on an iPhone; the page then turns itself. */
export const turnScreen = (to: 'landscape' | 'portrait') => { void (screen.orientation as LockableOrientation | undefined)?.lock?.(to).catch(() => undefined); };

function useMedia(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(query), update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/**
 * Full screen for a player, sideways on a phone. Where the browser has no full screen for a part of the page
 * (iPhone) the box covers the window, and where it cannot turn the screen the content is turned instead.
 */
export function usePlayerScreen(onWindowOnly?: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false), [wide, setWide] = useState(true);
  const portrait = useMedia(PORTRAIT_PHONE), phone = useMedia(PHONE);

  useEffect(() => {
    if (!full) return;
    let native = document.fullscreenElement === box.current;
    const change = () => {
      const now = document.fullscreenElement === box.current;
      // Esc, the phone's back button or our own button.
      if (native && !now) setFull(false);
      native = now;
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', change);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', change); window.removeEventListener('keydown', key); };
  }, [full]);

  const open = () => {
    setWide(true);
    const windowOnly = () => { onWindowOnly?.(); setFull(true); };
    const element = box.current;
    if (!element?.requestFullscreen) return windowOnly();
    element.requestFullscreen({ navigationUI: 'hide' }).then(() => { setFull(true); if (phone) turnScreen('landscape'); }, windowOnly);
  };
  const close = () => { setFull(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); };
  const turn = () => { setWide(!wide); turnScreen(wide ? 'portrait' : 'landscape'); };
  return { box, full, phone, open, close, turn, reset: () => setFull(false), /** The content must be turned by the page. */ turned: full && portrait && wide, /** Taller than wide. */ tall: portrait && !wide };
}
