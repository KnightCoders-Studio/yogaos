'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../context/auth-context';

export default function SequenceV2List() {
  const { token, activeTenantId } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [legacy, setLegacy] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const client = useCallback(() => {
    const c = getApiClient();
    c.setAuthToken(token!);
    if (activeTenantId) c.setTenantId(activeTenantId);
    return c;
  }, [token, activeTenantId]);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      const c = client();
      const [v2, old] = await Promise.allSettled([
        c.getSequencesV2(search),
        c.getSequences({ search, limit: 100 }),
      ]);
      if (v2.status === 'rejected') throw v2.reason;
      setItems(v2.value.data ?? []);
      if (old.status === 'fulfilled') {
        const rows = old.value?.data?.items ?? old.value?.items ?? [];
        setLegacy(rows.filter((row: any) => row.builderVersion !== 2));
      }
      setError('');
    } catch (e: any) { setError(e.message ?? 'Could not load sequences'); }
  }, [token, client, search]);
  useEffect(() => { void load(); }, [load]);
  const duplicate = async (id: string) => {
    try { await client().duplicateSequenceV2(id); await load(); }
    catch (e: any) { setError(e.message); }
  };
  const run = async (id: string) => {
    try {
      const r: any = await client().getSequenceV2(id);
      const version = r.data.versions?.find((v: any) => v.status === 'PUBLISHED' && v.builderVersion === 2);
      if (!version) { setError('Publish a V2 snapshot before class playback.'); return; }
      const session = await client().createConductorV2Session(version.id);
      window.location.href = `/conductor-v2/${session.session.id}`;
    } catch (e: any) { setError(e.message); }
  };
  return <main className="mx-auto max-w-6xl p-8">
    <header className="mb-6 flex flex-wrap justify-between gap-4"><div><h1 className="text-3xl font-bold">Sequences</h1><p className="text-stone-600">Compose classes from Asana timelines and standalone elements.</p></div><Link className="rounded bg-emerald-700 px-4 py-2 text-white" href="/sequences-v2/new">Create Sequence</Link></header>
    {error && <p role="alert" className="mb-3 text-rose-700">{error}</p>}
    <input className="mb-4 rounded border p-2" placeholder="Search sequences" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="space-y-2">
      {items.map(s => <article key={s.id} className="flex flex-wrap justify-between gap-3 rounded-xl border bg-white p-4"><div><Link href={`/sequences-v2/${s.id}`} className="font-semibold text-emerald-800">{s.title}</Link><p className="text-xs text-stone-500">{Math.ceil((s.estimatedTotalDurationSecs ?? 0) / 60)} min · V{s.activeVersion} · {s.status}</p></div><div className="flex gap-3 text-sm"><button onClick={() => void duplicate(s.id)}>Duplicate</button>{s.status === 'PUBLISHED' && <button onClick={() => void run(s.id)}>Conduct Class</button>}{s.status !== 'PUBLISHED' && <Link href={`/sequences-v2/${s.id}?publish=1`}>Publish</Link>}</div></article>)}
      {legacy.map(s => <article key={s.id} className="flex flex-wrap justify-between gap-3 rounded-xl border bg-white p-4"><div><Link href={`/sequences/${s.id}`} className="font-semibold text-emerald-800">{s.title}</Link><p className="text-xs text-stone-500">Legacy sequence · {s.status}</p></div><Link href={`/sequences/${s.id}`} className="text-sm text-emerald-700">View legacy</Link></article>)}
    </div>
  </main>;
}
