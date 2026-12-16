'use client';

import type { VisualElementConfig } from '@yogaos/timeline-engine';

const positions = ['CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_LEFT', 'BOTTOM_RIGHT'] as const;

export function VisualProperties({ config, onChange }: { config: VisualElementConfig; onChange: (config: VisualElementConfig) => void }) {
  const frame = config.frame ?? { x: 0, y: 0, width: 100, height: 100 };
  const updateFrame = (key: keyof typeof frame, input: number) => {
    if (!Number.isFinite(input)) return;
    const max = key === 'x' ? 100 - frame.width : key === 'y' ? 100 - frame.height : key === 'width' ? 100 - frame.x : 100 - frame.y;
    onChange({ ...config, frame: { ...frame, [key]: Math.min(Math.max(input, key === 'width' || key === 'height' ? 1 : 0), max) } });
  };
  return <div className="mt-3 space-y-2 border-t pt-3 text-xs">
    <label className="block">Visual fit<select aria-label="Visual fit" className="mt-1 w-full rounded border p-1" value={config.fit ?? 'CONTAIN'} onChange={e => onChange({ ...config, fit: e.target.value as VisualElementConfig['fit'] })}><option value="CONTAIN">Contain — full image</option><option value="COVER">Cover — crop to fill</option><option value="STRETCH">Stretch — may distort</option></select></label>
    <label className="block">Alignment<select aria-label="Visual alignment" className="mt-1 w-full rounded border p-1" value={config.position ?? 'CENTER'} onChange={e => onChange({ ...config, position: e.target.value as VisualElementConfig['position'] })}>{positions.map(p => <option key={p} value={p}>{p.replaceAll('_', ' ')}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-2">{(['x', 'y', 'width', 'height'] as const).map(key => <label key={key}>{key.toUpperCase()} (%)<input aria-label={`Visual frame ${key}`} type="number" min={key === 'width' || key === 'height' ? 1 : 0} max="100" value={frame[key]} onChange={e => updateFrame(key, Number(e.target.value))} className="mt-1 w-full rounded border p-1" /></label>)}</div>
    <label className="block">Caption overlay<input aria-label="Visual caption" className="mt-1 w-full rounded border p-1" maxLength={500} value={config.caption ?? ''} onChange={e => onChange({ ...config, caption: e.target.value })} /></label>
  </div>;
}
