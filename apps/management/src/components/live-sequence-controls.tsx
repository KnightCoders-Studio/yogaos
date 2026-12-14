'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { ConductorActionType, ConductorSessionState } from '@yogaos/contracts';
import { Button } from '@yogaos/ui';

type SequenceChoice = { id: string; title: string; versions?: { id: string; versionNumber: number }[] };

export function LiveSequenceControls({ sessionId, token, tenantId, canBroadcast, onChange }: {
  sessionId: string;
  token: string;
  tenantId: string;
  canBroadcast: boolean;
  onChange: (state: ConductorSessionState | null) => void;
}) {
  const [state, setState] = useState<ConductorSessionState | null>(null);
  const [choices, setChoices] = useState<SequenceChoice[]>([]);
  const [selectedVersion, setSelectedVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const client = getApiClient();
  client.setAuthToken(token);
  client.setTenantId(tenantId);

  const receive = useCallback((value: ConductorSessionState | null) => {
    setState(value);
    onChange(value);
  }, [onChange]);

  useEffect(() => {
    let active = true;
    void client.getSequences({ status: 'PUBLISHED', limit: 100 }).then(result => {
      if (!active) return;
      const rows = (result?.items || []) as SequenceChoice[];
      setChoices(rows);
      setSelectedVersion(rows[0]?.versions?.[0]?.id || '');
    }).catch(() => {});
    const refresh = async () => {
      try {
        const next = await client.getConductorSession(sessionId);
        if (active) receive(next);
      } catch { /* The teacher can attach a published sequence below. */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [client, sessionId, receive]);

  const attach = async () => {
    if (!selectedVersion) return;
    setBusy(true);
    setError('');
    try {
      receive(await client.initConductorSession({ sessionInstanceId: sessionId, sequenceVersionId: selectedVersion, clientSessionUuid: crypto.randomUUID() }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not attach sequence');
    } finally { setBusy(false); }
  };

  const act = async (action: ConductorActionType) => {
    if (!state || busy || !canBroadcast) return;
    setBusy(true);
    setError('');
    try {
      receive(await client.sendConductorAction(sessionId, {
        action, clientEventUuid: crypto.randomUUID(), clientTimestamp: new Date().toISOString(), currentStepIndex: state.currentStepIndex,
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update guided sequence');
      try { receive(await client.getConductorSession(sessionId)); } catch {}
    } finally { setBusy(false); }
  };

  const active = state?.currentStep;
  const canRun = state?.status === 'READY' || state?.status === 'OFFLINE_READY';
  const canNavigate = state?.status === 'RUNNING' || state?.status === 'PAUSED';
  return <section aria-label="Guided sequence controls" className="rounded-xl border border-emerald-800 bg-stone-950 p-4 text-stone-100">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Sequence builder → live class</p><h2 className="mt-1 text-lg font-bold">Guided pose controls</h2><p className="text-xs text-stone-400">Start or change a pose here. Joined students see the same pose in their classroom.</p></div><Link className="text-xs text-emerald-300 underline" href={`/conductor/${sessionId}`}>Full conductor ↗</Link></div>
    {error && <p role="alert" className="mt-3 rounded-lg bg-red-950 p-2 text-sm text-red-200">{error}</p>}
    {!canBroadcast && <p className="mt-3 text-xs text-amber-200">Enter the classroom and wait for the connection before starting or changing poses.</p>}
    {!state ? <div className="mt-4 flex flex-wrap items-end gap-2"><label className="min-w-48 flex-1 text-xs">Published sequence<select className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 p-2 text-sm" value={selectedVersion} onChange={event => setSelectedVersion(event.target.value)}><option value="">Choose sequence</option>{choices.map(choice => choice.versions?.[0] && <option key={choice.id} value={choice.versions[0].id}>{choice.title} · v{choice.versions[0].versionNumber}</option>)}</select></label><Button size="sm" disabled={busy || !selectedVersion} onClick={() => void attach()}>Attach to class</Button>{!choices.length && <Link href="/sequences" className="text-xs text-emerald-300 underline">Create a published sequence first</Link>}</div> : <div className="mt-4 space-y-3"><div className="rounded-lg bg-stone-900 p-3"><p className="text-xs text-emerald-300">{state.sequenceTitle} · Step {state.currentStepIndex + 1}/{state.totalSteps} · {state.status.replaceAll('_', ' ')}</p><p className="mt-1 text-base font-semibold">{active?.asanaName || 'Sequence complete'}</p>{active?.cues && <p className="mt-1 text-xs text-stone-300">{active.cues}</p>}</div><div className="flex flex-wrap gap-2">
      {canRun && <Button size="sm" disabled={busy || !canBroadcast} onClick={() => void act('START')}>Start poses</Button>}
      {state.status === 'RUNNING' && <Button size="sm" variant="secondary" disabled={busy || !canBroadcast} onClick={() => void act('PAUSE')}>Pause</Button>}
      {state.status === 'PAUSED' && <Button size="sm" variant="secondary" disabled={busy || !canBroadcast} onClick={() => void act('RESUME')}>Resume</Button>}
      {canNavigate && <><Button size="sm" variant="secondary" disabled={busy || !canBroadcast || state.currentStepIndex === 0} onClick={() => void act('PREVIOUS_STEP')}>Previous pose</Button><Button size="sm" variant="secondary" disabled={busy || !canBroadcast} onClick={() => void act('NEXT_STEP')}>Next pose</Button><Button size="sm" variant="secondary" disabled={busy || !canBroadcast} onClick={() => void act('SKIP_STEP')}>Skip</Button></>}
    </div></div>}
  </section>;
}
