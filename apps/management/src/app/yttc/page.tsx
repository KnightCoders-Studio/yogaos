'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AdmissionDecision, type PaidInvoice } from '../../components/admission-decision';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../../lib/institute-api';

type Course = { id: string; name: string; kind: string; feeMinor: number };
type Batch = { id: string; name: string; startDate: string; endDate: string | null };
type Offering = { id: string; status: string; opensAt: string; closesAt: string; course: { name: string; kind: string; hours: number }; batch: { name: string } };
type Application = { id: string; status: string; fullName: string; phone: string; experience: string; emergencyName: string; emergencyPhone: string; feeMinor: number; studentId: string | null; enrollmentId: string | null; reviewNote: string | null; user: { email: string }; offering: { course: { name: string; kind: string; hours: number }; batch: { name: string } }; checkoutInvoice: { id: string; invoiceNumber: string; status: string; balanceDue: number | string } | null };
type Admissions = { courses: Course[]; batches: Batch[]; offerings: Offering[]; applications: Application[]; paidInvoices: PaidInvoice[] };
type Enrollment = { id: string; trainingMinutes: number; attendancePercent: number; status: string };
type YttcProgress = { enrollmentId: string; requiredMinutes: number; requiredAttendance: number; recordedMinutes: number; recordedAttendance: number; classMinutes: number; classAttendance: number; completedClasses: number; attendedClasses: number; hasClassEvidence: boolean; pending: string[]; readyToCertify: boolean };

const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed';
const institute = (section: string) => `/institute?section=${section}`;

