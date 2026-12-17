'use client';

import { useEffect, useRef, useState } from 'react';
import { evaluateVisualState, type CanvasSettings, type TimelineSnapshot } from '@yogaos/timeline-engine';
import { calculatePreviewScale } from '../lib/preview-scale';

const presets = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  classic: { width: 1440, height: 1080 },
};

export function CanvasFormatControls({ canvas, onChange }: { canvas: CanvasSettings; onChange: (canvas: CanvasSettings) => void }) {
  const [customSelected, setCustomSelected] = useState(false);
  const [widthText, setWidthText] = useState(String(canvas.width));
  const [heightText, setHeightText] = useState(String(canvas.height));
  const [widthDirty, setWidthDirty] = useState(false);
  const [heightDirty, setHeightDirty] = useState(false);
  const [dimensionError, setDimensionError] = useState('');
  const widthInput = useRef<HTMLInputElement>(null);
  const heightInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!widthDirty && document.activeElement !== widthInput.current) setWidthText(String(canvas.width));
    if (!heightDirty && document.activeElement !== heightInput.current) setHeightText(String(canvas.height));
  }, [canvas.width, canvas.height, widthDirty, heightDirty]);
  const matching = Object.entries(presets).find(([, size]) => size.width === canvas.width && size.height === canvas.height)?.[0];
  const selected = customSelected ? 'custom' : matching ?? 'custom';
  const commitDimension = (key: 'width' | 'height', text: string) => {
    const value = Number(text);
    if (!/^\d+$/.test(text.trim()) || !Number.isInteger(value) || value < 64 || value > 8192) {
      setDimensionError('Canvas dimensions must be whole numbers from 64 to 8192.');
      return;
    }
    setDimensionError('');
    if (key === 'width') { setWidthDirty(false); setWidthText(String(value)); }
    else { setHeightDirty(false); setHeightText(String(value)); }
    onChange({ ...canvas, [key]: value });
  };
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    <label className="font-medium" htmlFor="canvas-format">Canvas</label>
    <select id="canvas-format" aria-label="Canvas format" value={selected} onChange={e => {
      if (e.target.value === 'custom') setCustomSelected(true);
      else { setCustomSelected(false); setWidthDirty(false); setHeightDirty(false); setDimensionError(''); onChange(presets[e.target.value as keyof typeof presets]); }
    }} className="rounded border bg-white px-2 py-1 text-stone-900">
      <option value="landscape">Landscape 16:9</option><option value="portrait">Portrait 9:16</option>
      <option value="square">Square 1:1</option><option value="classic">Classic 4:3</option>
      <option value="custom">Custom</option>
    </select>
    {selected === 'custom' && <>
      <input ref={widthInput} aria-label="Canvas width" aria-invalid={Boolean(dimensionError)} type="text" inputMode="numeric" value={widthText} onChange={e => { setWidthText(e.target.value); setWidthDirty(true); setDimensionError(''); }} onBlur={() => commitDimension('width', widthText)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="w-20 rounded border px-1 py-1 text-stone-900" />
      <span>x</span>
      <input ref={heightInput} aria-label="Canvas height" aria-invalid={Boolean(dimensionError)} type="text" inputMode="numeric" value={heightText} onChange={e => { setHeightText(e.target.value); setHeightDirty(true); setDimensionError(''); }} onBlur={() => commitDimension('height', heightText)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="w-20 rounded border px-1 py-1 text-stone-900" />
    </>}
    <span aria-live="polite" className="text-stone-500">{canvas.width} x {canvas.height}</span>
    {dimensionError && <span role="alert" className="text-rose-700">{dimensionError}</span>}
  </div>;
}

const positions: Record<string, string> = {
  CENTER: 'center', TOP: 'top', BOTTOM: 'bottom', LEFT: 'left', RIGHT: 'right',
  TOP_LEFT: 'left top', TOP_RIGHT: 'right top', BOTTOM_LEFT: 'left bottom', BOTTOM_RIGHT: 'right bottom',
};
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export function TimelineCompositionPreview({ width, height, snapshot, assetUrl, mediaRef, showEmptyBranding=true, backgroundColor='#292524', onAssetError }: {
  width: number;
  height: number;
  snapshot: TimelineSnapshot;
  assetUrl: (id: string | undefined | null) => string | undefined;
  mediaRef: (id: string, element: HTMLVideoElement | null) => void;
  showEmptyBranding?: boolean;
  backgroundColor?: string;
  onAssetError?: (assetTitle: string) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // The actual composition and all overlays share one coordinate system.
  const scale = calculatePreviewScale(size.width, size.height, width, height);
  const voiceover = snapshot.activeVoiceovers[0];
  const instruction = snapshot.activeRepetitionLoops[0]?.state.activePhaseText || (voiceover?.type === 'VOICEOVER' ? voiceover.config.visualInstructionText : undefined);
  return <div ref={viewport} data-testid="preview-viewport" className="flex h-full w-full min-h-0 items-center justify-center overflow-hidden" style={{backgroundColor}}>
    <div data-testid="preview-frame" data-scale={scale} style={{ width: width * scale, height: height * scale, position: 'relative', flexShrink: 0 }}>
      <div data-testid="composition" style={{ width, height, position: 'absolute', inset: 0, transform: `scale(${scale})`, transformOrigin: 'top left', overflow: 'hidden', isolation: 'isolate', background: '#0c0a09', color: 'white' }}>
        {snapshot.activeVisuals.map(item => {
          if (item.type !== 'VISUAL' && item.type !== 'TEXT') return null;
          const state = evaluateVisualState(item, snapshot.positionMs - item.startMs);
          if (state.hidden) return null;
          const layer: React.CSSProperties = {
            position: 'absolute', left: state.x+'%', top: state.y+'%',
            width: state.width+'%', height: state.height+'%',
            zIndex: state.zIndex, opacity: state.opacity,
            transform: 'translateX('+state.translateX+'%) rotate('+state.rotation+'deg) scale('+state.scaleX+','+state.scaleY+')',
            transformOrigin: 'center center',
          };
          if(item.type==='TEXT'){
            const config=item.config;
            return <div key={item.id} style={{...layer,display:'flex',alignItems:'center',justifyContent:config.textAlign==='left'?'flex-start':config.textAlign==='right'?'flex-end':'center',textAlign:config.textAlign,fontFamily:config.fontFamily,fontSize:config.fontSize,fontWeight:config.fontWeight,color:config.color,background:config.background??'transparent',WebkitTextStroke:config.outlineColor?config.outlineWidth+'px '+config.outlineColor:undefined,textShadow:config.shadow?'2px 3px 8px black':undefined,whiteSpace:'pre-wrap',overflow:'hidden'}}>{config.text}</div>;
          }
          const config=item.config;
          const mediaStyle: React.CSSProperties = {
            width:'100%',height:'100%',objectFit:config.fit.toLowerCase() as React.CSSProperties['objectFit'],
            objectPosition:positions[config.position],
            clipPath:config.crop?'inset('+config.crop.top+'% '+config.crop.right+'% '+config.crop.bottom+'% '+config.crop.left+'%)':undefined,
          };
          const url=assetUrl(config.mediaAssetId);
          return <div key={item.id} style={layer}>
            {config.mediaType === 'VIDEO'
              ? <video ref={el => mediaRef(item.id, el)} src={url} style={mediaStyle} playsInline onError={()=>onAssetError?.(config.title)} />
              : <img src={url} alt={config.title} style={mediaStyle} onError={()=>onAssetError?.(config.title)} />}
            {config.caption && <div style={{position:'absolute',bottom:30,left:30,right:30,textAlign:'center',fontSize:46,textShadow:'0 2px 8px black'}}>{config.caption}</div>}
          </div>;
        })}
        {showEmptyBranding&&!snapshot.activeVisuals.length && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 72, opacity: .6 }}>YogaOS</div>}
        {instruction && <div style={{ position: 'absolute', top: 45, left: 60, right: 60, textAlign: 'center', fontSize: 48, textShadow: '0 2px 8px black' }}>{instruction}</div>}
        {!!snapshot.activeTimers.length && <div style={{ position: 'absolute', bottom: 65, left: 60, padding: '12px 24px', background: '#000a', borderRadius: 18, fontSize: 64 }}>{snapshot.activeTimers.map(timer => <div key={timer.item.id}>{timer.item.config.title}: {clock(timer.displayMs)}</div>)}</div>}
        {!!snapshot.activeRepetitionLoops.length && <div style={{ position: 'absolute', bottom: 65, right: 60, padding: '12px 24px', background: '#000a', borderRadius: 18, textAlign: 'right', fontSize: 48 }}>{snapshot.activeRepetitionLoops.map(loop => <div key={loop.item.id}>{loop.state.activePhaseText} · {loop.state.currentRepetition}/{loop.state.totalRepetitions}</div>)}</div>}
      </div>
    </div>
  </div>;
}
