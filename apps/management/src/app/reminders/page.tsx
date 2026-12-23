'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlarmClock, Bell, CalendarClock, Check, CheckCircle2, Clock, ExternalLink, Loader2, MessageCircle, MoreVertical, Pencil, Phone, Plus, RefreshCw, Repeat, Send, Trash2, Users, XCircle, type LucideIcon } from 'lucide-react';
import type { CreateReminderInput, ReminderCategory, ReminderItem, ReminderTemplateItem } from '@yogaos/contracts';
import { Button, Card, CardDescription, CardHeader, CardTitle, SkeletonCard } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';
import { canOpenStaffPath, staffAccess } from '../../lib/staff-access';
import type { ChartColor } from '../../components/dashboard-charts';
import { FormModal } from '../../components/form-modal';
import { dayAt, REMINDER_KINDS, ReminderForm, tint } from '../../components/reminder-form';

type Channel = { channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'TELEGRAM'; label: string; configured: boolean };
type Group = 'late' | 'today' | 'later';
type View = 'open' | Group | 'done';

const VIEWS: { id: Exclude<View, 'open'>; label: string; Icon: LucideIcon; color: ChartColor }[] = [
  { id: 'late', label: 'Late', Icon: AlarmClock, color: 'pink' },
  { id: 'today', label: 'Today', Icon: Clock, color: 'orange' },
  { id: 'later', label: 'Coming up', Icon: CalendarClock, color: 'blue' },
  { id: 'done', label: 'Done', Icon: CheckCircle2, color: 'green' },
];
const REPEATS: Record<string, string> = { DAILY: 'Every day', WEEKLY: 'Every week', MONTHLY: 'Every month' };
const MENU_ITEM = 'flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-medium text-stone-700 hover:bg-stone-50 focus-visible:bg-stone-100 focus-visible:outline-none dark:text-stone-200 dark:hover:bg-stone-800 dark:focus-visible:bg-stone-800';
const ICON_BUTTON = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800';

