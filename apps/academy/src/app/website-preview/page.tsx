'use client';

import { useEffect, useState } from 'react';
import { StudioWebsiteConfigSchema, type PublicStudioWebsitePayload } from '@yogaos/contracts';
import { StudioLanding } from '../../components/studio-landing';

const MANAGEMENT = (process.env.NEXT_PUBLIC_MANAGEMENT_URL || 'http://localhost:3001').replace(/\/$/, '');

/** Shown inside the owner's Website Builder: draws the unsaved draft it sends. Nothing is stored or submitted. */
export default function WebsitePreview() {
  const [site, setSite] = useState<PublicStudioWebsitePayload | null>(null);
  useEffect(() => {
    const origin = new URL(MANAGEMENT).origin;
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent || event.data?.type !== 'website-draft') return;
      const config = StudioWebsiteConfigSchema.safeParse(event.data.payload?.config);
      if (config.success) setSite({ ...event.data.payload, config: config.data });
      if (typeof event.data.scrollTo === 'string' && event.data.scrollTo) setTimeout(() => {
        // Not scrollIntoView: that would also scroll the Website Builder around this frame.
        const el = document.getElementById(event.data.scrollTo);
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 60, behavior: 'smooth' });
      }, 80);
    };
    // Links would leave the preview; only jumps within the page work here.
    const stay = (event: MouseEvent) => { const href = (event.target as Element).closest?.('a')?.getAttribute('href'); if (href && !href.startsWith('#')) { event.preventDefault(); event.stopPropagation(); } };
    window.addEventListener('message', receive);
    document.addEventListener('click', stay, true);
    if (window.parent !== window) window.parent.postMessage({ type: 'website-preview-ready' }, origin);
    return () => { window.removeEventListener('message', receive); document.removeEventListener('click', stay, true); };
  }, []);
  if (!site) return <p className="py-20 text-center text-sm text-stone-500">Open the Website Builder to see your preview here.</p>;
  return <StudioLanding site={site} preview />;
}