export default function YttcManagement() {
  const { token, activeTenantId, memberships, isLoading } = useAuth();
  const slug = memberships.find(member => member.tenantId === activeTenantId)?.organizationSlug;
  const [data, setData] = useState<Admissions | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [progress, setProgress] = useState<YttcProgress[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    try {
      const result = await instituteRequest<Admissions>('/management/admissions', token, activeTenantId);
      setData(result);
      setError('');
      const [rows, liveProgress] = await Promise.all([
        instituteRequest<Enrollment[]>('/institute/enrollments?page=1', token, activeTenantId).catch(() => []),
        instituteRequest<YttcProgress[]>('/institute/yttc/progress', token, activeTenantId).catch(() => []),
      ]);
      setEnrollments(rows);
      setProgress(liveProgress);
    } catch (cause) { setData(null); setError(errorText(cause)); }
  }, [token, activeTenantId]);
  useEffect(() => { void load(); }, [load]);
  const offerings = useMemo(() => data?.offerings.filter(row => row.course.kind === 'YTTC') ?? [], [data]);
  const applications = useMemo(() => data?.applications.filter(row => row.offering.course.kind === 'YTTC' && `${row.fullName} ${row.user.email} ${row.offering.course.name} ${row.status}`.toLowerCase().includes(query.toLowerCase())) ?? [], [data, query]);
  const update = async (path: string, method: 'POST' | 'PATCH', body: unknown, success: string) => {
    if (!token || !activeTenantId) return;
    setBusy(true); setError(''); setMessage('');
    try { await instituteRequest(path, token, activeTenantId, method, body); setMessage(success); await load(); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  };
  const publish = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void update('/management/admissions/offerings', 'POST', {
      courseId: fields.get('courseId'), batchId: fields.get('batchId'),
      opensAt: new Date(String(fields.get('opensAt'))).toISOString(),
      closesAt: new Date(String(fields.get('closesAt'))).toISOString(), status: fields.get('status'),
    }, 'YTTC offering saved.');
  };
  if (isLoading) return <p>Verifying session…</p>;
  if (!token || !activeTenantId) return <div className={cardStyle}>Sign in and select an institute. <Link href="/login" className="underline">Sign in</Link></div>;
  return <main className="mx-auto max-w-6xl space-y-6 pb-10 [&_input]:min-w-0 [&_select]:min-w-0 [&_label]:min-w-0">
    <header className="rounded-2xl bg-emerald-950 p-6 text-white sm:p-8"><p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">Institute management</p><h1 className="mt-2 text-3xl font-bold">YTTC management</h1><p className="mt-2 text-sm text-emerald-100">Publish teacher training, review applicants, verify fees and track academic completion.</p></header>
    <nav aria-label="YTTC workflow" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[
        ['1. Set up course', institute('courses'), 'Course, hours, fee and requirements'],
        ['2. Set up batch', '/classes', 'Dates, instructor and timetable'],
        ['3. Publish & admit', '#admissions', 'Applications and paid confirmation'],
        ['4. Track & certify', institute('enrollments'), 'Progress, exams and certificate'],
      ].map(([title, href, detail]) => <Link key={title} href={href} className={`${cardStyle} block hover:border-emerald-500`}><span className="font-semibold">{title}</span><span className="mt-1 block text-xs text-stone-500">{detail}</span></Link>)}
    </nav>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
    {!data ? <p>{error ? 'YTTC data unavailable. Refresh to retry.' : 'Loading YTTC records…'}</p> : <>
      <div className="flex justify-end"><button onClick={() => void load()} className={secondaryStyle} disabled={busy}>Refresh records</button></div>
      <section className="grid gap-3 sm:grid-cols-3">
        {[['Published YTTC batches', offerings.filter(row => row.status === 'PUBLISHED').length], ['Awaiting review', applications.filter(row => ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED'].includes(row.status)).length], ['Confirmed trainees', applications.filter(row => row.status === 'CONFIRMED').length]].map(([label, value]) => <div key={label} className={cardStyle}><p className="text-sm text-stone-500">{label}</p><p className="mt-2 text-3xl font-bold">{value}</p></div>)}
      </section>
      <section id="admissions" className={`${cardStyle} scroll-mt-32`}><h2 className="text-xl font-bold">Publish a YTTC batch</h2><p className="mt-1 text-sm text-stone-500">Create an open YTTC course and an active class batch first. The course fee is collected through its admission invoice.</p>
        <form onSubmit={publish} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">YTTC course<select name="courseId" className={`${inputStyle} mt-1`} required><option value="">Select course</option>{data.courses.filter(course => course.kind === 'YTTC').map(course => <option key={course.id} value={course.id}>{course.name} · {money(course.feeMinor)}</option>)}</select></label>
          <label className="text-sm">Active batch<select name="batchId" className={`${inputStyle} mt-1`} required><option value="">Select batch</option>{data.batches.map(batch => <option key={batch.id} value={batch.id}>{batch.name}</option>)}</select></label>
          <label className="text-sm">Applications open<input name="opensAt" type="datetime-local" className={`${inputStyle} mt-1`} required /></label>
          <label className="text-sm">Applications close<input name="closesAt" type="datetime-local" className={`${inputStyle} mt-1`} required /></label>
          <label className="text-sm">Status<select name="status" className={`${inputStyle} mt-1`}><option value="DRAFT">Draft</option><option value="PUBLISHED">Publish now</option></select></label>
          <button className={`${buttonStyle} self-end`} disabled={busy || !data.courses.some(course => course.kind === 'YTTC') || !data.batches.length}>Save YTTC offering</button>
        </form>
        {(!data.courses.some(course => course.kind === 'YTTC') || !data.batches.length) && <p className="mt-3 text-sm text-amber-700">Add a YTTC course in <Link className="underline" href={institute('courses')}>Academics</Link> and an active batch in <Link className="underline" href="/classes">Classes</Link> before publishing.</p>}
      </section>
      <section className={cardStyle}><h2 className="text-xl font-bold">YTTC offerings</h2>{offerings.length ? offerings.map(offering => <article key={offering.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-4"><div><h3 className="font-semibold">{offering.course.name} · {offering.course.hours} hours</h3><p className="text-sm text-stone-500">{offering.batch.name} · {new Date(offering.opensAt).toLocaleDateString('en-IN')}–{new Date(offering.closesAt).toLocaleDateString('en-IN')} · {offering.status}</p></div><div className="flex flex-wrap gap-2">{offering.status === 'PUBLISHED' && slug && <a href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/site/${slug}/apply/course/${offering.id}`} target="_blank" rel="noreferrer" className={secondaryStyle}>Open application ↗</a>}<button disabled={busy} className={secondaryStyle} onClick={() => void update(`/management/admissions/offerings/${offering.id}`, 'PATCH', { status: offering.status === 'PUBLISHED' ? 'CLOSED' : 'PUBLISHED' }, 'Offering status updated.')}>{offering.status === 'PUBLISHED' ? 'Close admissions' : 'Publish'}</button></div></article>) : <p className="mt-3 text-sm text-stone-500">No YTTC offering yet. Create a course and batch, then publish an offering above.</p>}</section>
      <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">YTTC applications</h2><input aria-label="Search YTTC applications" placeholder="Search trainee, course or status" value={query} onChange={event => setQuery(event.target.value)} className={`${inputStyle} sm:w-72`} /></div>
        {applications.length ? applications.map(application => { const enrollment = enrollments.find(row => row.id === application.enrollmentId); const traineeProgress = progress.find(row => row.enrollmentId === application.enrollmentId); return <article key={application.id} id={`application-${application.id}`} className="mt-4 scroll-mt-32 break-words rounded-xl border p-4 dark:border-stone-700"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{application.fullName} · {application.offering.course.name}</h3><span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-800">{application.status.replaceAll('_', ' ')}</span></div><p className="mt-1 text-sm text-stone-500">{application.user.email} · {application.phone} · {application.offering.batch.name} · {application.offering.course.hours} hours</p><p className="mt-1 text-sm">Experience: {application.experience || 'Not provided'} · Emergency contact: {application.emergencyName} ({application.emergencyPhone})</p><p className="mt-1 text-sm">Quoted fee: {money(application.feeMinor)}</p>{application.reviewNote && <p className="mt-2 text-sm">Review: {application.reviewNote}</p>}
          <AdmissionDecision application={application} paidInvoices={data.paidInvoices} reload={load} />
          {application.status === 'CONFIRMED' && <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950"><p className="font-semibold">Trainee enrolled{enrollment ? ` · ${enrollment.status} · ${Math.round(enrollment.trainingMinutes / 60)} verified hours · ${enrollment.attendancePercent}% attendance` : ''}</p>{traineeProgress && <div className="mt-3 rounded-lg border border-emerald-200 bg-white p-3"><p className="font-semibold">Class attendance → academic progress</p><p className="mt-1">Completed classes: {traineeProgress.attendedClasses}/{traineeProgress.completedClasses} · Class hours: {(traineeProgress.classMinutes / 60).toFixed(1)}/{(traineeProgress.requiredMinutes / 60).toFixed(0)} · Attendance: {traineeProgress.classAttendance}%/{traineeProgress.requiredAttendance}%</p><p className="mt-1 text-xs text-stone-600">Academics record: {(traineeProgress.recordedMinutes / 60).toFixed(1)} hours · {traineeProgress.recordedAttendance}% attendance. Only finalized class attendance is counted.</p>{traineeProgress.hasClassEvidence && (traineeProgress.classMinutes !== traineeProgress.recordedMinutes || traineeProgress.classAttendance !== traineeProgress.recordedAttendance) && <button type="button" disabled={busy} className={`${secondaryStyle} mt-2`} onClick={() => { if ((traineeProgress.recordedMinutes || traineeProgress.recordedAttendance) && !window.confirm('Replace the verified academic hours and attendance with finalized class attendance?')) return; void update(`/institute/yttc/progress/${traineeProgress.enrollmentId}/sync`, 'POST', { replaceExisting: true }, 'YTTC progress synced from finalized classes.'); }}>Sync class progress</button>}<p className="mt-2 text-xs font-semibold">{traineeProgress.readyToCertify ? 'Certificate requirements met' : `Still needed: ${traineeProgress.pending.join(', ')}`}</p></div>}<div className="mt-2 flex flex-wrap gap-3"><Link href={institute('enrollments')} className="underline">Progress</Link><Link href={institute('assignments')} className="underline">Assignments</Link><Link href={institute('exams')} className="underline">Exams</Link><Link href={institute('practice')} className="underline">Teaching practice</Link><Link href={institute('certificates')} className="underline">Certificates</Link></div></div>}
        </article>; }) : <p className="mt-4 text-sm text-stone-500">No matching YTTC applications.</p>}
      </section>
    </>}
  </main>;
}
