'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarDays, ClipboardCheck, GraduationCap, Pencil } from 'lucide-react';
import { studioLocalDate } from '@yogaos/contracts';
import { useAuth } from '../context/auth-context';
import { FormModal } from './form-modal';
import { StudioCalendarGrid, getCalendarWindow, type CalendarViewMode } from './studio-calendar-grid';
import { classTime } from './yttc-attendance';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { KIND_LABEL, formatDay, yttcCalendarItems, yttcEntries, type YttcEntry, type YttcGroup, type YttcSchedule } from '../lib/yttc-schedule';

const syllabusLink = (courseId: string) => `/yttc?syllabus=${courseId}`;

/** Dated YTTC classes, worked out from the course syllabus. Reloads when the window is opened again, so syllabus edits show up. */
export function useYttcSchedule(token?: string | null, tenantId?: string | null) {
  const [data, setData] = useState<YttcSchedule | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    if (!token || !tenantId) return;
    try { setData(await instituteRequest<YttcSchedule>('/institute/syllabus/schedule', token, tenantId)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the YTTC classes'); }
  }, [token, tenantId]);
  useEffect(() => {
    setData(null);
    void reload();
    const refresh = () => void reload();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [reload]);
  return { data, error, reload };
}

/** Details of one syllabus class opened from a calendar or list. */
export function YttcClassModal({ entry, onClose }: { entry: YttcEntry; onClose: () => void }) {
  const { activeRole } = useAuth();
  const { group: g, lesson: l } = entry, manages = activeRole === 'OWNER' || activeRole === 'MANAGER';
  const rows: [string, string][] = [
    ['When', `${formatDay(l.date!)}, ${classTime(l)}`],
    ['Batch', g.batchName ?? 'No batch'],
    ['Teacher', g.teacherName ?? 'No teacher yet'],
    ['Trainees', String(g.trainees)],
    ...(l.sequenceTitle ? [['Sequence', l.sequenceTitle] as [string, string]] : []),
  ];
  return <FormModal size="sm" eyebrow={`${g.courseName} · Day ${l.dayNumber}`} title={l.title} subtitle={`${KIND_LABEL[l.kind]} · ${l.state === 'HELD' ? 'Attendance taken' : 'Planned'}`} onClose={onClose}>
    <dl className="divide-y divide-stone-100 text-sm dark:divide-stone-800">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-stone-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
    <p className="mt-3 text-xs text-stone-500">This class comes from the syllabus. Change its day, time or topic there and the calendar follows.</p>
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      {manages && <Link href={syllabusLink(g.courseId)} className={secondaryStyle}><Pencil size={15} aria-hidden />Edit in syllabus</Link>}
      <Link href="/instructor/attendance" className={buttonStyle}><ClipboardCheck size={15} aria-hidden />Attendance</Link>
    </div>
  </FormModal>;
}

function StartDate({ group: g, today, token, tenantId, onSaved }: { group: YttcGroup; today: string; token: string; tenantId: string; onSaved: () => Promise<void> }) {
  const [date, setDate] = useState(g.startDate && g.startDate > today ? g.startDate : today);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function save() {
    setBusy(true); setMessage(null);
    try { await instituteRequest(`/institute/syllabus/schedule/${g.batchId}/start`, token, tenantId, 'POST', { startDate: date }); await onSaved(); setMessage({ ok: true, text: `Day 1 is planned from ${formatDay(date)}.` }); }
    catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save the first day' }); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 flex flex-wrap items-end gap-2">
    <label className="text-sm font-medium">First day of training<input type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); setMessage(null); }} className={`${inputStyle} mt-1`} /></label>
    <button type="button" className={buttonStyle} disabled={busy || !date} onClick={() => void save()}>{busy ? 'Saving…' : 'Set first day'}</button>
    {message && <p role={message.ok ? 'status' : 'alert'} className={`basis-full text-sm ${message.ok ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{message.text}</p>}
  </div>;
}

/** Calendar tab of a YTTC batch: the syllabus is its timetable, so there is no weekly routine. */
export function YttcBatchCalendar({ batchId, timezone, viewMode, anchorDate, canEdit, onViewModeChange, onAnchorDateChange }: {
  batchId: string; timezone: string; viewMode: CalendarViewMode; anchorDate: Date; canEdit: boolean; onViewModeChange: (mode: CalendarViewMode) => void; onAnchorDateChange: (date: Date) => void;
}) {
  const { token, activeTenantId } = useAuth();
  const { data, error, reload } = useYttcSchedule(token, activeTenantId);
  const [selected, setSelected] = useState('');
  const groups = useMemo(() => (data?.groups ?? []).filter((g) => g.batchId === batchId), [data, batchId]);
  const { rangeStartIso, rangeEndIso } = getCalendarWindow(anchorDate, viewMode, timezone);
  const entry = yttcEntries(groups).find((e) => e.key === selected);
  return <div className="space-y-4">
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" className="font-semibold underline" onClick={() => void reload()}>Try again</button></p>}
    {data && !groups.length && <section className={cardStyle}>
      <h2 className="font-semibold">No course yet</h2>
      <p className="mt-1 text-sm text-stone-500">Publish this batch and assign it to a YTTC course. The course syllabus then becomes this calendar.</p>
      {canEdit && <Link href={`/yttc?batch=${batchId}`} className={`${buttonStyle} mt-3`}>Assign to YTTC course</Link>}
    </section>}
    {data && groups.map((g) => {
      const planned = g.classes.filter((l) => l.state === 'PLANNED'), last = g.classes.map((l) => l.date ?? '').sort().at(-1), untimed = planned.filter((l) => !l.startTime).length, skipped = g.classes.filter((l) => l.state === 'NOT_HELD').length;
      return <section key={g.courseId} className={cardStyle}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 font-semibold"><GraduationCap size={18} className="text-emerald-600" aria-hidden />{g.courseName}</h2>
            <p className="mt-1 text-sm text-stone-500">{g.classes.length ? `${g.classes.length - planned.length - skipped} of ${g.classes.length} classes held${planned.length && last ? ` · expected to finish ${formatDay(last)}` : ''}` : 'This course has no syllabus yet.'}</p></div>
          {canEdit && <Link href={syllabusLink(g.courseId)} className={secondaryStyle}><BookOpen size={15} aria-hidden />{g.classes.length ? 'Edit syllabus' : 'Add syllabus'}</Link>}
        </div>
        {g.classes.length > 0 && <p className="mt-3 text-xs text-stone-500">Dates come from the syllabus: one course day per calendar day, Sundays off. If a day is not held, the days after it move by themselves.</p>}
        {untimed > 0 && <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300">{untimed} lesson{untimed === 1 ? ' has' : 's have'} no start time, so {untimed === 1 ? 'it is' : 'they are'} not on the calendar. Add the time in the syllabus.</p>}
        {skipped > 0 && <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300">{skipped} earlier class{skipped === 1 ? ' has' : 'es have'} no attendance yet.</p>}
        {canEdit && !g.started && g.running && g.classes.length > 0 && <StartDate group={g} today={data.today} token={token!} tenantId={activeTenantId!} onSaved={reload} />}
      </section>;
    })}
    <StudioCalendarGrid sessions={yttcCalendarItems(groups, rangeStartIso, rangeEndIso)} timezone={timezone} viewMode={viewMode} anchorDate={anchorDate} loading={!data && !error} showBatchName
      emptyTitle="No YTTC classes in this period" emptyDescription="Go to another week or month, or add lessons with a time to the syllabus."
      onViewModeChange={onViewModeChange} onAnchorDateChange={onAnchorDateChange} onSelectSession={(s) => setSelected(s.id)}
      headerRight={<Link href="/classes/schedule" className={secondaryStyle}>Studio calendar</Link>} />
    {entry && <YttcClassModal entry={entry} onClose={() => setSelected('')} />}
  </div>;
}

/** The next YTTC classes of the signed-in teacher. Shows nothing for teachers without a YTTC batch. */
export function TeacherYttcClasses({ token, tenantId, teacherId }: { token: string; tenantId: string; teacherId: string }) {
  const { data } = useYttcSchedule(token, tenantId);
  const [selected, setSelected] = useState('');
  const mine = useMemo(() => yttcEntries((data?.groups ?? []).filter((g) => g.teacherId === teacherId)), [data, teacherId]);
  if (!data || !mine.length) return null;
  const next = mine.filter(({ lesson: l }) => l.date! >= data.today);
  const days = [...new Set(next.map(({ lesson: l }) => l.date!))].slice(0, 3), entry = mine.find((e) => e.key === selected);
  return <section aria-label="Teacher training classes" className={`${cardStyle} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-semibold"><GraduationCap size={18} className="text-emerald-600" aria-hidden />Teacher training (YTTC)</h2><Link href="/instructor/attendance" className={secondaryStyle}><ClipboardCheck size={15} aria-hidden />Attendance</Link></div>
    {!days.length && <p className="text-sm text-stone-500">All classes of your course are held.</p>}
    {days.map((d) => <div key={d}><h3 className="flex items-center gap-1.5 text-sm font-semibold"><CalendarDays size={15} className="text-stone-500" aria-hidden />{d === studioLocalDate(new Date(), data.timezone) ? 'Today' : formatDay(d)}</h3>
      <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">{next.filter(({ lesson: l }) => l.date === d).map(({ key, group: g, lesson: l }) => <li key={key}><button type="button" onClick={() => setSelected(key)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-1 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/60">
        <span className="w-40 shrink-0 tabular-nums text-stone-500">{classTime(l)}</span><span className="min-w-0 flex-1 basis-40 font-medium">{l.title}<span className="block text-xs font-normal text-stone-500">Day {l.dayNumber} · {KIND_LABEL[l.kind]} · {g.batchName ?? g.courseName}</span></span>{l.state === 'HELD' && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Attendance taken</span>}
      </button></li>)}</ul></div>)}
    {entry && <YttcClassModal entry={entry} onClose={() => setSelected('')} />}
  </section>;
}
