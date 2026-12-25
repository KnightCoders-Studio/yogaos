/** Icon shapes from Lucide (ISC licence), drawn here so this package needs no icon library. */
const ICONS = {
  phone: ['M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'],
  mail: ['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'],
  date: ['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18'],
  person: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  place: ['M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z', 'M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  heart: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z'],
} as const;
export type DetailItem = { icon: keyof typeof ICONS; label: string; value: string | null | undefined; note?: string | null };

/** Personal details as rows with an icon: one under the other on phones, two columns on wider screens. */
export function DetailList({ items }: { items: DetailItem[] }) {
  return <dl className="grid gap-2.5 sm:grid-cols-2">{items.map(({ icon, label, value, note }) => <div key={label} className="flex min-w-0 items-center gap-3 rounded-xl bg-stone-50 p-3 dark:bg-stone-800/60">
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"><svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{ICONS[icon].map((d) => <path key={d} d={d} />)}</svg></span>
    <div className="min-w-0 flex-1"><dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt><dd className={`text-sm [overflow-wrap:anywhere] ${value ? 'font-semibold text-stone-900 dark:text-stone-100' : 'text-stone-500 dark:text-stone-400'}`}>{value || 'Not added yet'}{note && <span className="block text-xs font-normal text-stone-500 dark:text-stone-400">{note}</span>}</dd></div>
  </div>)}</dl>;
}
