"use client";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { OPEN_ASSISTANT_EVENT } from "@/lib/leo/types";
import { useLeoLiveBanner } from "@/lib/leo/live-preview";
import { LeoMark } from "./LeoMark";

const pathOf = (r: string) => r.split(/[?#]/)[0].replace(/\/+$/, "") || "/";

export function matchesPreviewRoute(pathname: string | null | undefined, route: string | null | undefined): boolean {
  if (!pathname || !route) return false;
  const cur = pathOf(pathname);
  const target = pathOf(route);
  if (cur === target) return true;
  // e.g. action route "/tasks" matches "/tasks/weekly", or "/projects/123" starts on "/projects"
  return target !== "/" && (cur.startsWith(target + "/") || target.startsWith(cur + "/"));
}

/**
 * Live banner shown at the top of the target page while Leo is preparing a confirmation card for that page.
 * Keeps everything transparent on-screen instead of working headlessly.
 */
export function LeoLiveBanner() {
  const pathname = usePathname();
  const preview = useLeoLiveBanner();
  if (!preview || preview.status !== "pending_confirm") return null;
  if (pathOf(pathname || "/") === "/assistant") return null;
  if (!matchesPreviewRoute(pathname, preview.route)) return null;

  return (
    <div
      data-leo-live-banner
      className="leo-theme mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-leo-accent-border bg-leo-surface px-3.5 py-2.5 shadow-sm"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <LeoMark size={26} state="thinking" />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Leo is preparing: {preview.title}</span>
          </p>
          <p className="truncate text-xs text-muted-foreground">{preview.summary}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT))}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-leo-accent-border bg-accent px-2.5 text-xs font-medium text-primary transition-colors hover:bg-leo-accent-soft-hover"
      >
        Review &amp; Confirm in Leo
      </button>
    </div>
  );
}
