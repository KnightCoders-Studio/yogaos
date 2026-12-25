'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, Phone, PhoneCall, PhoneOutgoing, UserCheck, type LucideIcon } from 'lucide-react';
import { ABSENCE_REASONS, type AbsenceCall, type AbsenceFollowUps, type AbsenceReason, type AbsentStudent } from '@yogaos/contracts';
import { getApiClient } from '@yogaos/api-client';
import { Button, Loader, Toast } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';
import type { ChartColor } from '../../components/dashboard-charts';
import { FormModal } from '../../components/form-modal';
import { tint } from '../../components/reminder-form';

type View = 'call' | 'called' | 'back';
const VIEWS: { id: View; label: string; Icon: LucideIcon; color: ChartColor }[] = [
  { id: 'call', label: 'To call', Icon: PhoneCall, color: 'orange' },
  { id: 'called', label: 'Called', Icon: PhoneOutgoing, color: 'blue' },
  { id: 'back', label: 'Came back', Icon: UserCheck, color: 'green' },
];
const ICON_BUTTON = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800';
const FIELD = 'mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-normal text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100';

const dayText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const digitsOf = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };
const whatsApp = (s: AbsentStudent) => `https://wa.me/${digitsOf(s.phone)}?text=${encodeURIComponent(`Namaste ${s.name.split(' ')[0]}, we missed you in ${s.batches[0]}. Is everything alright? Tell us if we can help.`)}`;

function CallLine({ call }: { call: AbsenceCall }) {
  return <p className="break-words text-xs text-stone-600 dark:text-stone-400">
    <span className="font-semibold text-stone-800 dark:text-stone-200">{ABSENCE_REASONS[call.reason]}</span>{call.note && `: ${call.note}`}
    <span className="block text-stone-500 dark:text-stone-400">{[call.by, new Date(call.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })].filter(Boolean).join(', ')}</span>
  </p>;
}

function CallForm({ student, today, onClose, onSaved }: { student: AbsentStudent; today: string; onClose: () => void; onSaved: (data: AbsenceFollowUps) => void }) {
  const [reason, setReason] = useState<AbsenceReason | null>(null), [note, setNote] = useState(''), [again, setAgain] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async () => {
    if (!reason) return setError('Choose why the student is not coming.');
    setBusy(true); setError('');
    try { onSaved(await getApiClient().logAbsenceCall(student.studentId, { reason, note: note.trim() || undefined, callAgainOn: again || undefined })); }
    catch (e) { setError(e instanceof Error ? e.message : 'The call could not be saved'); setBusy(false); }
  };
  return <FormModal title={`Call with ${student.name}`} subtitle={`${student.missed} class days missed in a row`} onClose={onClose} error={error}>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset>
        <legend className="text-sm font-semibold">Why are they not coming?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.entries(ABSENCE_REASONS) as [AbsenceReason, string][]).map(([id, label]) => <label key={id} className={`cursor-pointer rounded-full border px-3 py-2 text-xs font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 ${reason === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-300 text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:text-stone-300'}`}>
            <input type="radio" name="reason" className="sr-only" checked={reason === id} onChange={() => setReason(id)} />{label}
          </label>)}
        </div>
      </fieldset>
      <label className="block text-sm font-semibold">Note {reason !== 'OTHER' && <span className="font-normal text-stone-500">(optional)</span>}
        <textarea rows={3} maxLength={500} required={reason === 'OTHER'} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the student said" className={FIELD} /></label>
      <label className="block text-sm font-semibold">Call again on <span className="font-normal text-stone-500">(optional)</span>
        <input type="date" min={addDays(today, 1)} value={again} onChange={(e) => setAgain(e.target.value)} className={FIELD} /></label>
      <p className="text-xs text-stone-600 dark:text-stone-400">{again ? `The student comes back to To call on ${dayText(again)}.` : reason === 'LEAVING' ? 'The student stays under Called and is not brought up again.' : reason === 'NO_ANSWER' ? 'The student comes back to To call tomorrow.' : 'Without a date, the student comes back to To call after 3 more missed class days.'}</p>
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Close</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save call'}</Button></div>
    </form>
  </FormModal>;
}

