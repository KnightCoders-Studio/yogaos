'use client';
import { Loader, Toast } from '@yogaos/ui';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AdmissionDecision } from '../../components/admission-decision';
import { useAuth } from '../../context/auth-context';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../../lib/institute-api';
import { YttcSyllabusPanel } from '../../components/yttc-syllabus-panel';
import { BatchPicker } from '../../components/batch-picker';
import { CoursePurchasesCard } from '../../components/course-purchases-card';

type Course = { id: string; name: string; kind: string; feeMinor: number };
type Batch = { id: string; name: string; category: string; startDate: string; endDate: string | null; branchId: string; branch: { name: string }; assignedTo?: string | null };
type Waiting = { id: string; courseId: string; courseName: string; studentName: string; branchId: string };
type Offering = {
  id: string; status: string; courseId: string; batchId: string; opensAt: string; closesAt: string;
  course: { name: string; kind: string; hours: number }; batch: { name: string; branchId: string; branch: { name: string } };
};
type Application = {
  id: string; status: string; fullName: string; phone: string; experience: string;
  emergencyName: string; emergencyPhone: string; feeMinor: number;
  studentId: string | null; enrollmentId: string | null; reviewNote: string | null;
  user: { email: string };
  offering: { courseId: string; course: { name: string; kind: string; hours: number }; batch: { name: string } };
  checkoutInvoice: { id: string; invoiceNumber: string; status: string; balanceDue: number | string } | null;
};
type Admissions = { courses: Course[]; batches: Batch[]; offerings: Offering[]; applications: Application[]; waiting: Waiting[] };
type Enrollment = { id: string; trainingMinutes: number; attendancePercent: number; status: string };
type YttcProgress = {
  enrollmentId: string; requiredMinutes: number; requiredAttendance: number;
  recordedMinutes: number; recordedAttendance: number; classMinutes: number;
  classAttendance: number; completedClasses: number; attendedClasses: number;
  hasClassEvidence: boolean;
  hasSyllabus: boolean; pending: string[]; readyToCertify: boolean;
};
type View = 'setup' | 'admissions' | 'training' | 'syllabus';

const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed';
const institute = (section: string, courseId?: string, enrollmentId?: string) => {
  const query = new URLSearchParams({ section });
  if (courseId) query.set('courseId', courseId);
  if (enrollmentId) query.set('enrollmentId', enrollmentId);
  return `/institute?${query}`;
};

