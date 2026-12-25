'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/auth-context';
import type { TimelineOrientation } from '../lib/timeline-view';

type Layout = {
  libraryWidth: number;
  inspectorWidth: number;
  sideWidth: number;
  previewHeight: number;
  topHeight: number;
  libraryOpen: boolean;
  inspectorOpen: boolean;
  previewOpen: boolean;
};

const defaults: Layout = {
  libraryWidth: 270, inspectorWidth: 310, sideWidth: 380, previewHeight: 270, topHeight: 350,
  libraryOpen: true, inspectorOpen: true, previewOpen: true,
};
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
const WIDE = '(min-width: 1280px)';

/**
 * Vertical: library | timeline | preview above the edit panel.
 * Horizontal: library | preview | edit panel on top, timeline across the full width below.
 * The four panels keep their place in the page, so switching never restarts the preview.
 */
export function TimelineWorkspace({ orientation, library, preview, timeline, inspector }: {
  orientation: TimelineOrientation;
  library: React.ReactNode;
  preview: React.ReactNode;
  timeline: React.ReactNode;
  inspector: React.ReactNode;
}) {
  const { user, activeTenantId } = useAuth();
  const storageKey = `yogaos:studio-workspace:v2:${activeTenantId ?? 'none'}:${user?.id ?? 'anonymous'}`;
  const [layout, setLayout] = useState<Layout>(defaults);
  const [loadedKey, setLoadedKey] = useState('');
  const [wide, setWide] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const horizontal = orientation === 'horizontal';

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      setLayout(saved ? { ...defaults, ...JSON.parse(saved) } : defaults);
    } catch { setLayout(defaults); }
    setLoadedKey(storageKey);
  }, [storageKey]);
  useEffect(() => {
    if (loadedKey === storageKey) try { localStorage.setItem(storageKey, JSON.stringify(layout)); } catch { /* private browsing */ }
  }, [layout, loadedKey, storageKey]);

  const rightKey = horizontal ? 'inspectorWidth' : 'sideWidth';
  const rowKey = horizontal ? 'topHeight' : 'previewHeight';
  const rightOpen = horizontal ? layout.inspectorOpen : layout.inspectorOpen || layout.previewOpen;
  const topOpen = horizontal ? layout.libraryOpen || layout.previewOpen || layout.inspectorOpen : layout.previewOpen;
  const resize = (direction: 'library' | 'right' | 'row') => (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const start = layout;
    const width = container.current?.clientWidth ?? 1200;
    const height = container.current?.clientHeight ?? 700;
    const move = (e: PointerEvent) => {
      if (direction === 'library') setLayout(old => ({ ...old, libraryWidth: clamp(start.libraryWidth + e.clientX - startX, 210, width - (rightOpen ? start[rightKey] : 0) - 436) }));
      else if (direction === 'right') setLayout(old => ({ ...old, [rightKey]: clamp(start[rightKey] + startX - e.clientX, 260, width - (start.libraryOpen ? start.libraryWidth : 0) - 436) }));
      else setLayout(old => ({ ...old, [rowKey]: clamp(start[rowKey] + e.clientY - startY, 160, height - 220) }));
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const toggle = (key: 'libraryOpen' | 'inspectorOpen' | 'previewOpen') => setLayout(old => ({ ...old, [key]: !old[key] }));
  useEffect(() => {
    const api = (window as any).__yogaWorkspace = {
      getLayout: () => layout,
      toggle,
      reset: () => { setLayout(defaults); try { localStorage.removeItem(storageKey); } catch {} },
    };
    window.dispatchEvent(new Event('yoga-workspace-ready'));
    return () => { if ((window as any).__yogaWorkspace === api) delete (window as any).__yogaWorkspace; };
  }, [layout, storageKey]);

  const gap = (open: boolean) => open ? '10px' : '0px';
  const grid: React.CSSProperties | undefined = wide ? {
    display: 'grid',
    height: 'calc(100dvh - 122px)',
    minHeight: 560,
    gridTemplateColumns: `${layout.libraryOpen ? layout.libraryWidth : 0}px ${gap(layout.libraryOpen)} minmax(0, 1fr) ${gap(rightOpen)} ${rightOpen ? layout[rightKey] : 0}px`,
    gridTemplateRows: `${topOpen ? `minmax(0, min(${layout[rowKey]}px, 100% - 220px))` : '0px'} ${gap(topOpen)} minmax(0, 1fr)`,
    gridTemplateAreas: horizontal
      ? '"library left preview right inspector" "row row row row row" "timeline timeline timeline timeline timeline"'
      : '"library left timeline right preview" "library left timeline right row" "library left timeline right inspector"',
  } : undefined;
  const bar = 'group relative hidden touch-none items-center justify-center xl:flex';
  const grip = 'rounded-full bg-stone-300 transition-colors group-hover:bg-emerald-600 dark:bg-stone-700';
  const area = (name: string) => wide ? { gridArea: name } : undefined;

  return <div ref={container} className="flex min-w-0 flex-col gap-3 xl:gap-0" style={grid}>
    <div className="order-4 min-h-0 min-w-0 overflow-auto" style={area('library')} hidden={!layout.libraryOpen}>{library}</div>
    <div className="order-1 h-60 min-h-0 min-w-0 overflow-hidden xl:h-auto" style={area('preview')} hidden={!layout.previewOpen}>{preview}</div>
    <div className="order-2 h-[68dvh] min-h-[420px] min-w-0 xl:h-auto xl:min-h-0" style={area('timeline')}>{timeline}</div>
    <div id="timeline-edit-panel" className="order-3 min-h-0 min-w-0 scroll-mt-32 overflow-auto" style={area('inspector')} hidden={!layout.inspectorOpen}>{inspector}</div>
    {wide && layout.libraryOpen && (!horizontal || topOpen) && <div role="separator" aria-label="Resize library" aria-orientation="vertical" onPointerDown={resize('library')} className={`${bar} cursor-col-resize`} style={{ gridArea: 'left' }}><span className={`${grip} h-10 w-1`} /></div>}
    {wide && rightOpen && <div role="separator" aria-label="Resize edit panel" aria-orientation="vertical" onPointerDown={resize('right')} className={`${bar} cursor-col-resize`} style={{ gridArea: 'right' }}><span className={`${grip} h-10 w-1`} /></div>}
    {wide && topOpen && <div role="separator" aria-label="Resize preview" aria-orientation="horizontal" onPointerDown={resize('row')} className={`${bar} cursor-row-resize`} style={{ gridArea: 'row' }}><span className={`${grip} h-1 w-10`} /></div>}
  </div>;
}
