import * as React from 'react';
import { cn } from './utils.js';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** The flying butterfly, as on the login page. It stands still for people who turned animations off. */
export function Butterfly({ width }: { width: string }) {
  return (
    <picture>
      <source media={REDUCED_MOTION} srcSet="/animations/butterfly-static.svg" />
      <img src="/animations/butterfly.svg" alt="" width={328} height={408} style={{ display: 'block', width, height: 'auto' }} />
    </picture>
  );
}

/**
 * Shown while something loads: `page` for a whole page, `over` floats above a page that is already there,
 * otherwise inside a card or section. Fast answers show nothing.
 */
export function Loader({ label = 'Loading…', page = false, over = false, className }: { label?: string; page?: boolean; over?: boolean; className?: string }) {
  return (
    <div role="status" className={cn('grid w-full place-items-center motion-safe:animate-[sectionEnter_200ms_ease-out_150ms_both]', over ? 'pointer-events-none fixed inset-0 z-30' : page ? 'min-h-[60vh] py-10' : 'py-6', className)}>
      <span className="sr-only">{label}</span>
      <Butterfly width={page || over ? 'min(40vw, 150px)' : '72px'} />
    </div>
  );
}
