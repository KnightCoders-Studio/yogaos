'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Eye } from 'lucide-react';
import { leaveOwnerView, readOwnerView, type OwnerView } from '../lib/owner-view';

/** Reminds the owner whose dashboard this is, on every page of the view. */
export function OwnerViewBar() {
  const path = usePathname();
  const [view, setView] = useState<OwnerView | null>(null);
  useEffect(() => { setView(readOwnerView()); }, [path]);
  if (!view) return null;
  return <div role="status" className="flex items-center justify-between gap-3 bg-amber-100 px-3 py-2 text-xs font-medium text-amber-950 sm:px-6 sm:text-sm lg:px-8 dark:bg-amber-950 dark:text-amber-100">
    <span className="flex min-w-0 items-center gap-2"><Eye size={16} aria-hidden="true" className="shrink-0" /><span>{view.fullName}&rsquo;s dashboard, owner view. You can look at everything; only the student can make changes.</span></span>
    <button type="button" onClick={leaveOwnerView} className="shrink-0 cursor-pointer rounded-lg bg-amber-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-900 dark:bg-amber-200 dark:text-amber-950 dark:hover:bg-amber-100">Exit view</button>
  </div>;
}
