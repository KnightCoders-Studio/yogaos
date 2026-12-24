'use client';
import { Toast } from '@yogaos/ui';

import { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../context/auth-context';
import Link from 'next/link';
import { loadPublishedSequenceVersions, type PublishedSequenceVersion } from '../lib/published-sequences';

type Props = { sequenceId?: string; batchId?: string; onClose: () => void; onAssigned?: () => void };

export function SequenceBatchAssignment({ sequenceId, batchId, onClose, onAssigned }: Props) {
  const { token, activeTenantId } = useAuth();
  const [sequence, setSequence] = useState<any>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [sequences, setSequences] = useState<PublishedSequenceVersion[]>([]);
  const [search, setSearch] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [batchAssignment, setBatchAssignment] = useState<any>(null);
  const [selectedVersion, setSelectedVersion] = useState('');
  const [current, setCurrent] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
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
          const [batch, publishedVersions] = await Promise.all([client.getBatch(batchId), loadPublishedSequenceVersions(client)]);
          if (cancelled) return;
          setCurrent(batch.defaultSequenceVersion ?? null);
          setSequences(publishedVersions);
        }
      } catch (e: any) { if (!cancelled) setError(e.message ?? 'Could not load assignment details'); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [sequenceId, batchId, token, activeTenantId]);

  const versions = useMemo(() => (sequence?.versions ?? []).filter((v: any) => v.status === 'PUBLISHED' && v.publishedAt).sort((a: any, b: any) => b.versionNumber - a.versionNumber), [sequence]);
  const filteredBatches = batches.filter(b => b.name.toLowerCase().includes(search.toLowerCase()));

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
        const updated = await client.assignBatchDefaultSequence(selectedBatch, selectedVersion);
        setBatchAssignment(updated.defaultSequenceVersion ?? null);
        setSuccess('Default Sequence assigned to batch.');
      } else if (batchId) {
        if (!selectedVersion) throw new Error('Select a published version.');
        const updated = await client.assignBatchDefaultSequence(batchId, selectedVersion);
        setCurrent(updated.defaultSequenceVersion ?? null);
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
      {loading && <p role="status" className="mt-3 text-sm text-stone-500">Loading published sequences…</p>}
      {!loading && (sequenceId ? <><p className="mt-1 text-sm text-stone-600">{sequence?.title}</p><label className="mt-3 block text-sm">Published version<select aria-label="Published version" value={selectedVersion} onChange={e => setSelectedVersion(e.target.value)} className="mt-1 w-full rounded border p-2" disabled={!versions.length}><option value="">Choose a published version</option>{versions.map((v: any) => <option key={v.id} value={v.id}>Version {v.versionNumber}</option>)}</select></label><label className="mt-3 block text-sm">Search batches<input value={search} onChange={e => setSearch(e.target.value)} className="mt-1 w-full rounded border p-2" placeholder="Search by batch name" /></label><label className="mt-3 block text-sm">Batch<select aria-label="Batch" value={selectedBatch} onChange={e => setSelectedBatch(e.target.value)} className="mt-1 w-full rounded border p-2"><option value="">Select a batch</option>{filteredBatches.map(b => <option key={b.id} value={b.id}>{b.name} · {b.branchName}</option>)}</select></label>{batchAssignment && <p className="mt-2 text-xs text-stone-600">Current assignment: {batchAssignment.sequence.title} · Version {batchAssignment.versionNumber}</p>}</> : <><p className="mt-1 text-sm text-stone-600">{current ? `${current.sequence.title} · Version ${current.versionNumber} · ${Math.round(current.totalEstimatedDurationSecs / 60)} min` : 'No sequence assigned yet'}</p><label className="mt-3 block text-sm">Published sequence<select aria-label="Published Sequence version" value={selectedVersion} onChange={e => setSelectedVersion(e.target.value)} className="mt-1 w-full rounded border p-2"><option value="">Choose a published sequence</option>{sequences.map(sequence => <option key={sequence.versionId} value={sequence.versionId}>{sequence.title} · Version {sequence.versionNumber} · {Math.ceil(sequence.durationSeconds / 60)} min</option>)}</select></label></>)}
      {!loading && !error && (sequenceId ? versions.length === 0 : sequences.length === 0) && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No published sequence is available. <Link href={sequenceId ? `/sequences-v2/${sequenceId}` : '/sequences-v2'} className="font-semibold underline">Open Sequences</Link>, save your edits, then choose <strong>Publish for batches</strong>.</p>}
      {error && <Toast variant="error">{error}</Toast>}{success && <Toast variant="success" onClose={() => setSuccess('')}>{success}</Toast>}
      <div className="mt-5 flex justify-end gap-2">{batchId && current && <button disabled={busy} onClick={() => void remove()} className="mr-auto rounded border border-rose-200 px-3 py-2 text-sm text-rose-700">Remove</button>}<button onClick={onClose} className="rounded border px-3 py-2 text-sm">Close</button><button disabled={loading || busy || !selectedVersion || Boolean(sequenceId && !selectedBatch)} onClick={() => void assign()} className="rounded bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">{busy ? 'Saving…' : current ? 'Replace' : 'Assign'}</button></div>
    </section>
  </div>;
}
