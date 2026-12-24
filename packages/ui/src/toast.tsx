'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from './utils.js';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastEntry extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  push: (toast: ToastInput) => void;
  dismiss: (id: string) => void;
  /** Where <Toast> messages are drawn. */
  stack: HTMLElement | null;
}

const ToastContext = React.createContext<ToastContextValue>({
  push: () => {},
  dismiss: () => {},
  stack: null,
});

const VARIANT_CLASSES: Record<ToastVariant, string> = {
  info: 'border-stone-200 bg-white text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100',
  success:
    'border-emerald-200 bg-emerald-50/95 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/90 dark:text-emerald-100',
  warning:
    'border-amber-200 bg-amber-50/95 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/90 dark:text-amber-100',
  error:
    'border-rose-200 bg-rose-50/95 text-rose-950 dark:border-rose-800/70 dark:bg-rose-950/90 dark:text-rose-100',
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastEntry[]>([]);
  const [stack, setStack] = React.useState<HTMLElement | null>(null);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = React.useCallback(
    ({ title, description, variant = 'info', durationMs = 4200 }: ToastInput) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-4), { id, title, description, variant }]);
      if (durationMs > 0 && typeof window !== 'undefined') {
        window.setTimeout(() => dismiss(id), durationMs);
      }
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ push, dismiss, stack }}>
      {children}
      <div
        ref={setStack}
        className="pointer-events-none fixed left-4 top-20 z-[130] flex max-h-[calc(100dvh-6rem)] w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map((t) => (
          <ToastBox key={t.id} variant={t.variant} onDismiss={() => dismiss(t.id)}>
            <p className="font-semibold">{t.title}</p>
            {t.description && <p className="mt-0.5 opacity-85">{t.description}</p>}
          </ToastBox>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return React.useContext(ToastContext);
}

function ToastBox({ variant, onDismiss, children }: { variant: ToastVariant; onDismiss: () => void; children: React.ReactNode }) {
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      // A message drawn from inside a dialog or a card must not count as a click on it.
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'pointer-events-auto flex items-start justify-between gap-3 rounded-2xl border p-3.5 text-left shadow-lg backdrop-blur-sm animate-toast-enter',
        VARIANT_CLASSES[variant]
      )}
    >
      <div className="min-w-0 break-words text-sm font-medium">{children}</div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
        className="-m-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-65 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6l-12 12" />
        </svg>
      </button>
    </div>
  );
}

// A page and the form open on it can both hold the same message. Only the first one is drawn, and closing it closes all.
const showing = new Map<string, { dismiss: () => void }[]>();
const watchers = new Set<() => void>();
const watch = (changed: () => void) => {
  watchers.add(changed);
  return () => {
    watchers.delete(changed);
  };
};

/**
 * A success or error message as a popup at the top left. Render it in place of the message:
 * `{error && <Toast variant="error">{error}</Toast>}`. A success goes away by itself; an error stays until it is
 * closed or no longer rendered, so nobody misses why something did not work.
 */
export function Toast({ variant, onClose, children }: { variant: ToastVariant; onClose?: () => void; children: React.ReactNode }) {
  const { stack } = useToast();
  const text = React.Children.toArray(children).filter((c) => typeof c === 'string').join('');
  const [closed, setClosed] = React.useState<string | null>(null);
  const close = React.useRef(onClose);
  close.current = onClose;
  const dismiss = React.useCallback(() => {
    setClosed(text);
    close.current?.();
  }, [text]);
  React.useEffect(() => {
    if (variant === 'error') return;
    const timer = window.setTimeout(dismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [variant, dismiss]);
  // Sending a form again with the same mistake leaves the same text in place: show it once more.
  React.useEffect(() => {
    if (closed === null) return;
    const again = () => setClosed(null);
    window.addEventListener('submit', again, true);
    return () => window.removeEventListener('submit', again, true);
  }, [closed]);
  const key = `${variant}:${text}`;
  const [self] = React.useState(() => ({ dismiss }));
  self.dismiss = dismiss;
  const open = closed !== text;
  React.useEffect(() => {
    if (!open) return;
    showing.set(key, [...(showing.get(key) ?? []), self]);
    watchers.forEach((changed) => changed());
    return () => {
      const rest = (showing.get(key) ?? []).filter((t) => t !== self);
      if (rest.length) showing.set(key, rest);
      else showing.delete(key);
      watchers.forEach((changed) => changed());
    };
  }, [key, open, self]);
  const first = React.useSyncExternalStore(watch, () => showing.get(key)?.[0] === self, () => false);
  if (!stack || !open || !first) return null;
  return createPortal(<ToastBox variant={variant} onDismiss={() => [...(showing.get(key) ?? [])].forEach((t) => t.dismiss())}>{children}</ToastBox>, stack);
}
