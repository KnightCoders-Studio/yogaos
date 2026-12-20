'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { InstituteField, InstituteResource } from '@yogaos/contracts';
import { buttonStyle, cardStyle, exportCsv, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { FormModal } from './form-modal';

type Row = Record<string, any> & { id: string };
type Program = Row & { name: string; kind: string; startDate: string; endDate: string; instructorName: string | null; feeMinor: number; capacity: number; status: string };
type Booking = Row & { studentId: string; studentName: string; status: string; invoiceId: string | null; invoiceNumber: string | null; invoiceStatus: string | null };
type EventInvoice = { id: string; invoiceNumber: string; status: string; totalAmount: number; balanceDue: number };
type EventData = { programs: Program[]; program: Program | null; bookings: Booking[]; students: { id: string; name: string; phoneHint: string }[]; invoices: EventInvoice[]; instructors: { id: string; displayName: string }[]; canBill: boolean; activeBookingCount: number; totalBookingCount: number };
type Resource = InstituteResource & { key: string };

const empty: EventData = { programs: [], program: null, bookings: [], students: [], invoices: [], instructors: [], canBill: false, activeBookingCount: 0, totalBookingCount: 0 };
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const today = () => new Date().toLocaleDateString('en-CA');
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed';

export function EventsWorkspace({ token, tenant, resources }: { token: string; tenant: string; resources: Resource[] }) {
  const canManagePrograms = resources.some(row => row.key === 'programs');
  const canBook = resources.some(row => row.key === 'programBookings');
  const programResource = resources.find(row => row.key === 'programs');
  const [programId, setProgramId] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('programId') ?? '');
  const [studentId, setStudentId] = useState('');
  const [data, setData] = useState<EventData>(empty);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async (selectedProgram = programId, selectedStudent = studentId) => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (selectedProgram) query.set('programId', selectedProgram);
      if (selectedStudent) query.set('studentId', selectedStudent);
      const result = await instituteRequest<EventData>(`/institute/events/workspace${query.size ? `?${query}` : ''}`, token, tenant);
      setData(result);
      setError('');
      if (!selectedProgram && result.programs.length) setProgramId(result.programs[0]!.id);
      if (selectedStudent && !result.students.some(row => row.id === selectedStudent)) setStudentId('');
    } catch (caught) { setError(errorText(caught)); }
    finally { setLoading(false); }
  }, [programId, studentId, token, tenant]);
  useEffect(() => { void load(); }, [load]);

  const visibleBookings = useMemo(() => data.bookings.filter(row => `${row.studentName} ${row.status} ${row.invoiceNumber ?? ''}`.toLowerCase().includes(search.toLowerCase())), [data.bookings, search]);
  const existing = data.bookings.find(row => row.studentId === studentId);
  const paidInvoice = data.invoices.find(row => row.status === 'PAID' && row.balanceDue === 0);
  const pendingInvoice = data.invoices.find(row => row.status !== 'PAID');
  const openForBooking = data.program?.status === 'OPEN' && data.program.endDate >= today() && data.activeBookingCount < data.program.capacity;

  function openProgram(row?: Program) {
    if (!programResource) return;
    const defaults: Record<string, string> = { kind: 'RETREAT', startDate: today(), endDate: today(), capacity: '20', feeMinor: '0', status: 'DRAFT' };
    setDraft(Object.fromEntries(programResource.fields.map(field => [field.key, row?.[field.key] == null ? defaults[field.key] ?? '' : field.key === 'feeMinor' ? String(row[field.key] / 100) : String(row[field.key])])));
    setEditingId(row?.id ?? null);
    setError(''); setMessage('');
  }

  async function saveProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !programResource) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const body = Object.fromEntries(programResource.fields.map(field => {
        const value = draft[field.key] ?? '';
        return [field.key, value === '' ? null : field.key === 'feeMinor' ? Math.round(Number(value) * 100) : field.type === 'int' ? Number(value) : value];
      }));
      const saved = await instituteRequest<Program>(`/institute/programs${editingId ? `/${editingId}` : ''}`, token, tenant, editingId ? 'PATCH' : 'POST', body);
      setDraft(null); setMessage(`Program ${editingId ? 'updated' : 'created'}.`);
      if (!editingId) setProgramId(saved.id);
      else await load();
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  async function createInvoice() {
    if (!programId || !studentId) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await instituteRequest(`/institute/events/${programId}/invoices`, token, tenant, 'POST', { studentId });
      setMessage('Event invoice created. Record its payment in Billing, then confirm the booking.');
      await load();
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  async function deleteProgram() {
    if (!programId || !window.confirm('Delete this event? This cannot be undone. Events with bookings or invoices cannot be deleted.')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await instituteRequest(`/institute/programs/${programId}`, token, tenant, 'DELETE');
      setProgramId(''); setStudentId(''); setMessage('Event deleted.');
      await load('', '');
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  async function saveBooking(row?: Booking, status = 'CONFIRMED') {
    if (!programId) return;
    const participantId = row?.studentId ?? studentId;
    if (!participantId) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const invoice = row?.invoiceId ?? (data.program?.feeMinor ? invoiceId || paidInvoice?.id : null);
      const previous = row ?? (existing?.status === 'CANCELLED' ? existing : undefined);
      await instituteRequest(`/institute/programBookings${previous ? `/${previous.id}` : ''}`, token, tenant, previous ? 'PATCH' : 'POST', { programId, studentId: participantId, invoiceId: invoice ?? null, status });
      setMessage(status === 'CANCELLED' ? 'Booking cancelled.' : status === 'ATTENDED' ? 'Attendance recorded.' : 'Participant booked.');
      setStudentId(''); setInvoiceId('');
      await load(programId, '');
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  function renderField(field: InstituteField) {
    if (!draft || (editingId && programResource?.immutable.includes(field.key))) return null;
    const value = draft[field.key] ?? '';
    const change = (next: string) => setDraft(current => current && { ...current, [field.key]: next });
    return <label key={field.key} className={`text-sm font-medium ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}><span className="mb-1 block">{field.key === 'feeMinor' ? 'Event fee (₹)' : field.label}{field.required ? ' *' : ''}</span>{field.ref || field.type === 'select' ? <select className={inputStyle} value={value} required={field.required} disabled={busy} onChange={event => change(event.target.value)}><option value="">Select…</option>{field.ref === 'instructors' ? data.instructors.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>) : field.options?.map(option => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}</select> : field.type === 'textarea' ? <textarea className={inputStyle} rows={3} required={field.required} value={value} disabled={busy} onChange={event => change(event.target.value)} /> : <input className={inputStyle} type={field.type === 'date' ? 'date' : field.type === 'int' || field.key === 'feeMinor' ? 'number' : field.type === 'url' ? 'url' : 'text'} required={field.required} value={value} disabled={busy} min={field.key === 'feeMinor' ? 0 : field.min} max={field.key === 'feeMinor' ? (field.max ?? 100000000) / 100 : field.max} step={field.key === 'feeMinor' ? 0.01 : field.type === 'int' ? 1 : undefined} onChange={event => change(event.target.value)} />}</label>;
  }

  const coreFields = ['name', 'kind', 'location', 'startDate', 'endDate', 'instructorId', 'schedule', 'capacity', 'feeMinor', 'status'];
  return <div className="space-y-5">
    <header className="rounded-2xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-5 text-white sm:p-7"><p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">Plan · Invite · Track</p><h2 className="mt-2 text-2xl font-bold sm:text-3xl">Retreats & events</h2><p className="mt-1 text-sm text-emerald-100">Manage each event, its participants and event-only payments together.</p></header>
    <section className={cardStyle}><div className="flex flex-wrap items-end gap-3"><label className="min-w-52 flex-1 text-sm font-medium">Event<select className={`${inputStyle} mt-1`} value={programId} onChange={event => { setProgramId(event.target.value); setStudentId(''); setInvoiceId(''); setDraft(null); }}><option value="">Select event</option>{data.programs.map(row => <option key={row.id} value={row.id}>{row.name} · {row.startDate}</option>)}</select></label>{canManagePrograms && <button type="button" className={buttonStyle} onClick={() => openProgram()}>+ New event</button>}</div></section>
    {error && !draft && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    {draft && programResource && <FormModal size="xl" title={editingId ? 'Edit event' : 'New event'} error={error} onClose={() => setDraft(null)}><form onSubmit={event => void saveProgram(event)}><div className="grid gap-3 sm:grid-cols-2">{programResource.fields.filter(field => coreFields.includes(field.key)).map(renderField)}</div><details className="mt-4 rounded-lg border border-stone-200 p-3 dark:border-stone-700"><summary className="cursor-pointer text-sm font-semibold">Accommodation, meals & image</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{programResource.fields.filter(field => !coreFields.includes(field.key)).map(renderField)}</div></details><div className="mt-5 flex justify-end gap-2 border-t border-stone-200 pt-4 dark:border-stone-800"><button type="button" className={secondaryStyle} onClick={() => setDraft(null)}>Cancel</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : 'Save event'}</button></div></form></FormModal>}
    {data.program ? <>
      <section className={cardStyle}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase text-emerald-700">{data.program.kind} · {data.program.status}</p><h3 className="mt-1 text-xl font-bold">{data.program.name}</h3><p className="mt-1 text-sm text-stone-500">{data.program.startDate} – {data.program.endDate} · {data.program.location}</p></div>{canManagePrograms && <div className="flex gap-2"><button type="button" className={secondaryStyle} onClick={() => openProgram(data.program!)}>Edit event</button>{data.totalBookingCount === 0 && <button type="button" disabled={busy} className="text-xs font-semibold text-rose-700 underline" onClick={() => void deleteProgram()}>Delete</button>}</div>}</div><div className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><span className="text-stone-500">Instructor</span><strong className="block">{data.program.instructorName ?? 'Not assigned'}</strong></div><div><span className="text-stone-500">Seats</span><strong className="block">{data.activeBookingCount} / {data.program.capacity}</strong></div><div><span className="text-stone-500">Event fee</span><strong className="block">{money(data.program.feeMinor)}</strong></div></div><details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold">Schedule & event details</summary><p className="mt-2 whitespace-pre-wrap">{data.program.schedule}</p>{data.program.accommodation && <p className="mt-2">Accommodation: {data.program.accommodation}</p>}{data.program.mealPlan && <p className="mt-2">Meals: {data.program.mealPlan}</p>}{data.program.imageUrl && <a href={data.program.imageUrl} target="_blank" rel="noreferrer" className="mt-2 block text-emerald-700 underline">Event image ↗</a>}</details></section>
      {canBook && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">Participants</h3><p className="text-xs text-stone-500">The assigned instructor is excluded from booking. Membership invoices cannot pay for this event.</p></div><button type="button" className={secondaryStyle} onClick={() => void load()}>Refresh</button></div>
        {openForBooking && <div className="mt-4 rounded-xl border border-emerald-200 p-4 dark:border-emerald-900"><h4 className="font-semibold">Add participant</h4><label className="mt-3 block text-sm font-medium">Participant<select className={`${inputStyle} mt-1`} value={studentId} onChange={event => { setStudentId(event.target.value); setInvoiceId(''); }}><option value="">Select participant</option>{data.students.map(row => <option key={row.id} value={row.id}>{row.name}{row.phoneHint ? ` · ••••${row.phoneHint}` : ''}</option>)}</select></label>
          {studentId && existing?.status !== 'CANCELLED' && existing && <p className="mt-3 text-sm text-amber-700">Already booked: {existing.status}</p>}
          {studentId && (!existing || existing.status === 'CANCELLED') && (data.program.feeMinor === 0 ? <button type="button" disabled={busy} className={`${buttonStyle} mt-3`} onClick={() => void saveBooking()}>Confirm free booking</button> : <div className="mt-3 space-y-3 text-sm"><p>Event fee: <strong>{money(data.program.feeMinor)}</strong>. Issue this event’s invoice, record payment in Billing, then confirm.</p>{paidInvoice ? <><label className="block font-medium">Paid event invoice<select className={`${inputStyle} mt-1`} value={invoiceId || paidInvoice.id} onChange={event => setInvoiceId(event.target.value)}>{data.invoices.filter(row => row.status === 'PAID' && row.balanceDue === 0).map(row => <option key={row.id} value={row.id}>{row.invoiceNumber} · {money(Math.round(row.totalAmount * 100))}</option>)}</select></label><button type="button" disabled={busy} className={buttonStyle} onClick={() => void saveBooking()}>Confirm paid booking</button></> : pendingInvoice ? <p>Invoice <Link href={`/billing/invoices/${pendingInvoice.id}`} className="font-semibold text-emerald-700 underline">{pendingInvoice.invoiceNumber}</Link> is {pendingInvoice.status.replaceAll('_', ' ')}. Record its payment first.</p> : data.canBill ? <button type="button" disabled={busy} className={secondaryStyle} onClick={() => void createInvoice()}>{busy ? 'Creating…' : 'Create event invoice'}</button> : <p>Ask a billing manager to create the event invoice.</p>}</div>)}
        </div>}
        {!openForBooking && <p className="mt-4 text-sm text-amber-700">Bookings are closed or this event is full.</p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2"><input type="search" className={`${inputStyle} max-w-xs`} value={search} onChange={event => setSearch(event.target.value)} placeholder="Find participant" aria-label="Find participant" /><button type="button" className={secondaryStyle} onClick={() => exportCsv('event-participants', ['studentName', 'status', 'invoiceNumber', 'invoiceStatus'], visibleBookings)}>Export CSV</button></div>
        <div className="mt-3 space-y-2">{visibleBookings.length ? visibleBookings.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><div><strong>{row.studentName}</strong><p className="text-xs text-stone-500">{row.status} · {row.invoiceNumber ? <Link href={`/billing/invoices/${row.invoiceId}`} className="text-emerald-700 underline">{row.invoiceNumber} ({row.invoiceStatus})</Link> : 'No event invoice'}</p></div><div className="flex gap-2">{row.status === 'CONFIRMED' && <button type="button" disabled={busy} className={secondaryStyle} onClick={() => void saveBooking(row, 'ATTENDED')}>Mark attended</button>}{row.status !== 'CANCELLED' && <button type="button" disabled={busy} className="text-xs font-semibold text-rose-700 underline" onClick={() => void saveBooking(row, 'CANCELLED')}>Cancel</button>}</div></div>) : <p className="text-sm text-stone-500">No participants yet.</p>}</div>
      </section>}
    </> : !loading && <div className={cardStyle}>Create an event to start accepting participants.</div>}
  </div>;
}