export default function FollowUpsPage() {
  const { activeTenantId, isLoading } = useAuth();
  const [data, setData] = useState<AbsenceFollowUps | null>(null), [view, setView] = useState<View>('call'), [calling, setCalling] = useState<AbsentStudent | null>(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  useEffect(() => {
    if (!activeTenantId) return;
    let current = true;
    setData(null);
    getApiClient().getAbsenceFollowUps().then((d) => { if (current) setData(d); }).catch((e) => { if (current) setError(e instanceof Error ? e.message : 'The list could not be loaded'); });
    return () => { current = false; };
  }, [activeTenantId]);
  if (isLoading) return <Loader page />;

  const toCall = data?.students.filter((s) => s.state === 'CALL') ?? [], called = data?.students.filter((s) => s.state === 'WAITING') ?? [], back = data?.cameBack ?? [];
  const counts = { call: toCall.length, called: called.length, back: back.length }, shown = view === 'call' ? toCall : called;

  return <div className="space-y-5 pb-16">
    <header>
      <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 dark:text-stone-100">Absent follow-up</h1>
      <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">Students who missed 3 or more class days in a row.</p>
    </header>

    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {VIEWS.map(({ id, label, Icon, color }) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
        className={`flex items-center justify-between rounded-2xl border bg-white p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-stone-900 sm:p-4 ${view === id ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-stone-200 hover:border-stone-300 dark:border-stone-800 dark:hover:border-stone-700'}`}>
        <span><span className="block text-xs text-stone-600 dark:text-stone-400 sm:text-sm">{label}</span><span className="mt-0.5 block text-2xl font-extrabold text-stone-900 dark:text-stone-100">{data ? counts[id] : '–'}</span></span>
        <span style={tint(color)} className="hidden h-10 w-10 place-items-center rounded-xl sm:grid"><Icon size={20} aria-hidden="true" /></span>
      </button>)}
    </div>

    {error && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}
    {message && <Toast variant="success" onClose={() => setMessage('')}>{message}</Toast>}

    {!data ? !error && <Loader />
      : counts[view] === 0 ? <div className="rounded-2xl border border-dashed border-stone-300 px-6 py-14 text-center dark:border-stone-700">
        <span style={tint('green')} className="mx-auto grid h-12 w-12 place-items-center rounded-2xl"><CheckCircle2 size={22} aria-hidden="true" /></span>
        <p className="mt-3 text-base font-bold text-stone-900 dark:text-stone-100">{view === 'call' ? 'Nobody to call' : view === 'called' ? 'No calls waiting' : 'Nobody yet'}</p>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{view === 'call' ? 'A student who misses 3 class days in a row shows here by themselves.' : view === 'called' ? 'Students you called show here until they attend a class.' : 'Students who attend a class after your call show here.'}</p>
      </div>
      : view === 'back' ? <ul className="grid gap-3 lg:grid-cols-2">{back.map((s) => <li key={s.studentId} className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <p className="font-bold text-stone-900 dark:text-stone-100">{s.name}</p>
        <p className="mb-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">Came on {dayText(s.cameOn)}</p>
        <CallLine call={s.call} />
      </li>)}</ul>
      : <ul className="grid gap-3 lg:grid-cols-2">{shown.map((s) => <li key={s.studentId} className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words font-bold text-stone-900 dark:text-stone-100">{s.name}{s.trainee && <span className="ml-2 rounded-md bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-300">YTTC</span>}</p>
            <p className="break-words text-xs text-stone-600 dark:text-stone-400">{s.batches.join(', ')} · {s.branchName}</p>
          </div>
          <span className="shrink-0 rounded-lg bg-rose-100 px-2 py-1 text-xs font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-300">{s.missed} days missed</span>
        </div>
        <p className="text-xs text-stone-600 dark:text-stone-400">Absent {dayText(s.firstMissed)} to {dayText(s.lastMissed)}. {s.lastCame ? `Last came ${dayText(s.lastCame)}.` : 'No class attended in the last 45 days.'}</p>
        {s.calls.length > 0 && <div className="space-y-2 rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
          {s.calls.slice(0, 3).map((c) => <CallLine key={c.id} call={c} />)}
          {s.calls[0]!.callAgainOn && <p className="text-xs font-semibold text-amber-800 dark:text-amber-400">Call again on {dayText(s.calls[0]!.callAgainOn)}</p>}
        </div>}
        <div className="mt-auto flex items-center gap-2">
          <a href={`tel:+${digitsOf(s.phone)}`} aria-label={`Call ${s.name}`} title={s.phone} className={ICON_BUTTON}><Phone size={17} /></a>
          <a href={whatsApp(s)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${s.name}`} title="Open WhatsApp chat" className={ICON_BUTTON}><MessageCircle size={17} /></a>
          <span className="min-w-0 flex-1 truncate text-xs text-stone-600 dark:text-stone-400">{s.phone}</span>
          <Button variant="primary" size="sm" onClick={() => setCalling(s)}>Save call</Button>
        </div>
      </li>)}</ul>}

    {calling && data && <CallForm student={calling} today={data.today} onClose={() => setCalling(null)} onSaved={(d) => { setData(d); setMessage(`Call with ${calling.name} saved.`); setCalling(null); }} />}
  </div>;
}
