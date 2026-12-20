"use client";
/**
 * Quick replies under a question Leo asked (ported from the hotel app's wizard chips, Leo gold).
 * Tapping a chip sends its value as the user's reply (it shows up in the chat like a typed answer). Only the
 * latest message's chips are live: older ones stay visible but disabled. Plain buttons, so Tab / Enter /
 * Space work.
 */
import { cn } from "@/lib/utils";

export type QuickReply = { label: string; value: string };

export function QuickReplies({ chips, active, onChip }: { chips: QuickReply[]; active: boolean; onChip: (chip: QuickReply) => void }) {
  const shown = chips.filter((c) => c.label?.trim()).slice(0, 12);
  if (!shown.length) return null;
  return (
    <div className="mt-3 space-y-2" data-quick-replies>
      <div role="group" aria-label="Quick replies" className="flex flex-wrap gap-1.5">
        {shown.map((chip, i) => (
          <button
            key={`${chip.label}-${i}`}
            type="button"
            disabled={!active}
            data-quick-reply
            onClick={() => active && onChip(chip)}
            className={cn(
              "inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-left text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              "border-leo-accent-border bg-accent text-primary hover:bg-primary hover:text-primary-foreground",
              "disabled:cursor-default disabled:opacity-45 disabled:hover:bg-accent disabled:hover:text-primary",
            )}
          >
            <span className="truncate">{chip.label.trim().slice(0, 80)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
