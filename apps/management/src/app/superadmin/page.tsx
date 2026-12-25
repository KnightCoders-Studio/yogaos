'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, KeyRound, Plus } from 'lucide-react';
import { Loader, Toast } from '@yogaos/ui';
import type { StudioLogin, StudioSummary } from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { FormModal } from '../../components/form-modal';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../../lib/institute-api';

type Ask = { kind: 'suspend'; studio: StudioSummary } | { kind: 'password'; studio: StudioSummary; owner: StudioSummary['owners'][number] };

const toSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.');

export default function SuperadminPage() {
  const { token } = useAuth();
  const [studios, setStudios] = useState<StudioSummary[] | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', ownerName: '', ownerEmail: '' });
  const [slugTyped, setSlugTyped] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [login, setLogin] = useState<StudioLogin | null>(null);

  const call = useCallback(<T,>(path = '', method = 'GET', body?: unknown) => instituteRequest<T>(`/superadmin/studios${path}`, token, null, method, body), [token]);
  const load = useCallback(async () => {
    try { setStudios(await call<StudioSummary[]>()); } catch (err) { setError(message(err)); }
  }, [call]);
  useEffect(() => { void load(); }, [load]);

  /** One action at a time; the list is read again after it. */
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(''); setSuccess('');
    try { await work(); await load(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  };

  const openForm = () => { setForm({ name: '', slug: '', ownerName: '', ownerEmail: '' }); setSlugTyped(false); setError(''); setCreating(true); };
  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { const made = await call<StudioLogin>('', 'POST', form); setCreating(false); setLogin(made); });
  };
  const setSuspended = (studio: StudioSummary, suspended: boolean) => run(async () => {
    await call(`/${studio.id}`, 'PATCH', { suspended });
    setAsk(null);
    setSuccess(suspended ? `${studio.name} is suspended.` : `${studio.name} is active again.`);
  });
  const newPassword = (studio: StudioSummary, ownerId: string) => run(async () => {
    const made = await call<StudioLogin>(`/${studio.id}/owners/${ownerId}/password`, 'POST');
    setAsk(null); setLogin(made);
  });
  const copy = async (made: StudioLogin) => {
    try {
      await navigator.clipboard.writeText(`${made.studioName}\nSign in: ${window.location.origin}/login\nID: ${made.loginId}\nPassword: ${made.password}`);
      setSuccess('Copied. You can send it to the owner now.');
    } catch { setError('Could not copy. Please select the text and copy it yourself.'); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Studios</h1>
        <button type="button" className={buttonStyle} onClick={openForm}><Plus size={16} aria-hidden="true" /> Create studio</button>
      </div>
      {error && !creating && !ask && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}
      {success && <Toast variant="success" onClose={() => setSuccess('')}>{success}</Toast>}

      {!studios ? (error ? <button type="button" className={secondaryStyle} onClick={() => { setError(''); void load(); }}>Try again</button> : <Loader />) : studios.length === 0 ? (
        <p className={`${cardStyle} text-center text-sm text-stone-500`}>No studios yet. Create the first one.</p>
      ) : (
        <ul className="space-y-3">
          {studios.map((studio) => (
            <li key={studio.id} className={cardStyle}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words font-semibold">{studio.name}</h2>
                  <p className="break-words text-xs text-stone-500 dark:text-stone-400">
                    {studio.slug} · {studio.students} {studio.students === 1 ? 'student' : 'students'} · since {new Date(studio.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${studio.suspended ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'}`}>
                  {studio.suspended ? 'Suspended' : 'Active'}
                </span>
              </div>
              {studio.owners.map((owner) => (
                <div key={owner.id} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
                  <div className="min-w-0 text-sm">
                    <p>{owner.fullName}</p>
                    <p className="break-all text-stone-500 dark:text-stone-400">ID: {owner.email}</p>
                  </div>
                  <button type="button" disabled={busy} className={secondaryStyle} onClick={() => { setError(''); setAsk({ kind: 'password', studio, owner }); }}>
                    <KeyRound size={15} aria-hidden="true" /> New password
                  </button>
                </div>
              ))}
              <div className="mt-3 flex justify-end border-t border-stone-100 pt-3 dark:border-stone-800">
                {studio.suspended
                  ? <button key="activate" type="button" disabled={busy} className={buttonStyle} onClick={() => void setSuspended(studio, false)}>Activate studio</button>
                  : <button key="suspend" type="button" disabled={busy} className={`${secondaryStyle} !text-rose-700 dark:!text-rose-300`} onClick={() => { setError(''); setAsk({ kind: 'suspend', studio }); }}>Suspend studio</button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <FormModal title="Create studio" size="sm" error={error} onClose={() => setCreating(false)}>
          <form onSubmit={create} className="space-y-4">
            <label className="block text-sm">Studio name
              <input required minLength={2} maxLength={150} className={inputStyle} value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value, slug: slugTyped ? form.slug : toSlug(e.target.value) })} />
            </label>
            <label className="block text-sm">Web address (small letters, numbers and -)
              <input required minLength={2} maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Small letters, numbers and single hyphens" className={inputStyle} value={form.slug}
                onChange={(e) => { setSlugTyped(true); setForm({ ...form, slug: e.target.value.toLowerCase() }); }} />
            </label>
            <label className="block text-sm">Owner name
              <input required minLength={2} maxLength={100} autoComplete="off" className={inputStyle} value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
            </label>
            <label className="block text-sm">Owner email (this is the login ID)
              <input type="email" autoComplete="off" className={inputStyle} value={form.ownerEmail} placeholder={form.slug ? `owner@${form.slug}.local` : ''}
                onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
              <span className="mt-1 block text-xs text-stone-500">Leave empty to generate an ID. The password is always generated.</span>
            </label>
            <button disabled={busy} className={`${buttonStyle} w-full`}>{busy ? 'Creating…' : 'Create studio'}</button>
          </form>
        </FormModal>
      )}

      {ask && (
        <FormModal title={ask.kind === 'suspend' ? `Suspend ${ask.studio.name}?` : `New password for ${ask.owner.fullName}?`} size="sm" error={error} onClose={() => setAsk(null)}>
          <p className="text-sm">
            {ask.kind === 'suspend'
              ? 'The owner, staff and students are signed out and cannot sign in, and its public website closes. No data is deleted; you can activate it again any time.'
              : 'The old password stops working and the owner is signed out everywhere.'}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={secondaryStyle} onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" disabled={busy} className={`${buttonStyle} ${ask.kind === 'suspend' ? '!bg-rose-700 hover:!bg-rose-800' : ''}`}
              onClick={() => void (ask.kind === 'suspend' ? setSuspended(ask.studio, true) : newPassword(ask.studio, ask.owner.id))}>
              {busy ? 'Please wait…' : ask.kind === 'suspend' ? 'Suspend' : 'Generate password'}
            </button>
          </div>
        </FormModal>
      )}

      {login && (
        <FormModal title={`Login for ${login.studioName}`} size="sm" onClose={() => setLogin(null)}>
          <dl className="space-y-3 rounded-xl bg-stone-50 p-4 dark:bg-stone-800/60">
            <div><dt className="text-xs text-stone-500 dark:text-stone-400">ID</dt><dd className="break-all font-mono text-base">{login.loginId}</dd></div>
            <div><dt className="text-xs text-stone-500 dark:text-stone-400">Password</dt><dd className="break-all font-mono text-base">{login.password}</dd></div>
          </dl>
          <p className="mt-3 text-sm">Copy it now. The password is not shown again.</p>
          <button type="button" className={`${buttonStyle} mt-4 w-full`} onClick={() => void copy(login)}><Copy size={15} aria-hidden="true" /> Copy ID and password</button>
        </FormModal>
      )}
    </div>
  );
}
