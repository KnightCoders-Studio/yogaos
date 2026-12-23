'use client';

import { usePathname } from 'next/navigation';

export function AcademyMain({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const isFullSite = path === '/' || path === '/website-preview' || path === '/site' || path.startsWith('/site/');
  return (
    <main className={isFullSite ? 'w-full' : 'w-full px-3 py-4 sm:px-6 lg:px-8 sm:py-6'}>
      {children}
    </main>
  );
}
