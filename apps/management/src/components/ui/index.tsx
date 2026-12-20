"use client";
// Minimal UI primitives used by Assistant Leo (ported from Technova's components/ui). Styled with the Leo theme
// tokens (bg-primary, border-border ...) that only resolve inside `.leo-theme` (see globals.css).
import { forwardRef, useSyncExternalStore, type ButtonHTMLAttributes, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" | "ghost" | "danger"; size?: "sm" | "md" | "icon" };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "default", size = "md", className, type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-sm" : size === "icon" ? "h-9 w-9" : "h-9 px-4 text-sm",
        variant === "default" && "bg-primary text-primary-foreground hover:bg-leo-accent-hover",
        variant === "outline" && "border border-border bg-transparent text-foreground hover:bg-muted",
        variant === "ghost" && "bg-transparent text-foreground hover:bg-muted",
        variant === "danger" && "bg-danger text-white hover:bg-danger/90",
        className,
      )}
      {...rest}
    />
  );
});

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("h-9 rounded-md border border-input bg-leo-surface px-2 text-sm text-foreground", className)} {...rest} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-muted", className)} />;
}

export function Avatar({ name, src, size = 32, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
  return src ? (
    <img src={src} alt="" width={size} height={size} className={cn("rounded-full object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span className={cn("inline-flex items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground", className)} style={{ width: size, height: size }}>
      {initials}
    </span>
  );
}

/* Leo's HUD flag: lets other code know the assistant panel is open. YogaOS dialogs don't need it. */
let hudOpen = false;
export function setAssistantHudOpen(open: boolean): void {
  hudOpen = open;
  if (typeof document !== "undefined") document.documentElement.toggleAttribute("data-leo-open", open);
}
export const isAssistantHudOpen = () => hudOpen;

/** Is a modal dialog open on the page? (Leo's closed launcher hides itself so it never covers dialog buttons.) */
function subscribeDialogs(cb: () => void): () => void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => undefined;
  const mo = new MutationObserver(cb);
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "aria-modal", "role"] });
  return () => mo.disconnect();
}
function anyDialogOpen(): boolean {
  if (typeof document === "undefined") return false;
  return !!document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([data-ai-assistant-hud] *)');
}
export function useAnyDialogOpen(): boolean {
  return useSyncExternalStore(subscribeDialogs, anyDialogOpen, () => false);
}
