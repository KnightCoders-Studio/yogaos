'use client';

import * as React from 'react';
import { cn } from './utils.js';

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6l-12 12" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={cn('h-4 w-4 shrink-0 transition-transform duration-200 ease-out', open && 'rotate-180')}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  );
}

const MODAL_SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  footer,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'w-full max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-2xl dark:border-stone-800 dark:bg-stone-900',
          MODAL_SIZES[size],
          className
        )}
      >
        {(title || description) && (
          <div className="flex items-start justify-between gap-4 border-b border-stone-100 px-5 py-4 dark:border-stone-800">
            <div className="min-w-0">
              {title && <h2 className="text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">{title}</h2>}
              {description && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            >
              <CloseIcon />
            </button>
          </div>
        )}
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-stone-100 bg-stone-50/60 px-5 py-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  side = 'right',
  title,
  description,
  widthClass = 'max-w-lg',
  footer,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  side?: 'left' | 'right';
  title?: string;
  description?: string;
  widthClass?: string;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex bg-stone-950/45 backdrop-blur-xs animate-fade-in',
        side === 'right' ? 'justify-end' : 'justify-start'
      )}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'flex h-full w-full flex-col border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-stone-900',
          side === 'right' ? 'border-l animate-drawer-right' : 'border-r animate-drawer-left',
          widthClass,
          className
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-100 px-5 py-4 dark:border-stone-800">
          <div className="min-w-0">
            {title && <h2 className="text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-stone-100 bg-stone-50/60 px-5 py-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Accordion({
  title,
  subtitle,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  className,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div
      className={cn(
        'rounded-2xl border border-stone-200/90 bg-white overflow-hidden dark:border-stone-800 dark:bg-stone-900',
        className
      )}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-stone-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/40 dark:hover:bg-stone-800/50 cursor-pointer"
      >
        <div className="min-w-0">
          <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</div>
          {subtitle && <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{subtitle}</div>}
        </div>
        <ChevronIcon open={isOpen} />
      </button>
      <div className="yoga-accordion-content" data-open={isOpen ? 'true' : 'false'}>
        <div className="yoga-accordion-inner">
          <div className="border-t border-stone-100 px-4 py-3.5 text-sm text-stone-700 dark:border-stone-800 dark:text-stone-300">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Tooltip({
  content,
  className,
  children,
}: {
  content: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = React.useState(false);

  return (
    <span
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-stone-800/80 bg-stone-900 px-2.5 py-1 text-[11px] font-medium text-stone-50 shadow-lg animate-popover-enter dark:border-stone-700 dark:bg-stone-800"
        >
          {content}
        </span>
      )}
    </span>
  );
}