async function reminderFetch<T>(token: string, tenantId: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
  const res = await fetch(`${base}${path}`, {
    method, cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `Request failed (${res.status})`;
    throw new Error(Array.isArray(msg) ? msg.join(', ') : String(msg));
  }
  return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
}

const timeOf = (r: ReminderItem) => new Date(r.snoozedUntil ?? r.dueAt).getTime();
const groupOf = (r: ReminderItem): Group => (timeOf(r) < Date.now() ? 'late' : timeOf(r) < dayAt(1, 0).getTime() ? 'today' : 'later');
const whenText = (ms: number) => {
  const d = new Date(ms), time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  for (const [n, word] of [[0, 'Today'], [1, 'Tomorrow'], [-1, 'Yesterday']] as const) if (ms >= dayAt(n, 0).getTime() && ms < dayAt(n + 1, 0).getTime()) return `${word}, ${time}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
};
/** Page of the studio that a reminder made from its records is about. */
const pageOf = (r: ReminderItem, role: string | null) => {
  if (r.sourceModule === 'CLASS_SESSION') return role === 'INSTRUCTOR' ? '/instructor/attendance' : '/classes/schedule';
  return { LEAD: '/leads', FINANCE: '/billing/invoices?status=due', REGISTRATION: '/website/registrations' }[r.sourceModule ?? ''] ?? null;
};
const phoneOf = (r: ReminderItem) => {
  const digits = /Phone:\s*(\+?[\d][\d\s-]{7,})/.exec(r.description ?? '')?.[1]?.replace(/\D/g, '');
  return digits ? (digits.length === 10 ? `91${digits}` : digits) : null;
};

/** Small list that opens from a button and closes on Esc or a click elsewhere. */
function Menu({ label, className, trigger, children }: { label: string; className: string; trigger: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onPointer = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer); };
  }, [open]);
  return <div ref={root} className="relative">
    <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className={className}>{trigger}</button>
    {open && <div onClick={() => setOpen(false)} className="absolute right-0 top-full z-20 mt-1.5 w-52 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-xl dark:border-stone-700 dark:bg-stone-900">{children}</div>}
  </div>;
}

export default function RemindersPage() {
  const { token, activeTenantId, activeRole, memberships, user, isLoading } = useAuth();
  const [open, setOpen] = useState<ReminderItem[]>([]);
  const [done, setDone] = useState<ReminderItem[]>([]);
  const [templates, setTemplates] = useState<ReminderTemplateItem[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [view, setView] = useState<View>('open');
  const [kind, setKind] = useState<ReminderCategory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState<{ item: ReminderItem | null } | null>(null);
  const [deleting, setDeleting] = useState<ReminderItem | null>(null);
  const [sending, setSending] = useState<{ item: ReminderItem; channel: Channel } | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState('');
  const latest = useRef(0);
  const ready = !!token && !!activeTenantId;

  const call = useCallback(<T,>(path: string, method?: string, body?: unknown) => reminderFetch<T>(token!, activeTenantId!, path, method, body), [token, activeTenantId]);

  const load = useCallback(async () => {
    if (!ready) return;
    const turn = ++latest.current;
    try {
      const [due, upcoming, closed] = await Promise.all(['due', 'upcoming', 'completed'].map((f) => call<ReminderItem[]>(`/reminders?filter=${f}`)));
      if (turn !== latest.current) return;
      // Both lists hold what is due within the next hour.
      setOpen([...new Map([...due!, ...upcoming!].map((r) => [r.id, r])).values()].sort((a, b) => timeOf(a) - timeOf(b)));
      setDone(closed!);
      window.dispatchEvent(new Event('yogaos-reminders-changed'));
    } catch (e) {
      if (turn === latest.current) setError(e instanceof Error ? e.message : 'Could not load the reminders.');
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }, [ready, call]);
  useEffect(() => {
    if (!ready) return;
    setLoading(true); setOpen([]); setDone([]); setError(''); setMessage('');
    void load();
    call<ReminderTemplateItem[]>('/reminders/templates').then(setTemplates, () => setTemplates([]));
    call<Channel[]>('/reminders/channels').then((list) => setChannels(list.filter((c) => c.configured && c.channel !== 'IN_APP')), () => setChannels([]));
    // Moves reminders to "Late" when their time comes.
    const id = setInterval(() => void load(), 60_000);
    return () => clearInterval(id);
  }, [ready, load, call]);

  /** Runs one change, says how it went and shows the new list. */
  const run = async (key: string, work: () => Promise<string>) => {
    setBusy(key); setError(''); setMessage('');
    try { setMessage(await work()); await load(); return true; } catch (e) { setError(e instanceof Error ? e.message : 'That did not work. Please try again.'); return false; } finally { setBusy(''); }
  };
  const act = (r: ReminderItem, action: 'COMPLETE' | 'CANCEL') => run(r.id, async () => {
    await call(`/reminders/${r.id}/action`, 'POST', { action });
    if (action === 'CANCEL') return `“${r.title}” was removed from your list.`;
    return r.recurrenceRule ? `“${r.title}” is done. The next one is in your list.` : `“${r.title}” is done.`;
  });
  const snooze = (r: ReminderItem, until: Date) => run(r.id, async () => {
    await call(`/reminders/${r.id}/action`, 'POST', { action: 'SNOOZE', snoozeMinutes: Math.min(10_080, Math.max(5, Math.round((until.getTime() - Date.now()) / 60_000))) });
    return `We will remind you again: ${whenText(until.getTime())}.`;
  });
  const findNew = () => run('sync', async () => {
    const { created } = await call<{ created: { total: number } }>('/reminders/sync', 'POST');
    return created.total ? `${created.total} new ${created.total === 1 ? 'reminder' : 'reminders'} added.` : 'Nothing new. Your list is up to date.';
  });
  const save = async (input: CreateReminderInput) => {
    const item = form?.item;
    // A new time also ends a snooze, so it is sent only when it changed.
    const { dueAt, ...rest } = input;
    await call(item ? `/reminders/${item.id}` : '/reminders', item ? 'PATCH' : 'POST', item && dueAt === item.dueAt ? rest : input);
    setForm(null); setError(''); setMessage(item ? 'Changes saved.' : 'Reminder added.');
    await load();
  };

  if (isLoading) return <div className="space-y-3 py-4">{[1, 2, 3].map((k) => <SkeletonCard key={k} lines={2} />)}</div>;
  if (!ready) return <Card className="mx-auto mt-10 max-w-lg"><CardHeader><CardTitle>Sign in required</CardTitle><CardDescription>Sign in to see your reminders.</CardDescription></CardHeader></Card>;

  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const counts = { late: 0, today: 0, later: 0, done: done.length };
  for (const r of open) counts[groupOf(r)] += 1;
  const list = view === 'done' ? done : open.filter((r) => view === 'open' || groupOf(r) === view);
  const kinds = [...new Set(list.map((r) => r.category))];
  const chosen = kind && kinds.includes(kind) ? kind : null;
  const shown = chosen ? list.filter((r) => r.category === chosen) : list;
  const sections = view === 'done' ? [{ id: 'done' as const, items: shown }] : (['late', 'today', 'later'] as const).map((id) => ({ id, items: shown.filter((r) => groupOf(r) === id) })).filter((s) => s.items.length);
  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-200 bg-white text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'}`;

  const row = (r: ReminderItem) => {
    const { label, Icon, color } = REMINDER_KINDS[r.category] ?? REMINDER_KINDS.GENERAL;
    const closed = r.status === 'COMPLETED' || r.status === 'CANCELLED', late = !closed && groupOf(r) === 'late', page = pageOf(r, activeRole), phone = phoneOf(r);
    const mayEdit = activeRole === 'OWNER' || r.createdByActorId === user?.id || r.recipientActorId === user?.id;
    return <li key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span title={label} style={tint(color)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className={`break-words text-sm font-bold ${closed ? 'text-stone-500 dark:text-stone-400' : 'text-stone-900 dark:text-stone-100'}`}>{r.title}</p>
          {r.description && <p className="mt-0.5 break-words text-xs text-stone-600 dark:text-stone-400">{r.description}</p>}
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
            <span className={`inline-flex items-center gap-1 font-semibold ${late ? 'text-rose-700 dark:text-rose-400' : 'text-stone-700 dark:text-stone-300'}`}><Clock size={13} aria-hidden="true" />{closed ? `${r.status === 'COMPLETED' ? 'Done' : 'Not needed'}: ${whenText(new Date(r.completedAt ?? r.updatedAt).getTime())}` : whenText(timeOf(r))}</span>
            {!closed && (r.priority === 'HIGH' || r.priority === 'URGENT') && <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300">Important</span>}
            {r.recurrenceRule && <span className="inline-flex items-center gap-1"><Repeat size={13} aria-hidden="true" />{REPEATS[r.recurrenceRule] ?? r.recurrenceRule}</span>}
            {r.visibility === 'TEAM' && <span className="inline-flex items-center gap-1"><Users size={13} aria-hidden="true" />All staff</span>}
            {r.recipientName && r.recipientActorId !== user?.id && <span>For {r.recipientName}</span>}
          </p>
        </div>
      </div>
      {closed ? (activeRole === 'OWNER' || r.createdByActorId === user?.id) && <button type="button" aria-label={`Delete ${r.title}`} title="Delete" onClick={() => setDeleting(r)} className={`${ICON_BUTTON} self-end sm:self-auto`}><Trash2 size={16} /></button>
        : <div className="flex items-center gap-2">
          {phone && <><a href={`tel:+${phone}`} aria-label={`Call about ${r.title}`} title="Call" className={ICON_BUTTON}><Phone size={16} /></a>
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp about ${r.title}`} title="Open WhatsApp chat" className={ICON_BUTTON}><MessageCircle size={16} /></a></>}
          <span className="flex-1 sm:hidden" />
          <Menu label={`Remind me later about ${r.title}`} className="h-9 rounded-xl border border-stone-200 px-3 text-xs font-bold text-stone-700 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800" trigger="Later">
            {([['In 15 minutes', () => new Date(Date.now() + 900_000)], ['In 1 hour', () => new Date(Date.now() + 3_600_000)], ['Tomorrow 9 am', () => dayAt(1, 9)]] as const).map(([text, at]) => <button key={text} type="button" onClick={() => void snooze(r, at())} className={MENU_ITEM}>{text}</button>)}
          </Menu>
          <button type="button" disabled={busy === r.id} onClick={() => void act(r, 'COMPLETE')} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60">{busy === r.id ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}Done</button>
          <Menu label={`More for ${r.title}`} className={ICON_BUTTON} trigger={<MoreVertical size={16} />}>
            {page && (page.startsWith('/instructor') || (canOpenStaffPath(activeRole, access, page.split('?')[0]!) && (page !== '/website/registrations' || activeRole === 'OWNER'))) && <Link href={page} className={MENU_ITEM}><ExternalLink size={15} />Open details</Link>}
            {mayEdit && <button type="button" onClick={() => setForm({ item: r })} className={MENU_ITEM}><Pencil size={15} />Change</button>}
            {channels.map((c) => <button key={c.channel} type="button" onClick={() => { setTarget(''); setSending({ item: r, channel: c }); }} className={MENU_ITEM}><Send size={15} />Send by {c.label}</button>)}
            <button type="button" onClick={() => void act(r, 'CANCEL')} className={MENU_ITEM}><XCircle size={15} />Not needed</button>
          </Menu>
        </div>}
    </li>;
  };

  return <div className="space-y-5 pb-16">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 dark:text-stone-100">Reminders</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">Calls, fees and tasks that need you.</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1 sm:flex-none" title="Adds classes, fees, enquiries and join requests that need you" disabled={busy === 'sync'} onClick={() => void findNew()}><RefreshCw size={16} className={`mr-1.5 ${busy === 'sync' ? 'animate-spin' : ''}`} />Check studio</Button>
        <Button variant="primary" className="flex-1 sm:flex-none" onClick={() => setForm({ item: null })}><Plus size={16} className="mr-1.5" />New reminder</Button>
      </div>
    </header>

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {VIEWS.map(({ id, label, Icon, color }) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(view === id ? 'open' : id)}
        className={`flex items-center justify-between rounded-2xl border bg-white p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-stone-900 ${view === id ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-stone-200 hover:border-stone-300 dark:border-stone-800 dark:hover:border-stone-700'}`}>
        <span><span className="block text-sm text-stone-600 dark:text-stone-400">{label}</span><span className="mt-0.5 block text-2xl font-extrabold text-stone-900 dark:text-stone-100">{loading ? '–' : id === 'done' && counts.done >= 150 ? '150+' : counts[id]}</span></span>
        <span style={tint(color)} className="grid h-10 w-10 place-items-center rounded-xl"><Icon size={20} aria-hidden="true" /></span>
      </button>)}
    </div>

    {error && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}
    {message && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{message}</p>}

    {kinds.length > 1 && <div className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={!chosen} onClick={() => setKind(null)} className={chip(!chosen)}>All</button>
      {kinds.map((k) => <button key={k} type="button" aria-pressed={chosen === k} onClick={() => setKind(k)} className={chip(chosen === k)}>{(REMINDER_KINDS[k] ?? REMINDER_KINDS.GENERAL).label} ({list.filter((r) => r.category === k).length})</button>)}
    </div>}

    {loading ? <div className="space-y-3">{[1, 2, 3].map((k) => <SkeletonCard key={k} lines={2} />)}</div>
      : shown.length ? sections.map((s) => <section key={s.id} aria-label={VIEWS.find((v) => v.id === s.id)!.label}>
        <h2 className={`mb-2 text-sm font-bold ${s.id === 'late' ? 'text-rose-700 dark:text-rose-400' : 'text-stone-700 dark:text-stone-300'}`}>{VIEWS.find((v) => v.id === s.id)!.label}</h2>
        <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">{s.items.map(row)}</ul>
      </section>)
        : <div className="rounded-2xl border border-dashed border-stone-300 px-6 py-14 text-center dark:border-stone-700">
          <span style={tint('green')} className="mx-auto grid h-12 w-12 place-items-center rounded-2xl"><Bell size={22} aria-hidden="true" /></span>
          <p className="mt-3 text-base font-bold text-stone-900 dark:text-stone-100">{view === 'done' ? 'Nothing done yet' : view === 'late' ? 'Nothing is late' : view === 'today' ? 'Nothing else today' : view === 'later' ? 'Nothing coming up' : 'You are all caught up'}</p>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{view === 'done' ? 'Reminders you finish show here.' : 'Add a reminder for a call, a fee or anything you should not forget.'}</p>
        </div>}

    {form && <ReminderForm item={form.item} templates={templates} onClose={() => setForm(null)} onSave={save} />}
    {deleting && <FormModal size="sm" title="Delete this reminder?" subtitle={deleting.title} onClose={() => setDeleting(null)}>
      <p className="text-sm text-stone-600 dark:text-stone-400">It cannot be brought back.</p>
      <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => setDeleting(null)}>Keep it</Button><Button variant="danger" disabled={busy === deleting.id} onClick={() => { const r = deleting; setDeleting(null); void run(r.id, async () => { await call(`/reminders/${r.id}`, 'DELETE'); return 'Reminder deleted.'; }); }}>Delete</Button></div>
    </FormModal>}
    {sending && <FormModal size="sm" title={`Send by ${sending.channel.label}`} subtitle={sending.item.title} onClose={() => setSending(null)} error={error}>
      <form onSubmit={(e) => { e.preventDefault(); const { item, channel } = sending; void run(item.id, async () => {
        const res = await call<{ sent: boolean; message: string }>(`/reminders/${item.id}/dispatch`, 'POST', { channel: channel.channel, target: target.trim() });
        if (!res.sent) throw new Error(res.message);
        return res.message;
      }).then((ok) => { if (ok) setSending(null); }); }}>
        <label className="block text-sm font-semibold">{sending.channel.channel === 'EMAIL' ? 'Email address' : sending.channel.channel === 'WHATSAPP' ? 'Phone number with country code' : 'Telegram chat ID'}
          <input required type={sending.channel.channel === 'EMAIL' ? 'email' : 'text'} value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-normal dark:border-stone-700 dark:bg-stone-950" /></label>
        <div className="mt-4 flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setSending(null)}>Close</Button><Button type="submit" variant="primary" disabled={busy === sending.item.id}>Send</Button></div>
      </form>
    </FormModal>}
  </div>;
}
