'use client';

import { useState, type ReactNode } from 'react';
import { Card, CardContent } from '@yogaos/ui';

/** Chart colours are checked for colour blindness and contrast on the card in both themes; see globals.css. */
export const CHART = { green: 'var(--chart-1)', orange: 'var(--chart-2)', blue: 'var(--chart-3)', pink: 'var(--chart-4)', violet: 'var(--chart-5)' };
export type ChartColor = keyof typeof CHART;
export type Series = { name: string; color: ChartColor; values: number[] };
const colorOf = (s: { color: ChartColor }) => CHART[s.color];

/** 0, 500, 1000 … : at most five clean steps that cover the values. */
export function axisTicks(min: number, max: number): number[] {
  const span = Math.max(max, 0) - Math.min(min, 0) || 4, raw = span / 4, power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw && Number.isInteger(n)) ?? Math.ceil(raw));
  const ticks: number[] = [];
  for (let t = Math.floor(Math.min(min, 0) / step) * step; t <= Math.ceil(Math.max(max, 0) / step) * step; t += step) ticks.push(t);
  return ticks.length > 1 ? ticks : [0, 1];
}
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export function ChartCard({ title, note, children, table, legend }: { title: string; note: string; children: ReactNode; legend?: Series[]; table?: { head: string[]; rows: Array<Array<string | number>> } }) {
  return <Card className="min-w-0"><CardContent className="flex h-full flex-col p-3 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div><h2 className="text-sm font-bold text-stone-900 sm:text-base dark:text-stone-100">{title}</h2><p className="text-xs text-stone-500 dark:text-stone-400">{note}</p></div>
      {legend && <ul className="flex flex-wrap gap-3 text-xs text-stone-600 dark:text-stone-300">{legend.map((s) => <li key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(s) }} />{s.name}</li>)}</ul>}
    </div>
    <div className="mt-4 flex-1">{children}</div>
    {table && table.rows.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer text-stone-500 dark:text-stone-400">Show as table</summary>
      <div className="mt-2 max-h-56 overflow-auto"><table className="w-full text-left tabular-nums"><thead><tr>{table.head.map((h) => <th key={h} className="py-1 pr-3 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="py-1 pr-3">{c}</td>)}</tr>)}</tbody></table></div>
    </details>}
  </CardContent></Card>;
}

export function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="grid h-full min-h-40 place-items-center rounded-xl bg-stone-50 p-3 text-center text-xs sm:p-6 sm:text-sm text-stone-500 dark:bg-stone-800/40 dark:text-stone-400">{children}</p>;
}

