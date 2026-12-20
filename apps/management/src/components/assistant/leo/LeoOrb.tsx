"use client";
/**
 * The voice orb: Leo's lion badge inside audio-reactive gold rings (ported from the hotel app).
 *
 * The rings follow the REAL signal: `getLevels()` (mic level while Leo listens or the user speaks, playback
 * level while Leo speaks) is read every animation frame and written to the `--leo-level` CSS variable of the
 * orb, so a frame never re-renders React. Thinking / acting reuse the LeoMark "thinking" look plus a rotating
 * arc; `error` is a still, muted ring. With prefers-reduced-motion the loop does not run (see `.leo-orb*`).
 */
import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import type { VoiceState } from "@/lib/voice/types";
import { LeoMark } from "./LeoMark";
import { leoMarkStateFor } from "./voice-copy";

export { leoMarkStateFor };

type LevelSource = "input" | "output" | null;

function levelSource(state: VoiceState): LevelSource {
  if (state === "speaking") return "output";
  if (state === "listening" || state === "user_speaking" || state === "interrupted") return "input";
  return null;
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function LeoOrb({ state, muted = false, getLevels, size = 168, className }: {
  state: VoiceState;
  muted?: boolean;
  getLevels: () => { input: number; output: number };
  size?: number;
  className?: string;
}) {
  const orbRef = useRef<HTMLDivElement>(null);
  const levelsRef = useRef(getLevels);
  useEffect(() => {
    levelsRef.current = getLevels;
  });

  const source = muted && levelSource(state) === "input" ? null : levelSource(state);

  useEffect(() => {
    const el = orbRef.current;
    if (!el) return;
    if (!source || prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      el.style.setProperty("--leo-level", "0");
      return;
    }
    let level = 0;
    let first = true;
    let raf = 0;
    const frame = () => {
      let target = 0;
      try {
        const l = levelsRef.current();
        target = clamp01(source === "output" ? l.output : l.input);
      } catch {
        target = 0;
      }
      // fast attack, slow release; the first frame after a state change jumps (barge-in feels instant)
      level = first ? target : level + (target - level) * (target > level ? 0.55 : 0.14);
      first = false;
      el.style.setProperty("--leo-level", level.toFixed(3));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [source]);

  return (
    <div
      ref={orbRef}
      className={cn("leo-orb", className)}
      data-state={state}
      data-source={source ?? "none"}
      style={{ width: size, height: size, ["--leo-level" as string]: 0 } as CSSProperties}
      aria-hidden="true"
    >
      <span className="leo-orb__glow" />
      <span className="leo-orb__ring leo-orb__ring--3" />
      <span className="leo-orb__ring leo-orb__ring--2" />
      <span className="leo-orb__ring leo-orb__ring--1" />
      <span className="leo-orb__arc" />
      <LeoMark size={Math.round(size * 0.5)} state={leoMarkStateFor(state)} className="leo-orb__mark" />
    </div>
  );
}
