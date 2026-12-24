'use client';

import { useEffect, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';

const butterfly = '/animations/butterfly.svg';
const stillButterfly = '/animations/butterfly-static.svg';
const reducedMotion = '(prefers-reduced-motion: reduce)';

export function useLoginNavigation() {
  const [navigating, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(false);
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  function handoff(url: string) {
    setLeaving(true);
    window.location.assign(url);
  }

  return { navigating: navigating || leaving, startTransition, handoff };
}

export function LoginStatus({ pending, opening }: { pending: boolean; opening: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <>
      <link rel="preload" as="image" href={butterfly} media="(prefers-reduced-motion: no-preference)" />
      <link rel="preload" as="image" href={stillButterfly} media={reducedMotion} />
      <span role="status" className="sr-only">
        {pending ? (opening ? 'Opening your workspace…' : 'Signing you in…') : ''}
      </span>
      {pending && mounted && createPortal(
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 grid place-items-center bg-stone-50/75 dark:bg-stone-950/75 motion-safe:animate-[sectionEnter_160ms_ease-out_both]"
          data-login-transition=""
        >
          <picture>
            <source media={reducedMotion} srcSet={stillButterfly} />
            {/* eslint-disable-next-line @next/next/no-img-element -- Keep the source SVG animation intact. */}
            <img src={butterfly} alt="" width={328} height={408}
              style={{ display: 'block', width: 'min(56vw, 40svh, 250px)', height: 'auto' }} />
          </picture>
        </div>,
        document.body
      )}
    </>
  );
}
