'use client';
import { useEffect, useRef } from 'react';

/** Event fired after a Leo confirm card ran (see LeoLauncher). */
export const LEO_DATA_CHANGED_EVENT = 'yogaos:leo-data-changed';

/** Re-run `reload` when Leo changes data (a confirmed card), so the open list shows it. */
export function useLeoRefresh(reload: () => unknown): void {
  const ref = useRef(reload);
  ref.current = reload;
  useEffect(() => {
    const on = () => void ref.current();
    window.addEventListener(LEO_DATA_CHANGED_EVENT, on);
    return () => window.removeEventListener(LEO_DATA_CHANGED_EVENT, on);
  }, []);
}
