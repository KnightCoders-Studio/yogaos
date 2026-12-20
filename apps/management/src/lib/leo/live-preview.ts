"use client";
/**
 * Leo's live-view channel:
 * 1. `useLeoLiveBanner()` tracks the open confirmation card so pages show `<LeoLiveBanner />`.
 * 2. `useLeoLiveDraft(type)` tracks the live form values Leo is collecting step-by-step (e.g. `task.create`)
 *    so the actual modal/form on the target page opens and fills in real time as the user answers.
 */
import { useSyncExternalStore } from "react";
import type { LeoCardAction, LeoDraftAction } from "./types";

export type LivePreviewStatus = "draft" | "pending_confirm" | "executed" | "cancelled";

export type LiveCardPreview = {
  id: string;
  type: string;
  title: string;
  summary: string;
  lines?: { label: string; value: string }[];
  route: string | null;
  status: "pending_confirm" | "executed" | "cancelled";
  updatedAt: number;
};

export type LiveDraftPreview = {
  id: string;
  type: string;
  label: string;
  route: string;
  fields: Record<string, unknown>;
  activeField: string | null;
  status: LivePreviewStatus;
  actionId?: string;
  updatedAt: number;
};

let currentCard: LiveCardPreview | null = null;
let currentDraft: LiveDraftPreview | null = null;
const cardListeners = new Set<() => void>();
const draftListeners = new Set<() => void>();
const settledDraftTimers = new Set<ReturnType<typeof setTimeout>>();

function notify(set: Set<() => void>) {
  set.forEach((l) => {
    try {
      l();
    } catch {
      /* listener must never break the store */
    }
  });
}

export function publishLiveDraft(draft: LeoDraftAction): void {
  for (const t of settledDraftTimers) clearTimeout(t);
  settledDraftTimers.clear();
  if (draft.activeField === "__clear") {
    clearLiveDraft(draft.type);
    return;
  }
  currentDraft = {
    id: draft.id,
    type: draft.type,
    label: draft.label,
    route: draft.route,
    fields: { ...(draft.fields ?? {}) },
    activeField: draft.activeField ?? null,
    status: "draft",
    updatedAt: Date.now(),
  };
  notify(draftListeners);
}

export function clearLiveDraft(type?: string): void {
  if (!currentDraft) return;
  if (type && currentDraft.type !== type) return;
  currentDraft = null;
  notify(draftListeners);
}

export function publishLiveCard(card: LeoCardAction): void {
  currentCard = {
    id: card.id,
    type: card.type,
    title: card.title,
    summary: card.summary,
    lines: card.lines,
    route: card.route ?? null,
    status: "pending_confirm",
    updatedAt: Date.now(),
  };
  notify(cardListeners);

  if (currentDraft && currentDraft.type === card.type) {
    currentDraft = {
      ...currentDraft,
      status: "pending_confirm",
      actionId: card.id,
      activeField: null,
      updatedAt: Date.now(),
    };
    notify(draftListeners);
  }
}

export function settleLiveCard(cardId: string, status: "executed" | "cancelled"): void {
  if (currentCard && currentCard.id === cardId) {
    currentCard = { ...currentCard, status, updatedAt: Date.now() };
    notify(cardListeners);
    setTimeout(() => {
      if (currentCard && currentCard.id === cardId && currentCard.status !== "pending_confirm") {
        currentCard = null;
        notify(cardListeners);
      }
    }, 1500);
  }
  if (currentDraft && (currentDraft.actionId === cardId || currentDraft.status === "draft")) {
    const settledId = currentDraft.id;
    currentDraft = { ...currentDraft, status, activeField: null, updatedAt: Date.now() };
    notify(draftListeners);
    const t = setTimeout(() => {
      if (currentDraft && currentDraft.id === settledId && currentDraft.status !== "draft" && currentDraft.status !== "pending_confirm") {
        currentDraft = null;
        notify(draftListeners);
      }
    }, 900);
    settledDraftTimers.add(t);
  }
}

export function clearLiveCards(): void {
  let changed = false;
  if (currentCard) {
    currentCard = null;
    notify(cardListeners);
    changed = true;
  }
  if (currentDraft) {
    currentDraft = null;
    notify(draftListeners);
    changed = true;
  }
  void changed;
}

const subscribeCard = (fn: () => void) => {
  cardListeners.add(fn);
  return () => {
    cardListeners.delete(fn);
  };
};
const getCardSnapshot = () => currentCard;
const getCardServerSnapshot = (): LiveCardPreview | null => null;

export function useLeoLiveBanner(): LiveCardPreview | null {
  return useSyncExternalStore(subscribeCard, getCardSnapshot, getCardServerSnapshot);
}

const subscribeDraft = (fn: () => void) => {
  draftListeners.add(fn);
  return () => {
    draftListeners.delete(fn);
  };
};
const getDraftSnapshot = () => currentDraft;
const getDraftServerSnapshot = (): LiveDraftPreview | null => null;

export function useLeoLiveDraft(actionType: string): LiveDraftPreview | null {
  const draft = useSyncExternalStore(subscribeDraft, getDraftSnapshot, getDraftServerSnapshot);
  return draft && draft.type === actionType ? draft : null;
}

/** Highlight classes for a form field actively being filled by Leo. */
export function leoFieldClass(activeField: string | null | undefined, ...names: string[]): string {
  if (!activeField || !names.includes(activeField)) return "";
  return "ring-2 ring-amber-400/80 border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 rounded-md transition-all";
}