export default function YttcManagement() {
  const { token, activeTenantId, memberships, isLoading } = useAuth();
  const slug = memberships.find(member => member.tenantId === activeTenantId)?.organizationSlug;
  const [data, setData] = useState<Admissions | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [progress, setProgress] = useState<YttcProgress[]>([]);
  const [view, setView] = useState<View>('admissions');
  const [showPublish, setShowPublish] = useState(false);
  const [openApplicationId, setOpenApplicationId] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [trainingError, setTrainingError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const initializedView = useRef(false);

  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    try {
      const result = await instituteRequest<Admissions>('/management/admissions', token, activeTenantId);
      setData(result);
      setError('');
      const [enrollmentResult, progressResult] = await Promise.allSettled([
        instituteRequest<Enrollment[]>('/institute/enrollments?page=1', token, activeTenantId),
        instituteRequest<YttcProgress[]>('/institute/yttc/progress', token, activeTenantId),
      ]);
      setEnrollments(enrollmentResult.status === 'fulfilled' ? enrollmentResult.value : []);
      setProgress(progressResult.status === 'fulfilled' ? progressResult.value : []);
      setTrainingError(progressResult.status === 'rejected' ? 'Training progress could not load. Refresh to retry.' : '');
    } catch (cause) {
      setData(null);
      setError(errorText(cause));
    }
  }, [token, activeTenantId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!data || initializedView.current) return;
    initializedView.current = true;
    const applicationId = window.location.hash.match(/^#application-(.+)$/)?.[1];
    if (new URLSearchParams(window.location.search).has('syllabus')) { setView('syllabus'); return; }
    const pickedBatch = new URLSearchParams(window.location.search).get('batch');
    if (pickedBatch) {
      setView('setup');
      const picked = data.batches.find(row => row.id === pickedBatch);
      if (picked?.assignedTo) setMessage(`${picked.name} is already assigned to ${picked.assignedTo}.`);
      else if (picked) { setBatchIds([picked.id]); setShowPublish(true); }
    } else if (applicationId) {
      setView('admissions');
      setOpenApplicationId(applicationId);
      if (data.applications.find(row => row.id === applicationId)?.status === 'REJECTED') setShowRejected(true);
    } else if (data.applications.some(row => row.offering.course.kind === 'YTTC' && ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED', 'APPROVED'].includes(row.status))) {
      setView('admissions');
    } else if (data.applications.some(row => row.offering.course.kind === 'YTTC' && row.status === 'CONFIRMED')) {
      setView('training');
    } else {
      setView('setup');
    }
  }, [data]);

  const offerings = useMemo(() => data?.offerings.filter(row => row.course.kind === 'YTTC') ?? [], [data]);
  const allApplications = useMemo(() => data?.applications.filter(row => row.offering.course.kind === 'YTTC') ?? [], [data]);
  const applications = useMemo(() => allApplications.filter(row => row.status !== 'CONFIRMED' && (showRejected || row.status !== 'REJECTED') && `${row.fullName} ${row.user.email} ${row.offering.course.name} ${row.status}`.toLowerCase().includes(query.toLowerCase())), [allApplications, query, showRejected]);
  const trainees = useMemo(() => allApplications.filter(row => row.status === 'CONFIRMED' && `${row.fullName} ${row.user.email} ${row.offering.course.name}`.toLowerCase().includes(query.toLowerCase())), [allApplications, query]);
  const pendingCount = allApplications.filter(row => ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED', 'APPROVED'].includes(row.status)).length;
  const confirmedCount = allApplications.filter(row => row.status === 'CONFIRMED').length;
  const hasCourse = data?.courses.some(course => course.kind === 'YTTC') ?? false;
  const yttcBatches = useMemo(() => data?.batches.filter(batch => batch.category === 'YTTC') ?? [], [data]);
  const hasBatch = yttcBatches.some(batch => !batch.assignedTo);
  // Trainees of a course with several batches in their branch: the studio chooses where they go.
  const waiting = useMemo(() => (data?.waiting ?? []).map(row => ({ ...row, choices: (data?.offerings ?? []).filter(o => o.status === 'PUBLISHED' && o.courseId === row.courseId && o.batch.branchId === row.branchId) })).filter(row => row.choices.length), [data]);

  const update = async (path: string, method: 'POST' | 'PATCH', body: unknown, success: string): Promise<boolean> => {
    if (!token || !activeTenantId) return false;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await instituteRequest(path, token, activeTenantId, method, body);
      setMessage(success);
      await load();
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const saved = await update('/management/admissions/offerings', 'POST', {
      courseId: fields.get('courseId'), batchIds, status: 'PUBLISHED',
    }, batchIds.length === 1 ? 'Batch assigned to the course.' : `${batchIds.length} batches assigned to the course.`);
    if (saved) { setShowPublish(false); setBatchIds([]); }
  };

  if (isLoading) return <p>Verifying session…</p>;
  if (!token || !activeTenantId) return <div className={cardStyle}>Sign in and select an institute. <Link href="/login" className="underline">Sign in</Link></div>;

  const views: { id: View; label: string; count: number; hint: string }[] = [
    { id: 'setup', label: '1 · Batches', count: offerings.length, hint: 'Publish training' },
    { id: 'admissions', label: '2 · Admissions', count: pendingCount, hint: 'Review and collect fees' },
    { id: 'syllabus', label: '3 · Syllabus & progress', count: progress.length, hint: 'Plan lessons, take attendance' },
    { id: 'training', label: '4 · Batch trainees', count: confirmedCount, hint: 'Track and certify' },
  ];

  return <main className="mx-auto max-w-6xl space-y-5 pb-10 [&_input]:min-w-0 [&_select]:min-w-0 [&_label]:min-w-0">
    <header className="rounded-2xl bg-emerald-950 p-5 text-white sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">Teacher training</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold sm:text-3xl">YTTC management</h1><p className="mt-1 text-sm text-emerald-100">Run your batch from admission to certificate in one place.</p></div>
        <button type="button" onClick={() => void load()} className="rounded-lg border border-emerald-300 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-900" disabled={busy}>Refresh</button>
      </div>
    </header>

    <CoursePurchasesCard hideWhenEmpty={false} />

    <nav aria-label="YTTC workflow" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {views.map(item => <button key={item.id} type="button" onClick={() => { setView(item.id); setQuery(''); setMessage(''); }} aria-current={view === item.id ? 'step' : undefined} className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors ${view === item.id ? 'border-emerald-600 bg-emerald-50 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100' : 'border-stone-200 bg-white hover:border-emerald-400 dark:border-stone-800 dark:bg-stone-900'}`}>
        <span><span className="block font-semibold">{item.label}</span><span className="block text-xs text-stone-500">{item.hint}</span></span>
        <span className="rounded-full bg-white px-2 py-1 text-xs font-bold text-emerald-800 dark:bg-stone-800 dark:text-emerald-200">{item.count}</span>
      </button>)}
    </nav>

    {error && <Toast variant="error">{error}</Toast>}
    {message && <Toast variant="success" onClose={() => setMessage('')}>{message}</Toast>}
    {!data ? error ? <p>YTTC data unavailable. Refresh to retry.</p> : <Loader page /> : <>
      {view === 'setup' && <section key="yttc-setup" className={`${cardStyle} space-y-5 animate-tab-enter`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold">YTTC batches</h2><p className="mt-1 text-sm text-stone-500">Assign one or more YTTC batches to a course. No dates needed.</p></div><button type="button" onClick={() => setShowPublish(value => !value)} className={buttonStyle}>{showPublish ? 'Close form' : '+ Assign batches to course'}</button></div>
        {(showPublish || !offerings.length) && (!hasCourse || !hasBatch) && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Before assigning: {!hasCourse && <><Link className="font-semibold underline" href={institute('courses')}>open a YTTC course for admissions</Link> (create one, or edit a draft course and set its Admission status to OPEN)</>}{!hasCourse && !hasBatch ? ' and ' : ''}{!hasBatch && <Link className="font-semibold underline" href="/classes/new?category=YTTC">{yttcBatches.length ? 'create a new YTTC batch (the current ones are already assigned)' : 'create a YTTC batch'}</Link>}.</div>}
        {showPublish && <form onSubmit={event => void publish(event)} className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 sm:grid-cols-2 dark:border-emerald-900 dark:bg-emerald-950/20">
          <label className="text-sm font-medium">YTTC course<select name="courseId" className={`${inputStyle} mt-1`} required><option value="">Select course</option>{data.courses.filter(course => course.kind === 'YTTC').map(course => <option key={course.id} value={course.id}>{course.name} · {money(course.feeMinor)}</option>)}</select></label>
          <div className="sm:col-span-2"><BatchPicker label="YTTC batches" batches={yttcBatches} value={batchIds} onChange={setBatchIds} empty="No YTTC batch yet." /></div>
          <button type="submit" className={`${buttonStyle} sm:col-span-2 sm:justify-self-start`} disabled={busy || !hasCourse || !batchIds.length}>{batchIds.length > 1 ? `Assign ${batchIds.length} batches` : 'Assign batch'}</button>
        </form>}
        {waiting.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30">
          <h3 className="font-semibold text-amber-950 dark:text-amber-100">Choose a batch for these trainees</h3>
          <div className="mt-2 space-y-2">{waiting.map(row => <label key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0"><span className="block font-medium">{row.studentName}</span><span className="block text-xs text-stone-600 dark:text-stone-400">{row.courseName}</span></span>
            <select value="" disabled={busy} className={`${inputStyle} sm:w-64`} onChange={event => void update(`/management/admissions/enrollments/${row.id}/batch`, 'PATCH', { batchId: event.target.value }, `${row.studentName} added to the batch.`)}><option value="">Select batch</option>{row.choices.map(o => <option key={o.batchId} value={o.batchId}>{o.batch.name}</option>)}</select></label>)}</div>
        </div>}
        {offerings.length ? <div className="divide-y divide-stone-200 dark:divide-stone-800">{offerings.map(offering => <article key={offering.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><h3 className="font-semibold">{offering.course.name} · {offering.batch.name}</h3><p className="text-xs text-stone-500">{offering.batch.branch.name} · {offering.course.hours} hours · {offering.status === 'PUBLISHED' ? 'Admissions open' : offering.status === 'DRAFT' ? 'Draft' : 'Admissions closed'}</p></div><div className="flex flex-wrap gap-2">{offering.status === 'PUBLISHED' && slug && <a href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/site/${slug}/apply/course/${offering.id}`} target="_blank" rel="noreferrer" className={secondaryStyle}>Application link ↗</a>}<button type="button" disabled={busy} className={secondaryStyle} onClick={() => void update(`/management/admissions/offerings/${offering.id}`, 'PATCH', { status: offering.status === 'PUBLISHED' ? 'CLOSED' : 'PUBLISHED' }, 'Offering status updated.')}>{offering.status === 'PUBLISHED' ? 'Close admissions' : 'Publish'}</button></div></article>)}</div> : <p className="text-sm text-stone-500">No batch assigned to a course yet.</p>}
      </section>}

      {view === 'admissions' && <section key="yttc-admissions" className={`${cardStyle} space-y-4 animate-tab-enter`}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Applications</h2><p className="mt-1 text-sm text-stone-500">Open one applicant to review, invoice and confirm enrollment.</p></div><input aria-label="Search YTTC applications" placeholder="Search applicants" value={query} onChange={event => setQuery(event.target.value)} className={`${inputStyle} sm:w-64`} /></div>
        {allApplications.some(row => row.status === 'REJECTED') && <button type="button" className="text-sm font-medium text-emerald-700 underline" onClick={() => setShowRejected(value => !value)}>{showRejected ? 'Hide rejected applications' : 'Show rejected applications'}</button>}
        {applications.length ? <div className="space-y-2">{applications.map(application => <article key={application.id} id={`application-${application.id}`} className="scroll-mt-32 rounded-xl border border-stone-200 dark:border-stone-800">
          <button type="button" aria-expanded={openApplicationId === application.id} onClick={() => setOpenApplicationId(openApplicationId === application.id ? null : application.id)} className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left"><span><span className="block font-semibold">{application.fullName}</span><span className="block text-xs text-stone-500">{application.offering.course.name} · {application.offering.batch.name}</span></span><span className="flex items-center gap-2"><span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-medium text-stone-700">{application.status.replaceAll('_', ' ')}</span><span aria-hidden="true">{openApplicationId === application.id ? '−' : '+'}</span></span></button>
          {openApplicationId === application.id && <div className="border-t border-stone-200 p-4 text-sm dark:border-stone-800"><p><a className="font-medium text-emerald-700 underline" href={`mailto:${application.user.email}`}>{application.user.email}</a> · <a className="font-medium text-emerald-700 underline" href={`tel:${application.phone.replace(/[^+\d]/g, '')}`}>{application.phone}</a></p><p className="mt-1 text-stone-500">Experience: {application.experience || 'Not provided'} · Emergency: {application.emergencyName} ({application.emergencyPhone})</p><p className="mt-1">Course fee: {money(application.feeMinor)}</p>{application.reviewNote && <p className="mt-2">Review: {application.reviewNote}</p>}<AdmissionDecision application={application} reload={load} compact onDone={action => {
            const done: Record<string, string> = { APPROVE: `${application.fullName} approved. Generate the training invoice next.`, REVIEW: `${application.fullName} marked in review.`, WAITLIST: `${application.fullName} waitlisted.`, REJECT: `${application.fullName}'s application rejected.`, CONFIRM: `${application.fullName} enrolled. Track their progress under Trainees.` };
            setError('');
            setMessage(done[action] ?? 'Application updated.');
            if (action === 'CONFIRM') { setOpenApplicationId(null); setQuery(''); setView('training'); }
          }} /></div>}
        </article>)}</div> : <p className="py-6 text-center text-sm text-stone-500">No matching applications. Confirmed trainees are under Trainees.</p>}
      </section>}

      {view === 'syllabus' && <YttcSyllabusPanel token={token} tenantId={activeTenantId} />}

      {view === 'training' && <section key="yttc-training" className={`${cardStyle} space-y-4 animate-tab-enter`}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Trainees & certification</h2><p className="mt-1 text-sm text-stone-500">Class attendance feeds progress; finish assessments before issuing a certificate.</p></div><input aria-label="Search YTTC trainees" placeholder="Search trainees" value={query} onChange={event => setQuery(event.target.value)} className={`${inputStyle} sm:w-64`} /></div>
        {trainingError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{trainingError}</p>}
        {trainees.length ? <div className="space-y-3">{trainees.map(application => {
          const enrollment = enrollments.find(row => row.id === application.enrollmentId);
          const traineeProgress = progress.find(row => row.enrollmentId === application.enrollmentId);
          const needsSync = !traineeProgress?.hasSyllabus && traineeProgress?.hasClassEvidence && (traineeProgress.classMinutes !== traineeProgress.recordedMinutes || traineeProgress.classAttendance !== traineeProgress.recordedAttendance);
          return <article key={application.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-800"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{application.fullName}</h3><p className="text-xs text-stone-500">{application.offering.course.name} · {application.offering.batch.name}</p></div><span className={`rounded-full px-2 py-1 text-xs font-semibold ${traineeProgress?.readyToCertify ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{traineeProgress?.readyToCertify ? 'Ready to certify' : 'In training'}</span></div>
            <p className="mt-3 text-sm">{enrollment ? `${Math.round(enrollment.trainingMinutes / 60)} training hours · ${enrollment.attendancePercent}% attendance` : 'Academic enrollment pending'}{traineeProgress && !traineeProgress.readyToCertify ? ` · Still needed: ${traineeProgress.pending.join(', ')}` : ''}</p>
            {traineeProgress && traineeProgress.requiredMinutes > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                <div className="h-full rounded-full bg-emerald-600 transition-all duration-300" style={{ width: `${Math.min(100, Math.round((traineeProgress.recordedMinutes / traineeProgress.requiredMinutes) * 100))}%` }} />
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">{needsSync && traineeProgress && <button type="button" disabled={busy} className={buttonStyle} onClick={() => { if ((traineeProgress.recordedMinutes || traineeProgress.recordedAttendance) && !window.confirm('Replace the verified academic hours and attendance with finalized class attendance?')) return; void update(`/institute/yttc/progress/${traineeProgress.enrollmentId}/sync`, 'POST', { replaceExisting: true }, 'YTTC progress synced from finalized classes.'); }}>Sync class progress</button>}<Link href={institute('enrollments', application.offering.courseId, application.enrollmentId ?? undefined)} className={secondaryStyle}>Open academic record</Link></div>
            {traineeProgress && <details className="mt-3 text-xs text-stone-600"><summary className="cursor-pointer font-medium">Class attendance details</summary><p className="mt-2">Finalized classes: {traineeProgress.attendedClasses}/{traineeProgress.completedClasses} · Class hours: {(traineeProgress.classMinutes / 60).toFixed(1)}/{(traineeProgress.requiredMinutes / 60).toFixed(0)} · Class attendance: {traineeProgress.classAttendance}%/{traineeProgress.requiredAttendance}%</p><p className="mt-1">Academic record: {(traineeProgress.recordedMinutes / 60).toFixed(1)} hours · {traineeProgress.recordedAttendance}% attendance.</p></details>}
          </article>;
        })}</div> : <p className="py-6 text-center text-sm text-stone-500">No trainees from batch applications yet. Trainees who bought a course are under Syllabus & progress.</p>}
        <Link href={institute('courses')} className={`${secondaryStyle} w-full justify-between`}>Open Academics workspace <span aria-hidden="true">→</span></Link>
      </section>}
    </>}
  </main>;
}
