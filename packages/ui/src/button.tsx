import * as React from 'react';
import { cn } from './utils.js';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'soft' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading = false, disabled, children, ...props }, ref) => {
    const baseStyles =
      'inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-150 ease-out rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-600/50 dark:focus-visible:ring-offset-stone-950 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 cursor-pointer select-none whitespace-nowrap';

    const variants = {
      primary:
        'bg-emerald-700 text-white shadow-xs hover:bg-emerald-800 hover:shadow-sm dark:bg-emerald-600 dark:hover:bg-emerald-500',
      secondary:
        'bg-stone-100 text-stone-900 hover:bg-stone-200/80 border border-stone-200/70 dark:bg-stone-800 dark:text-stone-100 dark:border-stone-700 dark:hover:bg-stone-700',
      soft:
        'bg-emerald-50 text-emerald-900 border border-emerald-200/80 hover:bg-emerald-100/80 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/70 dark:hover:bg-emerald-900/50',
      outline:
        'border border-stone-300/90 bg-white/80 hover:bg-stone-50 hover:border-stone-400 text-stone-800 dark:border-stone-700 dark:bg-stone-900/60 dark:text-stone-200 dark:hover:bg-stone-800 dark:hover:border-stone-600',
      ghost:
        'bg-transparent hover:bg-stone-100/90 text-stone-700 dark:text-stone-300 dark:hover:bg-stone-800/80',
      danger: 'bg-rose-600 text-white shadow-xs hover:bg-rose-700 focus-visible:ring-rose-500',
    };

    const sizes = {
      sm: 'min-h-[34px] text-xs px-3 py-1.5',
      md: 'min-h-[38px] text-sm px-4 py-2',
      lg: 'min-h-[44px] text-base px-6 py-2.5',
      icon: 'h-9 w-9 p-0',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      >
        {loading && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            className="h-3.5 w-3.5 animate-spin shrink-0"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v3a5 5 0 0 0-5 5H4Z" />
          </svg>
        )}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
