import * as React from 'react';
import { cn } from './utils.js';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'success' | 'warning' | 'destructive' | 'outline';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const baseStyles =
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-all duration-150 ease-out focus:outline-none focus:ring-2 focus:ring-offset-2';

  const variants = {
    default:
      'border-stone-200 bg-stone-900 text-stone-50 hover:bg-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700',
    success:
      'border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/60',
    warning:
      'border-transparent bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/60',
    destructive:
      'border-transparent bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300 dark:border-red-800/60',
    outline: 'text-stone-950 border-stone-200 dark:text-stone-200 dark:border-stone-700',
  };

  return <div className={cn(baseStyles, variants[variant], className)} {...props} />;
}
