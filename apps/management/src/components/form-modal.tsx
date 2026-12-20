'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * Popup used for every create / edit form in Institute Management.
 * Closes on Esc, on the backdrop or with the X; locks page scroll while open
 * and puts focus on the first field. `error` is shown inside the popup so a
 * failed save is visible without closing it.
 */
export function FormModal({ title, subtitle, eyebrow, onClose, children, error, size = 'lg' }: {
  title: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  error?: string;
  size?: 'sm' | 'lg' | 'xl';
}) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    setMounted(true);
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => {
      const first = panelRef.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
      (first ?? panelRef.current)?.focus();
    }, 30);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  if (!mounted) return null;
  const width = size === 'sm' ? 'max-w-md' : size === 'xl' ? 'max-w-4xl' : 'max-w-2xl';
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4" role="presentation">
      <div className="absolute inset-0 bg-stone-950/60 backdrop-blur-sm" onClick={() => closeRef.current()} aria-hidden="true" />
      <div ref={panelRef} role="dialog" aria-modal="true" tabIndex={-1} className={`relative flex max-h-[92vh] w-full ${width} flex-col overflow-hidden rounded-t-2xl border border-stone-200 bg-white text-stone-900 shadow-2xl outline-none dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100 sm:rounded-2xl`}>
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-800">
          <div className="min-w-0">
            {eyebrow && <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">{eyebrow}</p>}
            <h3 className="text-lg font-bold leading-tight">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={() => closeRef.current()} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">
          {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</p>}
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
