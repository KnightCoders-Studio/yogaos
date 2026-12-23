import * as React from 'react';
import { cn } from './utils.js';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'sage' | 'ivory' | 'ghost';
  interactive?: boolean;
}

export function Card({ className, variant = 'default', interactive = false, ...props }: CardProps) {
  const variants = {
    default:
      'border border-stone-200/90 bg-white text-stone-950 shadow-xs dark:border-stone-800 dark:bg-stone-900/95 dark:text-stone-100',
    elevated:
      'border border-stone-200/80 bg-white text-stone-950 shadow-md dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100',
    sage:
      'border border-emerald-200/80 bg-emerald-50/45 text-stone-950 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-stone-100',
    ivory:
      'border border-stone-200/80 bg-[#fcfaf4] text-stone-950 shadow-xs dark:border-stone-800 dark:bg-[#1c1814] dark:text-stone-100',
    ghost: 'border border-transparent bg-transparent text-stone-950 dark:text-stone-100',
  };

  return (
    <div
      className={cn(
        'rounded-2xl transition-all duration-200 ease-out',
        variants[variant],
        interactive &&
          'cursor-pointer hover:-translate-y-0.5 hover:border-emerald-500/50 hover:shadow-md dark:hover:border-emerald-600/50',
        className
      )}
      {...props}
    />
  );
}

/**
 * Roomier default padding from `sm` up, but only on the sides the caller did not set.
 * tailwind-merge treats `p-4` and `sm:p-6` as unrelated, so a plain `sm:p-6` default
 * would silently override the caller's padding on every screen wider than a phone.
 */
function widePadding(className: string | undefined, top: boolean) {
  const sets = (...keys: string[]) =>
    new RegExp(`(?:^|\\s)(?:${keys.join('|')})-`).test(className ?? '');
  return cn(
    !sets('p', 'px') && 'sm:px-6',
    top && !sets('p', 'py', 'pt') && 'sm:pt-6',
    !sets('p', 'py', 'pb') && 'sm:pb-6'
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col space-y-1.5 p-5', widePadding(className, true), className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        'text-xl sm:text-2xl font-semibold leading-snug tracking-tight text-stone-900 dark:text-stone-100',
        className
      )}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm leading-relaxed text-stone-500 dark:text-stone-400', className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5 pt-0', widePadding(className, false), className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex items-center gap-3 border-t border-stone-100 px-5 py-4 sm:px-6 dark:border-stone-800/80', className)}
      {...props}
    />
  );
}