/** Columns over time; two series stand side by side, or on top of each other when `stacked`. */
export function Columns({ labels, names, series, format, stacked = false }: { labels: string[]; names: string[]; series: Series[]; format: (n: number) => string; stacked?: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = labels.map((_, i) => series.reduce((n, s) => n + s.values[i]!, 0));
  const all = stacked ? totals : series.flatMap((s) => s.values), ticks = axisTicks(Math.min(0, ...all), Math.max(0, ...all));
  const low = ticks[0]!, high = ticks.at(-1)!, pct = (n: number) => (n / (high - low)) * 100, zero = pct(-low);
  const every = Math.ceil(labels.length / 8);
  return <div className="flex gap-2">
    <div aria-hidden className="relative h-52 w-9 shrink-0 text-right text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
      {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${pct(t - low)}%` }}>{compact.format(t)}</span>)}
    </div>
    <div className="min-w-0 flex-1">
      <div className="relative h-52" onPointerLeave={() => setActive(null)}>
        {ticks.map((t) => <span key={t} aria-hidden className={`absolute inset-x-0 h-px ${t === 0 ? 'bg-stone-300 dark:bg-stone-600' : 'bg-stone-200/80 dark:bg-stone-800'}`} style={{ bottom: `${pct(t - low)}%` }} />)}
        <div className="absolute inset-0 flex">
          {labels.map((_, i) => <button key={i} type="button" aria-label={`${names[i]}: ${series.map((s) => `${s.name} ${format(s.values[i]!)}`).join(', ')}`}
            onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} onClick={() => setActive(i)}
            className={`relative flex h-full min-w-0 flex-1 cursor-default justify-center gap-[2px] rounded outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${active === i ? 'bg-stone-500/10' : ''}`}>
            {stacked ? <Stack zero={zero} pct={pct} parts={series.map((s) => ({ color: colorOf(s), value: s.values[i]! }))} />
              : series.map((s) => { const v = s.values[i]!; return <span key={s.name} className={`relative h-full max-w-[20px] ${series.length > 1 ? 'w-[38%]' : 'w-[72%]'}`}>
                {v !== 0 && <span className={`absolute inset-x-0 ${v > 0 ? 'rounded-t' : 'rounded-b'}`} style={{ background: colorOf(s), height: `max(2px, ${pct(Math.abs(v))}%)`, ...(v > 0 ? { bottom: `${zero}%` } : { top: `${100 - zero}%` }) }} />}
              </span>; })}
          </button>)}
        </div>
        {active !== null && <div role="status" className="min-w-32 pointer-events-none absolute top-0 z-10 rounded-lg border border-stone-200 bg-white p-2.5 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-950"
          style={active < labels.length / 2 ? { left: `calc(${((active + 1) / labels.length) * 100}% + 6px)` } : { right: `calc(${((labels.length - active) / labels.length) * 100}% + 6px)` }}>
          <p className="mb-1 text-stone-500 dark:text-stone-400">{names[active]}</p>
          {series.map((s) => <p key={s.name} className="flex items-center gap-2 whitespace-nowrap"><span aria-hidden className="h-0.5 w-3 rounded" style={{ background: colorOf(s) }} /><strong className="text-stone-900 dark:text-stone-100">{format(s.values[active]!)}</strong><span className="text-stone-500 dark:text-stone-400">{s.name}</span></p>)}
        </div>}
      </div>
      <div aria-hidden className="mt-1.5 flex text-[11px] text-stone-500 dark:text-stone-400">{labels.map((l, i) => <span key={i} className="relative h-4 min-w-0 flex-1">{i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{l}</span>}</span>)}</div>
    </div>
  </div>;
}

function Stack({ zero, pct, parts }: { zero: number; pct: (n: number) => number; parts: Array<{ color: string; value: number }> }) {
  const shown = parts.filter((p) => p.value > 0);
  return <span className="absolute w-[72%] max-w-[24px]" style={{ bottom: `${zero}%`, height: `${pct(shown.reduce((n, p) => n + p.value, 0))}%` }}>
    <span className="flex h-full flex-col-reverse gap-[2px]">{shown.map((p, i) => <span key={p.color} className={i === shown.length - 1 ? 'rounded-t' : ''} style={{ background: p.color, flex: `${p.value} 1 0` }} />)}</span>
  </span>;
}

/** Parts of a whole. The list beside the ring gives every name, value and share, so colour is never the only cue. */
export function Donut({ parts, format, center, caption }: { parts: Array<{ key: string; name: string; color: ChartColor; value: number }>; format: (n: number) => string; center: string; caption: string }) {
  const [active, setActive] = useState<string | null>(null);
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0), shown = parts.filter((p) => p.value > 0), gap = shown.length > 1 ? 1 : 0;
  const share = (n: number) => (total && n > 0 ? `${Math.round((n / total) * 100)}%` : '0%');
  const picked = parts.find((p) => p.key === active);
  let start = 0;
  return <div className="flex flex-col items-center gap-3 sm:gap-5 lg:flex-row xl:flex-col 2xl:flex-row" onPointerLeave={() => setActive(null)}>
    <div className="relative aspect-square w-full max-w-44 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.name} ${format(p.value)}, ${share(p.value)}`).join('; ')}>
        <circle cx="50" cy="50" r="41" fill="none" strokeWidth="14" className="stroke-stone-100 dark:stroke-stone-800" />
        {shown.map((p) => { const size = (p.value / total) * 100, from = start; start += size;
          return <circle key={p.key} cx="50" cy="50" r="41" fill="none" pathLength={100} strokeWidth={active === p.key ? 17 : 14} stroke={colorOf(p)} strokeDasharray={`${Math.max(0.6, size - gap)} 100`} strokeDashoffset={-from}
            opacity={active && active !== p.key ? 0.35 : 1} className="transition-opacity motion-reduce:transition-none" onPointerEnter={() => setActive(p.key)} />; })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-content-center px-[18%] text-center">
        <strong className="text-sm font-extrabold leading-tight tabular-nums sm:text-lg text-stone-900 dark:text-stone-100">{picked ? format(picked.value) : center}</strong>
        <span className="text-[10px] leading-tight text-stone-500 sm:text-[11px] dark:text-stone-400">{picked ? picked.name : caption}</span>
      </div>
    </div>
    <ul className="w-full min-w-0 flex-1 text-xs sm:space-y-1 sm:text-sm">{parts.map((p) => <li key={p.key} onPointerEnter={() => setActive(p.key)}
      className={`flex items-center gap-1.5 rounded-lg py-1 sm:gap-2 sm:px-2 sm:py-1.5 ${active === p.key ? 'bg-stone-500/10' : ''}`}>
      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm sm:h-3 sm:w-3" style={{ background: colorOf(p) }} /><span className="min-w-0 flex-1 text-stone-700 dark:text-stone-300">{p.name}</span>
      <strong className="tabular-nums text-stone-900 dark:text-stone-100">{format(p.value)}</strong><span className="hidden w-10 text-right text-xs tabular-nums text-stone-500 sm:inline dark:text-stone-400">{share(p.value)}</span>
    </li>)}</ul>
  </div>;
}

/** Amounts by name: one colour, the value at the end of each bar. */
export function Bars({ rows, format, color = 'green' }: { rows: Array<{ key: string; name: string; value: number; note?: string }>; format: (n: number) => string; color?: ChartColor }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <ul className="space-y-3.5">{rows.map((r) => <li key={r.key} className="text-sm">
    <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate text-stone-700 dark:text-stone-300" title={r.name}>{r.name}</span><strong className="shrink-0 tabular-nums text-stone-900 dark:text-stone-100">{format(r.value)}</strong></div>
    <div className="mt-1.5 h-3 rounded-r bg-stone-100 dark:bg-stone-800">{r.value > 0 && <div className="h-full min-w-[3px] rounded-r transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(r.value / max) * 100}%`, background: CHART[color] }} />}</div>
    {r.note && <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{r.note}</p>}
  </li>)}</ul>;
}
