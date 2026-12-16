'use client';

import { useEffect, useRef, useState } from 'react';

export function AudioWaveform({ url }: { url?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setUnavailable(false);
    const draw = async () => {
      let context: AudioContext | null = null;
      try {
        context = new AudioContext();
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error('Audio unavailable');
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (controller.signal.aborted || !canvas.current) return;
        const surface = canvas.current;
        const ctx = surface.getContext('2d');
        if (!ctx) return;
        const samples = buffer.getChannelData(0);
        const columns = surface.width;
        ctx.clearRect(0, 0, columns, surface.height);
        ctx.fillStyle = '#059669';
        for (let x = 0; x < columns; x++) {
          const from = Math.floor(x * samples.length / columns);
          const to = Math.max(from + 1, Math.floor((x + 1) * samples.length / columns));
          let peak = 0;
          const stride = Math.max(1, Math.floor((to - from) / 64));
          for (let i = from; i < to; i += stride) peak = Math.max(peak, Math.abs(samples[i]));
          const h = Math.max(1, peak * surface.height);
          ctx.fillRect(x, (surface.height - h) / 2, 1, h);
        }
      } catch { if (!controller.signal.aborted) setUnavailable(true); }
      finally { if (context) void context.close(); }
    };
    void draw();
    return () => controller.abort();
  }, [url]);
  if (!url) return null;
  return <div>{unavailable ? <p className="text-xs text-stone-500">Waveform unavailable for this source.</p> : <canvas ref={canvas} width={240} height={48} aria-label="Audio waveform" className="w-full rounded bg-stone-100" />}</div>;
}
