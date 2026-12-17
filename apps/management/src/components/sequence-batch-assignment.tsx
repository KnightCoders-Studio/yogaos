'use client';

import { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../context/auth-context';

type Props = { sequenceId?: string; batchId?: string; onClose: () => void; onAssigned?: () => void };

export function SequenceBatchAssignment({ sequenceId, batchId, onClose, onAssigned }: Props) {
  const { token, activeTenantId } = useAuth();
  const [sequence, setSequence] = useState<any>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [sequences, setSequences] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [batchAssignment, setBatchAssignment] = useState<any>(null);
  const [selectedVersion, setSelectedVersion] = useState('');
  const [current, setCurrent] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (sequenceId) {
          const result = await client.getSequenceV2(sequenceId);
          const value = result.data;
          if (cancelled) return;
          setSequence(value);
          const latest = value.versions?.filter((v: any) => v.status === 'PUBLISHED' && v.publishedAt).sort((a: any, b: any) => b.versionNumber - a.versionNumber)[0];
          setSelectedVersion(latest?.id ?? '');
          const resultBatches = await client.getBatches({ limit: 100 });
          if (!cancelled) setBatches(resultBatches.batches ?? []);
        } else if (batchId) {
          const [batch, resultSequences] = await Promise.all([client.getBatch(batchId), client.getSequencesV2('')]);
          if (cancelled) return;
          setCurrent(batch.defaultSequenceVersion ?? null);
          const items = resultSequences.data ?? [];
          setSequences(items);
          const results = await Promise.all(items.map((item: any) => client.getSequenceV2(item.id)));
          if (!cancelled) setSequences(results.map((r: any) => r.data));
        }
      } catch (e: any) { if (!cancelled) setError(e.message ?? 'Could not load assignment details'); }
    })();
    return () => { cancelled = true; };
  }, [sequenceId, batchId, token, activeTenantId]);

  const versions = useMemo(() => (sequence?.versions ?? []).filter((v: any) => v.status === 'PUBLISHED' && v.publishedAt).sort((a: any, b: any) => b.versionNumber - a.versionNumber), [sequence]);
  const filteredBatches = batches.filter(b => b.name.toLowerCase().includes(search.toLowerCase()));
  const chosenSequence = sequences.find(s => s.versions?.some((v: any) => v.id === selectedVersion));
  const chosenVersion = chosenSequence?.versions?.find((v: any) => v.id === selectedVersion);

  useEffect(() => {
    if (!selectedBatch) { setBatchAssignment(null); return; }
    let cancelled = false;
    client.getBatch(selectedBatch).then(batch => { if (!cancelled) setBatchAssignment(batch.defaultSequenceVersion ?? null); }).catch(() => { if (!cancelled) setBatchAssignment(null); });
    return () => { cancelled = true; };
  }, [selectedBatch, token, activeTenantId]);

  async function assign() {
    setBusy(true); setError(''); setSuccess('');
    try {
      if (sequenceId) {
        if (!selectedBatch || !selectedVersion) throw new Error('Select a batch and a published version.');
        await client.assignBatchDefaultSequence(selectedBatch, selectedVersion);
        setSuccess('Default Sequence assigned to batch.');
      } else if (batchId) {
        if (!selectedVersion) throw new Error('Select a published version.');
        await client.assignBatchDefaultSequence(batchId, selectedVersion);
        setSuccess('Default Sequence updated.');
        onAssigned?.();
      }
    } catch (e: any) { setError(e.message ?? 'Assignment failed'); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!batchId) return;
    setBusy(true); setError(''); setSuccess('');
    try { await client.removeBatchDefaultSequence(batchId); setCurrent(null); setSelectedVersion(''); setSuccess('Default Sequence removed.'); onAssigned?.(); }
    catch (e: any) { setError(e.message ?? 'Could not remove assignment'); }
    finally { setBusy(false); }
  }

  return <div role="dialog" aria-modal="true" aria-label="Assign Sequence to Batch" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
    <section className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
      <h2 className="text-lg font-semibold">Default Sequence</h2>
      {sequenceId ? <><p className="mt-1 text-sm text-stone-600">{sequence?.title ?? 'Loading sequence…'}</p><label className="mt-3 block text-sm">Published version<select aria-label="Published version" value={selectedVersion} onChange={e => setSelectedVersion(e.target.value)} className="mt-1 w-full rounded border p-2" disabled={!versions.length}><option value="">{versions.length ? 'Choose version' : 'No published versions'}</option>{versions.map((v: any) => <option key={v.id} value={v.id}>Version {v.versionNumber}</option>)}</select></label><label className="mt-3 block text-sm">Search batches<input value={search} onChange={e => setSearch(e.target.value)} className="mt-1 w-full rounded border p-2" placeholder="Search by batch name" /></label><label className="mt-3 block text-sm">Batch<select aria-label="Batch" value={selectedBatch} onChange={e => setSelectedBatch(e.target.value)} className="mt-1 w-full rounded border p-2"><option value="">Select a batch</option>{filteredBatches.map(b => <option key={b.id} value={b.id}>{b.name} · {b.branchName}</option>)}</select></label>{batchAssignment && <p className="mt-2 text-xs text-stone-600">Current assignment: {batchAssignment.sequence.title} · Version {batchAssignment.versionNumber}</p>}</> : <><p className="mt-1 text-sm text-stone-600">{current ? `${current.sequence.title} · Version ${current.versionNumber} · ${Math.round(current.totalEstimatedDurationSecs / 60)} min` : 'No Sequence assigned'}</p><label className="mt-3 block text-sm">Sequence and published version<select aria-label="Published Sequence version" value={selectedVersion} onChange={e => setSelectedVersion(e.target.value)} className="mt-1 w-full rounded border p-2"><option value="">Choose published version</option>{sequences.flatMap(s => (s.versions ?? []).filter((v: any) => v.status === 'PUBLISHED' && v.publishedAt).sort((a: any, b: any) => b.versionNumber - a.versionNumber).map((v: any) => <option key={v.id} value={v.id}>{s.title} · Version {v.versionNumber}</option>))}</select></label></>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}{success && <p role="status" className="mt-3 text-sm text-emerald-700">{success}</p>}
      <div className="mt-5 flex justify-end gap-2">{batchId && current && <button disabled={busy} onClick={() => void remove()} className="mr-auto rounded border border-rose-200 px-3 py-2 text-sm text-rose-700">Remove</button>}<button onClick={onClose} className="rounded border px-3 py-2 text-sm">Close</button><button disabled={busy || (sequenceId ? !selectedBatch || !selectedVersion : !selectedVersion)} onClick={() => void assign()} className="rounded bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">{busy ? 'Saving…' : current ? 'Replace' : 'Assign'}</button></div>
    </section>
  </div>;
}
