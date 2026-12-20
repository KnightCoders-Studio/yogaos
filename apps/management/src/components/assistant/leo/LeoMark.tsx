"use client";
/**
 * Assistant Leo's badge: the gold lion on a dark disc inside a gold ring (ported from the hotel app).
 *
 * state="idle"      a slow breathing glow;
 * state="thinking"  the ring spins, a halo pulses, a light sweep crosses the lion and the lion "nods"
 *                   (shown while Leo reads data or prepares an action);
 * state="listening" a steady, brighter halo (a voice session is open and Leo is listening);
 * state="speaking"  the halo beats quickly (Leo is talking in voice mode);
 * state="still"     no animation.
 *
 * The artwork is `public/brand/leo-lion.png`. If it fails to load the badge shows a gold serif "L".
 * Animations respect prefers-reduced-motion (see `.leo-mark*` in globals.css).
 */
import { useState } from "react";
import { cn } from "@/lib/utils";

export const LEO_ART_SRC = "/brand/leo-lion.png";

export type LeoState = "idle" | "thinking" | "listening" | "speaking" | "still";

export function LeoMark({ size = 32, state = "idle", className, label }: {
  size?: number;
  state?: LeoState;
  className?: string;
  /** Accessible name; omit for a decorative badge next to visible text. */
  label?: string;
}) {
  const [artFailed, setArtFailed] = useState(false);
  return (
    <span
      className={cn("leo-mark", state !== "still" && `leo-mark--${state}`, className)}
      style={{ width: size, height: size, fontSize: size }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-state={state}
    >
      <span className="leo-mark__halo" />
      <span className="leo-mark__core">
        {artFailed ? (
          <span className="leo-mark__monogram leo-gold-text">L</span>
        ) : (
          <img src={LEO_ART_SRC} alt="" draggable={false} className="leo-mark__img" onError={() => setArtFailed(true)} />
        )}
        <span className="leo-mark__shine" />
      </span>
      <span className="leo-mark__ring" />
    </span>
  );
}

/** "Leo is thinking" line with the animated badge, shown while a reply is being prepared. */
export function LeoThinking({ text, size = 26 }: { text: string; size?: number }) {
  return (
    <div className="flex items-center gap-2.5 py-1 text-sm text-muted-foreground" role="status" aria-live="polite">
      <LeoMark size={size} state="thinking" />
      <span className="flex items-center">
        {text}
        <span className="leo-dots" aria-hidden="true"><i /><i /><i /></span>
      </span>
    </div>
  );
}
