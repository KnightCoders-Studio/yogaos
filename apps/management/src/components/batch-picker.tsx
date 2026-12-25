'use client';

export type PickableBatch = { id: string; name: string; branch?: { name: string } | null; assignedTo?: string | null };

/** Tick any number of batches for one course. A batch that already runs a course stays visible, with that course's name, but cannot be ticked. */
export function BatchPicker({ label, batches, value, onChange, empty }: {
  label: string; batches: PickableBatch[]; value: string[]; onChange: (ids: string[]) => void; empty: string;
}) {
  const sorted = [...batches].sort((a, b) => Number(!!a.assignedTo) - Number(!!b.assignedTo) || a.name.localeCompare(b.name));
  return <fieldset className="min-w-0">
    <legend className="text-sm font-medium">{label}{value.length > 0 && <span className="ml-1 font-normal text-emerald-700 dark:text-emerald-300">· {value.length} selected</span>}</legend>
    {sorted.length ? <div className="mt-1 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">{sorted.map(batch => {
      const taken = !!batch.assignedTo, picked = value.includes(batch.id);
      return <label key={batch.id} className={`flex min-w-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm ${taken ? 'cursor-not-allowed border-stone-200 bg-stone-50 text-stone-500 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-400' : picked ? 'cursor-pointer border-emerald-600 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/50' : 'cursor-pointer border-stone-300 bg-white hover:border-emerald-400 dark:border-stone-700 dark:bg-stone-900'}`}>
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700" checked={picked} disabled={taken} onChange={() => onChange(picked ? value.filter(id => id !== batch.id) : [...value, batch.id])} />
        <span className="min-w-0"><span className="block break-words font-medium">{batch.name}</span><span className="block break-words text-xs text-stone-500 dark:text-stone-400">{taken ? `Already in ${batch.assignedTo}` : batch.branch?.name}</span></span>
      </label>;
    })}</div> : <p className="mt-1 text-sm text-stone-500">{empty}</p>}
    <p className="mt-1.5 text-xs text-stone-500">A course can have many batches. A batch can be in only one course.</p>
  </fieldset>;
}
