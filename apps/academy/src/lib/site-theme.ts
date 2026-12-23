'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { WebsiteTheme } from '@yogaos/contracts';

/**
 * Themes recolour the site's green (`emerald`) and accent (`lime`) Tailwind shades, which read
 * these CSS variables (see tailwind.config.ts). Green is the built-in look, so it sets nothing.
 */
const EMERALD = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const LIME = [100, 200, 300, 400, 600] as const;
const PALETTES: Record<Exclude<WebsiteTheme, 'green'>, { main: string[]; accent: string[] }> = {
  blue: { main: ['eff6ff', 'dbeafe', 'bfdbfe', '93c5fd', '60a5fa', '3b82f6', '2563eb', '1d4ed8', '1e40af', '1e3a8a', '172554'], accent: ['fef9c3', 'fef08a', 'fde047', 'facc15', '0891b2'] },
  purple: { main: ['f5f3ff', 'ede9fe', 'ddd6fe', 'c4b5fd', 'a78bfa', '8b5cf6', '7c3aed', '6d28d9', '5b21b6', '4c1d95', '2e1065'], accent: ['fef3c7', 'fde68a', 'fcd34d', 'fbbf24', 'c026d3'] },
  orange: { main: ['fff7ed', 'ffedd5', 'fed7aa', 'fdba74', 'fb923c', 'c2570c', 'b45309', '9a3412', '7c2d12', '652410', '431407'], accent: ['fef9c3', 'fef08a', 'fde047', 'facc15', 'b45309'] },
  rose: { main: ['fff1f2', 'ffe4e6', 'fecdd3', 'fda4af', 'fb7185', 'e11d48', 'be123c', '9f1239', '881337', '6d0f2e', '4c0519'], accent: ['fef3c7', 'fde68a', 'fcd34d', 'fbbf24', 'be185d'] },
};
const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

export function useSiteTheme(theme: WebsiteTheme) {
  useEffect(() => {
    if (theme === 'green') return;
    const root = document.documentElement.style, { main, accent } = PALETTES[theme];
    const vars = [...EMERALD.map((s, i) => [`--site-main-${s}`, main[i]!] as const), ...LIME.map((s, i) => [`--site-accent-${s}`, accent[i]!] as const)];
    for (const [name, hex] of vars) root.setProperty(name, rgb(hex));
    return () => { for (const [name] of vars) root.removeProperty(name); };
  }, [theme]);
}

/** What the top bar shows while a studio's home page is open. */
export type SiteHeader = { name: string | null; logoUrl: string; links: [label: string, href: string][] };
let header: SiteHeader | null = null;
const listeners = new Set<() => void>();
export function setSiteHeader(next: SiteHeader | null) { header = next; listeners.forEach((l) => l()); }
export function useSiteHeader() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => header, () => null);
}
