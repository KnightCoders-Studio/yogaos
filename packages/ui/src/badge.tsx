import * as React from 'react';
import { cn } from './utils.js';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'brand' | 'success' | 'warning' | 'destructive' | 'info' | 'outline';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const baseStyles =
    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';

  const variants = {
    default:
      'border-stone-200/80 bg-stone-900 text-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100',
    brand:
      'border-emerald-200 bg-emerald-700 text-white dark:border-emerald-700 dark:bg-emerald-600',
    success:
      'border-emerald-200/70 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
    warning:
      'border-amber-200/80 bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
    destructive:
      'border-rose-200/80 bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
    info:
      'border-sky-200/80 bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/60',
    outline:
      'border-stone-200/90 bg-white/70 text-stone-700 dark:border-stone-700 dark:bg-stone-900/50 dark:text-stone-300',
  };

  return <div className={cn(baseStyles, variants[variant], className)} {...props} />;
}
