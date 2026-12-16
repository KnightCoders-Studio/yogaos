'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/auth-context';

type Layout = {
  libraryWidth: number;
  inspectorWidth: number;
  previewHeight: number;
  libraryOpen: boolean;
  inspectorOpen: boolean;
  previewOpen: boolean;
};

const defaults: Layout = {
  libraryWidth: 250, inspectorWidth: 280, previewHeight: 280,
  libraryOpen: true, inspectorOpen: true, previewOpen: true,
};
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function TimelineWorkspace({ library, preview, timeline, inspector }: {
  library: React.ReactNode;
  preview: React.ReactNode;
  timeline: React.ReactNode;
  inspector: React.ReactNode;
}) {
  const { user, activeTenantId } = useAuth();
  const storageKey = `yogaos:studio-workspace:v1:${activeTenantId ?? 'none'}:${user?.id ?? 'anonymous'}`;
  const [layout, setLayout] = useState<Layout>(defaults);
  const [loadedKey, setLoadedKey] = useState('');
  const container = useRef<HTMLDivElement>(null);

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

  const resize = (direction: 'library' | 'inspector' | 'preview') => (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const start = layout;
    const width = Math.max(980, container.current?.clientWidth ?? 980);
    const height = Math.max(500, window.innerHeight - 170);
    const move = (e: PointerEvent) => {
      if (direction === 'library') {
        setLayout(old => ({ ...old, libraryWidth: clamp(start.libraryWidth + e.clientX - startX, 210, Math.max(210, width - (start.inspectorOpen ? start.inspectorWidth : 0) - 436)) }));
      } else if (direction === 'inspector') {
        setLayout(old => ({ ...old, inspectorWidth: clamp(start.inspectorWidth + startX - e.clientX, 240, Math.max(240, width - (start.libraryOpen ? start.libraryWidth : 0) - 436)) }));
      } else {
        setLayout(old => ({ ...old, previewHeight: clamp(start.previewHeight + e.clientY - startY, 160, Math.max(160, height - 270)) }));
      }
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

  return <div className="min-w-0">
    <div className="mb-2 flex flex-wrap gap-2 text-xs">
      <button type="button" aria-pressed={layout.libraryOpen} onClick={() => toggle('libraryOpen')} className="rounded border bg-white px-3 py-1.5">Library {layout.libraryOpen ? '−' : '+'}</button>
      <button type="button" aria-pressed={layout.previewOpen} onClick={() => toggle('previewOpen')} className="rounded border bg-white px-3 py-1.5">Preview {layout.previewOpen ? '−' : '+'}</button>
      <button type="button" aria-pressed={layout.inspectorOpen} onClick={() => toggle('inspectorOpen')} className="rounded border bg-white px-3 py-1.5">Tools {layout.inspectorOpen ? '−' : '+'}</button>
      <button type="button" onClick={() => { setLayout(defaults); try { localStorage.removeItem(storageKey); } catch {} }} className="ml-auto rounded border bg-white px-3 py-1.5">Reset Workspace</button>
    </div>
    <div className="overflow-x-auto">
      <div ref={container} className="grid min-w-[980px] items-start" style={{ gridTemplateColumns: `${layout.libraryOpen ? layout.libraryWidth : 0}px ${layout.libraryOpen ? 8 : 0}px minmax(420px, 1fr) ${layout.inspectorOpen ? 8 : 0}px ${layout.inspectorOpen ? layout.inspectorWidth : 0}px` }}>
        <div className="min-w-0 overflow-auto" hidden={!layout.libraryOpen}>{library}</div>
        {layout.libraryOpen && <div role="separator" aria-label="Resize library" aria-orientation="vertical" onPointerDown={resize('library')} className="h-full min-h-[500px] cursor-col-resize touch-none bg-stone-200 hover:bg-emerald-500" />}
        <div className="min-w-0" style={{ display: 'grid', gridTemplateRows: `${layout.previewOpen ? layout.previewHeight : 0}px ${layout.previewOpen ? 8 : 0}px auto` }}>
          <div className="min-h-0 overflow-auto" hidden={!layout.previewOpen}>{preview}</div>
          {layout.previewOpen && <div role="separator" aria-label="Resize preview" aria-orientation="horizontal" onPointerDown={resize('preview')} className="cursor-row-resize touch-none bg-stone-200 hover:bg-emerald-500" />}
          <div className="min-w-0">{timeline}</div>
        </div>
        {layout.inspectorOpen && <div role="separator" aria-label="Resize tools" aria-orientation="vertical" onPointerDown={resize('inspector')} className="h-full min-h-[500px] cursor-col-resize touch-none bg-stone-200 hover:bg-emerald-500" />}
        <div className="min-w-0 overflow-auto" hidden={!layout.inspectorOpen}>{inspector}</div>
      </div>
    </div>
  </div>;
}
