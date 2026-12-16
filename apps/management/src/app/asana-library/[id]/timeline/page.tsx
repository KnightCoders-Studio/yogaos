'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../../../context/auth-context';

export default function AsanaTimelinesPage() {
  const { id } = useParams<{ id: string }>();
  const { token, activeTenantId } = useAuth();
  const [asana, setAsana] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  const client = () => { const c = getApiClient(); c.setAuthToken(token!); if (activeTenantId) c.setTenantId(activeTenantId); return c; };
  const load = async () => {
    if (!token || !id) return;
    try {
      const c = client();
      const [a, list] = await Promise.all([c.getAsana(id), c.getPracticeActivities({ asanaId: id, limit: 100 })]);
      setAsana((a as any).data ?? a);
      setItems(((list as any).data ?? list).items ?? []);
    } catch (e: any) { setError(e.message ?? 'Could not load Asana timelines'); }
  };
  useEffect(() => { void load(); }, [token, activeTenantId, id]);
  const duplicate = async (itemId: string) => { try { await client().duplicatePracticeActivity(itemId); await load(); } catch (e: any) { setError(e.message); } };
  const archive = async (itemId: string) => { try { await client().archivePracticeActivity(itemId); await load(); } catch (e: any) { setError(e.message); } };
  return <main className="mx-auto max-w-5xl p-6">
    <Link className="text-sm text-emerald-700" href={`/asana-library/${id}`}>Back to Asana</Link>
    <div className="my-5 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">{asana?.englishName ?? 'Asana'} timelines</h1><p className="text-sm text-stone-600">Reusable compositions for full class sequences.</p></div><Link className="rounded bg-emerald-700 px-4 py-2 text-white" href={`/asana-library/${id}/timeline/new`}>Create timeline</Link></div>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    <div className="space-y-2">{items.map(item => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded border bg-white p-4"><div><Link className="font-semibold text-emerald-700" href={`/asana-library/${id}/timeline/${item.id}`}>{item.title}</Link><p className="text-xs text-stone-500">{Math.ceil(item.durationMs / 1000)} sec · version {item.version}</p></div><div className="flex gap-3 text-sm"><button onClick={() => void duplicate(item.id)}>Duplicate</button><button onClick={() => void archive(item.id)} className="text-rose-700">Archive</button></div></article>)}{!items.length && <p className="rounded border border-dashed p-6 text-stone-500">No timeline composition yet.</p>}</div>
  </main>;
}
