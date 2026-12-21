'use client';

import * as React from 'react';
import { cn } from './utils.js';

interface TabsContextValue {
  value: string;
  setValue: (next: string) => void;
  variant: 'pills' | 'underline';
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

export function Tabs({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  variant = 'pills',
  className,
  children,
}: {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: 'pills' | 'underline';
  className?: string;
  children: React.ReactNode;
}) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue;
  const setValue = React.useCallback(
    (next: string) => {
      if (controlledValue === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    [controlledValue, onValueChange]
  );

  return (
    <TabsContext.Provider value={{ value, setValue, variant }}>
      <div className={cn('space-y-4', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export function TabList({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const ctx = React.useContext(TabsContext);
  const isUnderline = ctx?.variant === 'underline';
  return (
    <div
      role="tablist"
      className={cn(
        'flex items-center gap-1 overflow-x-auto',
        isUnderline
          ? 'border-b border-stone-200 dark:border-stone-800 gap-2'
          : 'rounded-2xl border border-stone-200/90 bg-white/95 p-1.5 shadow-xs dark:border-stone-800 dark:bg-stone-900/90',
        className
      )}
      {...props}
    />
  );
}

export function TabTrigger({
  value,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string }) {
  const ctx = React.useContext(TabsContext);
  const active = ctx?.value === value;
  const isUnderline = ctx?.variant === 'underline';

  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={(e) => {
        ctx?.setValue(value);
        props.onClick?.(e);
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer',
        isUnderline
          ? cn(
              '-mb-px border-b-2 px-3.5 py-2.5 text-sm',
              active
                ? 'border-emerald-700 text-emerald-800 font-semibold dark:border-emerald-400 dark:text-emerald-300'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
            )
          : cn(
              'min-h-[34px] rounded-xl px-3.5 py-1.5 text-xs sm:text-sm',
              active
                ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'
            ),
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function TabPanel({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = React.useContext(TabsContext);
  if (ctx?.value !== value) return null;
  return (
    <div role="tabpanel" className={cn('animate-tab-enter', className)}>
      {children}
    </div>
  );
}
