"use client";
/**
 * Leo's action cards (ported from the hotel app).
 *
 * `ActionCardView` is the confirmation card of one prepared write: it shows the server's summary and walks
 * pending -> executing -> completed | failed (retry) | cancelled | superseded. It never claims success on its
 * own: "Done" appears only after the server answered `completed` (the store patches the card).
 *
 * `ActionResult` is the app-written chat message that reports how a card ended; the server message is
 * rendered as safe markdown and stays selectable.
 */
import { useState, type ElementType } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Ban, Check, CheckCircle2, Copy, Loader2, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui";
import { Markdown } from "@/components/assistant/markdown";
import type { CardStatus, ChatCard, ChatMsg } from "./store";

const BADGE: Record<CardStatus, { label: string; className: string }> = {
  pending: { label: "Needs confirmation", className: "border-warning/30 bg-warning/10 text-warning" },
  executing: { label: "Working", className: "border-leo-accent-border bg-accent text-primary" },
  completed: { label: "Done", className: "border-success/30 bg-success/10 text-success" },
  failed: { label: "Failed", className: "border-danger/30 bg-danger/10 text-danger" },
  cancelled: { label: "Cancelled", className: "border-border bg-leo-surface text-muted-foreground" },
  superseded: { label: "Replaced", className: "border-border bg-leo-surface text-muted-foreground" },
};

/** The completed card's note: its result is the app-written chat message right below it. */
export const CARD_DONE_NOTE = "Done. The result is in the message below.";
export const CARD_DONE_SHORT = "Done.";

/** A spaced em dash in model text reads as ", " (house rule: no em dashes in what users see). */
export const EM_DASH_RE = new RegExp(` ${String.fromCharCode(0x2014)} `, "g");

/** "Hotel (HTL) (HTL)" -> "Hotel (HTL)": a repeated bracket of a name is shown once. */
export function dedupeParens(line: string): string {
  return line.replace(/\(([^()]+)\)(?:\s*\(\1\))+/g, "($1)");
}

/** The summary packs its values with " | "; one value per line reads better on a narrow card. */
export function summaryLines(summary: unknown): string[] {
  return String(summary ?? "")
    .split(/\s+\|\s+/)
    .map((s) => dedupeParens(s.trim()))
    .filter(Boolean);
}

/** Summary parts not already shown as a "label value" row (the thing the card is about, e.g. a quoted title). */
export function summarySubject(summary: unknown, rows: { label: string; value: string }[]): string[] {
  const norm = (x: string) => x.replace(/s+/g, " ").trim().toLowerCase();
  const shown = rows.map((r) => norm(`${r.label} ${r.value}`));
  const values = rows.map((r) => norm(r.value));
  return summaryLines(summary).filter((part) => {
    const p = norm(part);
    return !shown.includes(p) && !values.includes(p);
  });
}

/** An in-app path the user can follow (never a protocol-relative or external URL). */
export function isInternalRoute(route: string | null | undefined): route is string {
  return !!route && /^\/(?![/\\])/.test(route) && !route.includes("\\");
}

function OpenPageLink({ route, onNavigate }: { route: string; onNavigate?: () => void }) {
  return (
    <Link
      href={route}
      onClick={onNavigate}
      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-leo-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-leo-surface-hover"
    >
      Open page <ArrowUpRight className="h-3.5 w-3.5" />
    </Link>
  );
}

export type ActionCardViewProps = {
  card: ChatCard;
  /** True for the one card Confirm / Cancel / Retry currently apply to, while nothing else is running. */
  actionable: boolean;
  onConfirm: (cardId: string) => void;
  onCancel: (cardId: string) => void;
  /** Called when the user follows "Open page" (the floating panel may close itself). */
  onNavigate?: () => void;
  /** A result message follows this card in the chat. */
  resultBelow?: boolean;
};

const outlineBtn = "h-7 bg-leo-surface text-xs hover:bg-leo-surface-hover";

export function ActionCardView({ card, actionable, onConfirm, onCancel, onNavigate, resultBelow = true }: ActionCardViewProps) {
  const { action, status } = card;
  const badge = BADGE[status] ?? BADGE.superseded;
  const rows = action.lines?.filter((l) => l.label || l.value) ?? [];
  const lines = rows.length ? [] : summaryLines(action.summary);
  // The summary's parts that no row repeats (e.g. the quoted task title "Fix login") are the card's subject.
  const subject = rows.length ? summarySubject(action.summary, rows) : [];
  const route = card.resultRoute || action.route;
  const showOpen = isInternalRoute(route) && status === "completed";
  const muted = status === "cancelled" || status === "superseded";
  const danger = !!action.danger;
  const Shield = danger ? ShieldAlert : ShieldCheck;

  return (
    <div
      className={cn(
        "mt-3 overflow-hidden rounded-lg border bg-leo-surface-2",
        status === "pending" ? (danger ? "border-danger/40" : "border-warning/40") : status === "failed" ? "border-danger/30" : "border-border",
      )}
      data-card-status={status}
      data-card-id={action.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Shield className={cn("h-4 w-4 shrink-0", danger ? "text-danger" : "text-primary")} />
          <span className={cn("truncate text-xs font-semibold", muted ? "text-muted-foreground" : "text-foreground")}>{action.title}</span>
          {action.queue && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-leo-accent-border bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-primary">
              Task {action.queue.position}/{action.queue.total}
            </span>
          )}
        </div>
        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", badge.className)}>
          {status === "executing" && <Loader2 className="h-3 w-3 animate-spin" />}
          {badge.label}
        </span>
      </div>

      <div className="space-y-2.5 p-3.5">
        {subject.length > 0 && (
          <p className={cn("break-words text-sm font-semibold", muted ? "text-muted-foreground" : "text-foreground")} data-card-subject>
            {subject.join(" · ")}
          </p>
        )}
        {rows.length > 0 ? (
          <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm", muted ? "text-muted-foreground" : "text-foreground")}>
            {rows.map((r, i) => (
              <div key={i} className="contents">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="whitespace-pre-wrap break-words">{r.value}</dd>
              </div>
            ))}
          </dl>
        ) : lines.length > 0 ? (
          <ul className={cn("space-y-0.5 text-sm", muted ? "text-muted-foreground" : "text-foreground")}>
            {lines.map((line, i) => <li key={i} className="whitespace-pre-wrap break-words">{line}</li>)}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{action.title}</p>
        )}

        {action.queue?.next && status === "pending" && (
          <p className="rounded-md border border-border/70 bg-leo-surface px-2.5 py-1.5 text-[11px] text-muted-foreground">
            Next in queue ({action.queue.position + 1}/{action.queue.total}): <span className="font-medium text-foreground">{action.queue.next}</span>
          </p>
        )}

        {status === "pending" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <span className="text-xs text-muted-foreground">
              {actionable ? 'Nothing is saved until you confirm. You can also type "confirm" or "cancel".' : "Nothing is saved until you confirm."}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className={outlineBtn} disabled={!actionable} onClick={() => onCancel(action.id)}>
                <X className="h-3.5 w-3.5" /> Cancel
              </Button>
              <Button size="sm" variant={danger ? "danger" : "default"} className="h-7 text-xs" disabled={!actionable} onClick={() => onConfirm(action.id)}>
                <Check className="h-3.5 w-3.5" /> Confirm
              </Button>
            </div>
          </div>
        )}

        {status === "executing" && (
          <p className="flex items-center gap-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving, please wait…
          </p>
        )}

        {status === "completed" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-success">
              <CheckCircle2 className="h-4 w-4" /> {resultBelow ? CARD_DONE_NOTE : CARD_DONE_SHORT}
            </span>
            {showOpen && <OpenPageLink route={route} onNavigate={onNavigate} />}
          </div>
        )}

        {status === "failed" && (
          <div className="space-y-2.5 border-t border-border pt-2.5">
            <p className="flex select-text items-start gap-1.5 whitespace-pre-wrap break-words text-xs text-danger" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{card.message || "The action could not be completed."}</span>
            </p>
            <div className="flex items-center justify-end gap-2">
              <Button size="sm" variant="outline" className={outlineBtn} disabled={!actionable} onClick={() => onCancel(action.id)}>
                <X className="h-3.5 w-3.5" /> Cancel
              </Button>
              <Button size="sm" className="h-7 text-xs" disabled={!actionable} onClick={() => onConfirm(action.id)}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          </div>
        )}

        {status === "cancelled" && (
          <p className="flex items-center gap-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground">
            <Ban className="h-3.5 w-3.5" /> Cancelled. Nothing was changed.
          </p>
        )}

        {status === "superseded" && (
          <p className="flex items-center gap-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground">
            <Ban className="h-3.5 w-3.5" /> {card.message || "Replaced by a newer request. Nothing was changed by this card."}
          </p>
        )}
      </div>
    </div>
  );
}

/* ───────────── result message ───────────── */

type ResultStatus = NonNullable<ChatMsg["resultStatus"]>;

const RESULT_TONE: Record<ResultStatus, { title: string; box: string; head: string; Icon: ElementType }> = {
  completed: { title: "Done", box: "border-success/30 bg-success/10", head: "text-success", Icon: CheckCircle2 },
  failed: { title: "Failed", box: "border-danger/30 bg-danger/10", head: "text-danger", Icon: AlertTriangle },
  cancelled: { title: "Cancelled", box: "border-border bg-leo-surface-2", head: "text-muted-foreground", Icon: Ban },
};

export function CopyText({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-leo-surface-hover hover:text-foreground"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : label}
    </button>
  );
}

/** "Done: Create task" style heading of a result message. */
export function resultHeading(m: Pick<ChatMsg, "resultStatus" | "resultTitle">, statusTitle: string): string {
  return m.resultTitle ? `${statusTitle}: ${m.resultTitle}` : statusTitle;
}

export function ActionResult({ m }: { m: ChatMsg }) {
  const tone = RESULT_TONE[m.resultStatus ?? "failed"] ?? RESULT_TONE.failed;
  return (
    <div className={cn("rounded-lg border px-3.5 py-3", tone.box)} data-result-status={m.resultStatus}>
      <p className={cn("flex items-center gap-1.5 text-xs font-semibold", tone.head)}>
        <tone.Icon className="h-4 w-4 shrink-0" />
        <span className="truncate" data-result-heading>{resultHeading(m, tone.title)}</span>
      </p>
      {m.content && <Markdown text={m.content.replace(EM_DASH_RE, ", ")} className="mt-1.5 cursor-text select-text leading-relaxed" />}
      {m.resultStatus === "completed" && m.content && (
        <div className="mt-2"><CopyText text={m.content} /></div>
      )}
    </div>
  );
}
