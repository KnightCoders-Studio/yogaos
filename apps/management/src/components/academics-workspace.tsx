'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { InstituteField, InstituteResource } from '@yogaos/contracts';
import Link from 'next/link';
import { buttonStyle, cardStyle, exportCsv, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Key = 'categories' | 'courses' | 'enrollments' | 'assignments' | 'submissions' | 'exams' | 'results' | 'practice' | 'certificates';
type View = 'course' | 'trainees' | 'assessments' | 'certificates';
type Row = Record<string, any> & { id: string };
type Enrollment = Row & { courseId: string; studentId: string; studentName: string; batchName: string | null; trainingMinutes: number; attendancePercent: number; status: string; invoiceId?: string | null; invoiceNumber?: string | null; invoiceStatus?: string | null };
type TrainingInvoice = { id: string; invoiceNumber: string; status: string; totalAmount: number; balanceDue: number };
type WorkspaceData = {
  categories: Row[]; courses: Row[]; course: Row | null; enrollments: Enrollment[];
  assignments: Row[]; submissions: Row[]; exams: Row[]; results: Row[];
  practice: Row[]; certificates: Row[]; canBill: boolean;
};
type Resource = InstituteResource & { key: string };
type FormState = { key: Key; id: string | null; draft: Record<string, string>; locked: string[] };
const keys: Key[] = ['categories', 'courses', 'enrollments', 'assignments', 'submissions', 'exams', 'results', 'practice', 'certificates'];
const blank: WorkspaceData = { categories: [], courses: [], course: null, enrollments: [], assignments: [], submissions: [], exams: [], results: [], practice: [], certificates: [], canBill: false };
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Could not complete the action';
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const today = () => new Date().toLocaleDateString('en-CA');
const viewFor = (section: string): View => section === 'certificates' ? 'certificates' : section === 'assignments' || section === 'exams' ? 'assessments' : section === 'categories' || section === 'courses' ? 'course' : 'trainees';

function certificatePending(enrollment: Enrollment, data: WorkspaceData) {
  const course = data.course;
  if (!course) return ['Select a course'];
  const pending: string[] = [];
  if (enrollment.status !== 'COMPLETED') pending.push('Mark training completed');
  if (enrollment.trainingMinutes < course.hours * 60) pending.push(`${course.hours - Math.floor(enrollment.trainingMinutes / 60)} training hours`);
  if (enrollment.attendancePercent < course.requiredAttendance) pending.push(`${course.requiredAttendance}% attendance`);
  if (course.kind === 'YTTC') {
    if (!data.exams.some(exam => exam.kind === 'THEORY')) pending.push('Theory exam');
    if (!data.exams.some(exam => exam.kind === 'PRACTICAL')) pending.push('Practical exam');
    if (!data.practice.some(row => row.enrollmentId === enrollment.id && row.status === 'APPROVED')) pending.push('Approved teaching practice');
  }
  for (const exam of data.exams) if (!data.results.some(row => row.enrollmentId === enrollment.id && row.examId === exam.id && row.score >= course.passPercent)) pending.push(`${exam.title} result`);
  for (const assignment of data.assignments) if (!data.submissions.some(row => row.enrollmentId === enrollment.id && row.assignmentId === assignment.id && row.status === 'PASSED' && row.score >= course.passPercent)) pending.push(`${assignment.title} submission`);
  return pending;
}

export function AcademicsWorkspace({ token, tenant, initialSection, resources }: { token: string; tenant: string; initialSection: string; resources: Resource[] }) {
  const [view, setView] = useState<View>(viewFor(initialSection));
  const [courseId, setCourseId] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('courseId') ?? '');
  const [enrollmentId, setEnrollmentId] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('enrollmentId') ?? '');
  const [data, setData] = useState<WorkspaceData>(blank);
  const [form, setForm] = useState<FormState | null>(null);
  const [refOptions, setRefOptions] = useState<Record<string, { id: string; label: string }[]>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{ key: Key; id: string } | null>(null);
  const [trainingInvoices, setTrainingInvoices] = useState<TrainingInvoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const trainingRequestId = useRef(0);
  const can = (key: Key) => resources.some(resource => resource.key === key);
  const spec = (key: Key) => resources.find(resource => resource.key === key);

  const load = useCallback(async (targetCourseId = courseId) => {
    setLoading(true);
    try {
      const result = await instituteRequest<WorkspaceData>(`/institute/academics/workspace${targetCourseId ? `?courseId=${encodeURIComponent(targetCourseId)}` : ''}`, token, tenant);
      setData(result);
      setError('');
      if (!targetCourseId && result.courses.length) {
        const first = result.courses.find(row => row.kind === 'YTTC') ?? result.courses[0]!;
        setCourseId(first.id);
      }
      if (targetCourseId) setEnrollmentId(current => current && result.enrollments.some(row => row.id === current) ? current : result.enrollments[0]?.id ?? '');
    } catch (caught) { setError(errorText(caught)); }
    finally { setLoading(false); }
  }, [courseId, token, tenant]);
  useEffect(() => { void load(); }, [load]);

  const newTraineeStudentId = form?.key === 'enrollments' && !form.id ? form.draft.studentId : '';
  const refreshTrainingInvoices = useCallback(async (studentId: string) => {
    const requestId = ++trainingRequestId.current;
    if (!courseId || !studentId) { setTrainingInvoices([]); setInvoicesLoading(false); return; }
    setTrainingInvoices([]);
    setInvoicesLoading(true);
    try {
      const invoices = await instituteRequest<TrainingInvoice[]>(`/institute/academics/training-invoices?courseId=${encodeURIComponent(courseId)}&studentId=${encodeURIComponent(studentId)}`, token, tenant);
      if (requestId === trainingRequestId.current) setTrainingInvoices(invoices);
    } catch (caught) { if (requestId === trainingRequestId.current) { setError(errorText(caught)); setTrainingInvoices([]); } }
    finally { if (requestId === trainingRequestId.current) setInvoicesLoading(false); }
  }, [courseId, token, tenant]);
  useEffect(() => { void refreshTrainingInvoices(newTraineeStudentId); }, [newTraineeStudentId, refreshTrainingInvoices]);

  const selectedEnrollment = data.enrollments.find(row => row.id === enrollmentId) ?? null;
  const visibleEnrollments = useMemo(() => data.enrollments.filter(row => `${row.studentName} ${row.status} ${row.batchName ?? ''}`.toLowerCase().includes(search.toLowerCase())), [data.enrollments, search]);

  function choices(field: InstituteField): { id: string; label: string }[] {
    if (field.ref === 'categories') return data.categories.map(row => ({ id: row.id, label: row.name }));
    if (field.ref === 'courses') return data.courses.map(row => ({ id: row.id, label: row.name }));
    if (field.ref === 'enrollments') return data.enrollments.map(row => ({ id: row.id, label: `${row.studentName} · ${row.status}` }));
    if (field.ref === 'assignments') return data.assignments.map(row => ({ id: row.id, label: row.title }));
    if (field.ref === 'exams') return data.exams.map(row => ({ id: row.id, label: `${row.title} · ${row.kind}` }));
    return refOptions[field.key] ?? [];
  }

  async function openForm(key: Key, row?: Row, preset: Record<string, string> = {}) {
    const resource = spec(key);
    if (!resource) return;
    setError(''); setMessage(''); setPendingDelete(null);
    const draft = Object.fromEntries(resource.fields.map(field => {
      const value = row?.[field.key];
      return [field.key, value == null ? field.type === 'date' ? today() : field.type === 'int' ? String(field.min ?? 0) : field.type === 'select' ? field.options?.[0] ?? '' : '' : field.key === 'feeMinor' ? String(Number(value) / 100) : String(value)];
    }));
    if (!row) Object.assign(draft, {
      ...(key === 'courses' ? { kind: 'YTTC', hours: '200', durationDays: '30', capacity: '20', requiredAttendance: '75', passPercent: '60', feeMinor: '0', status: 'OPEN' } : {}),
      ...(key === 'enrollments' ? { trainingMinutes: '0', attendancePercent: '0', status: 'ACTIVE' } : {}),
      ...(key === 'submissions' ? { score: '0', status: 'SUBMITTED' } : {}),
      ...(key === 'practice' ? { minutes: '60', status: 'PENDING' } : {}),
      ...preset,
    });
    const locked = row ? [...resource.immutable] : Object.keys(preset);
    if (row && key === 'enrollments') locked.push('invoiceId');
    setForm({ key, id: row?.id ?? null, draft, locked });
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    const external = resource.fields.filter(field => field.ref && !(key === 'enrollments' && field.key === 'invoiceId') && !['categories', 'courses', 'enrollments', 'assignments', 'exams'].includes(field.ref));
    if (external.length) {
      try {
        const loaded = await Promise.all(external.map(async field => [field.key, await instituteRequest<{ id: string; label: string }[]>(`/institute/${key}/options/${field.key}`, token, tenant)] as const));
        setRefOptions(Object.fromEntries(loaded));
      } catch (caught) { setError(errorText(caught)); }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const resource = spec(form.key);
    if (!resource) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const paidTrainingInvoice = trainingInvoices.find(row => row.id === form.draft.invoiceId && row.status === 'PAID' && row.balanceDue === 0) ?? trainingInvoices.find(row => row.status === 'PAID' && row.balanceDue === 0);
      if (form.key === 'enrollments' && !form.id && data.course?.feeMinor > 0 && (!data.canBill || !paidTrainingInvoice)) throw new Error('Record payment on the training invoice before enrolling this student.');
      const body = Object.fromEntries(resource.fields.map(field => {
        const raw = form.draft[field.key] ?? '';
        return [field.key, form.key === 'enrollments' && !form.id && field.key === 'invoiceId' ? paidTrainingInvoice?.id ?? null : raw === '' ? null : field.key === 'feeMinor' ? Math.round(Number(raw) * 100) : field.type === 'int' ? Number(raw) : raw];
      }));
      const saved = await instituteRequest<Row>(`/institute/${form.key}${form.id ? `/${form.id}` : ''}`, token, tenant, form.id ? 'PATCH' : 'POST', body);
      setForm(null);
      setMessage(form.key === 'certificates' ? 'Certificate generated. Open it below to download the PDF.' : `${resource.label} ${form.id ? 'updated' : 'saved'}.`);
      if (form.key === 'certificates') setView('certificates');
      if (form.key === 'courses' && !form.id) setCourseId(saved.id);
      else if (form.key === 'enrollments' && !form.id) { setEnrollmentId(saved.id); await load(courseId); }
      else await load(courseId);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  async function createTrainingInvoice() {
    if (!courseId || !newTraineeStudentId) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await instituteRequest(`/institute/academics/courses/${courseId}/invoices`, token, tenant, 'POST', { studentId: newTraineeStudentId });
      setMessage('Training invoice created. Record payment in Billing, then return to enroll the trainee.');
      await refreshTrainingInvoices(newTraineeStudentId);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!pendingDelete) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await instituteRequest(`/institute/${pendingDelete.key}/${pendingDelete.id}`, token, tenant, 'DELETE');
      setMessage('Record deleted.');
      const deletedCourse = pendingDelete.key === 'courses';
      setPendingDelete(null);
      if (deletedCourse) { setCourseId(''); setEnrollmentId(''); await load(''); }
      else await load(courseId);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }

  const resourceRows = (key: Key): Row[] => key === 'courses' ? data.courses : key === 'categories' ? data.categories : data[key];
  const action = (key: Key, label: string, row?: Row, preset: Record<string, string> = {}) => can(key) && <button type="button" className={secondaryStyle} onClick={() => void openForm(key, row, preset)}>{label}</button>;
  const deleteAction = (key: Key, row: Row) => can(key) && !['enrollments', 'submissions', 'results', 'practice', 'certificates'].includes(key) && <button type="button" className="text-xs font-medium text-rose-700 underline" onClick={() => setPendingDelete({ key, id: row.id })}>Delete</button>;
  const courseBasics = ['name', 'categoryId', 'kind', 'hours', 'feeMinor', 'syllabus', 'status'];
  const formFields = form ? spec(form.key)?.fields ?? [] : [];
  const primaryFields = form?.key === 'courses' ? formFields.filter(field => courseBasics.includes(field.key)) : formFields;
  const extraFields = form?.key === 'courses' ? formFields.filter(field => !courseBasics.includes(field.key)) : [];
  const newEnrollment = form?.key === 'enrollments' && !form.id;
  const paidTrainingInvoice = trainingInvoices.find(row => row.id === form?.draft.invoiceId && row.status === 'PAID' && row.balanceDue === 0) ?? trainingInvoices.find(row => row.status === 'PAID' && row.balanceDue === 0);
  const pendingTrainingInvoice = trainingInvoices.find(row => row.status !== 'PAID' || row.balanceDue > 0);
  const renderField = (field: InstituteField) => {
    if (!form || form.locked.includes(field.key) || (form.key === 'enrollments' && (field.key === 'invoiceId' || (!form.id && ['trainingMinutes', 'attendancePercent', 'status'].includes(field.key))))) return null;
    const value = form.draft[field.key] ?? '';
    const change = (next: string) => { if (form.key === 'enrollments' && field.key === 'studentId') setTrainingInvoices([]); setForm(current => current && { ...current, draft: { ...current.draft, [field.key]: next, ...(field.key === 'studentId' ? { invoiceId: '' } : {}) } }); };
    const label = field.key === 'feeMinor' ? 'Course fee (₹)' : field.label;
    return <label key={field.key} className={`text-sm font-medium ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}><span className="mb-1 block">{label}{field.required ? ' *' : ''}</span>{field.ref || field.type === 'select' ? <select className={inputStyle} required={field.required} value={value} disabled={busy} onChange={event => change(event.target.value)}><option value="">Select…</option>{field.ref ? choices(field).map(item => <option key={item.id} value={item.id}>{item.label}</option>) : field.options?.map(option => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}</select> : field.type === 'textarea' ? <textarea className={inputStyle} rows={3} required={field.required} value={value} disabled={busy} maxLength={20000} onChange={event => change(event.target.value)} /> : <input className={inputStyle} type={field.type === 'int' || field.key === 'feeMinor' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'} required={field.required} value={value} disabled={busy} min={field.key === 'feeMinor' ? 0 : field.min} max={field.key === 'feeMinor' ? (field.max ?? 100000000) / 100 : field.max} step={field.key === 'feeMinor' ? 0.01 : field.type === 'int' ? 1 : undefined} onChange={event => change(event.target.value)} />}</label>;
  };

  return <div className="space-y-5">
    <header className="rounded-2xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-5 text-white sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">One course workspace</p>
      <h2 className="mt-2 text-2xl font-bold sm:text-3xl">Academics</h2>
      <p className="mt-1 text-sm text-emerald-100">Choose a course once. Manage trainees, assessment and certificates here.</p>
    </header>
    <section className={cardStyle}>
      <div className="flex flex-wrap items-end gap-3"><label className="min-w-52 flex-1 text-sm font-medium">Course<select className={`${inputStyle} mt-1`} value={courseId} onChange={event => { setCourseId(event.target.value); setEnrollmentId(''); setForm(null); }}><option value="">Select course</option>{data.courses.map(row => <option key={row.id} value={row.id}>{row.name} · {row.kind}</option>)}</select></label>{action('courses', '+ New course')}{action('categories', '+ Category')}</div>
      {data.course && <p className="mt-3 text-xs text-stone-500">{data.course.kind} · {data.course.hours} hours · {money(data.course.feeMinor)} · {data.course.status}</p>}
    </section>
    <nav role="tablist" aria-label="Academic workflow" className="grid grid-cols-2 gap-2 sm:grid-cols-4">{([['course', 'Course setup'], ['trainees', 'Trainees'], ['assessments', 'Assessments'], ...(can('certificates') ? [['certificates', 'Certificates']] : [])] as [View, string][]).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => { setView(key); setForm(null); setSearch(''); }} className={view === key ? buttonStyle : secondaryStyle}>{label}</button>)}</nav>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    {pendingDelete && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"><span>Delete this record?</span><button type="button" disabled={busy} className={buttonStyle} onClick={() => void remove()}>Delete</button><button type="button" className={secondaryStyle} onClick={() => setPendingDelete(null)}>Cancel</button></div>}
    {form && <form ref={formRef} onSubmit={event => void save(event)} className={cardStyle}>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold uppercase text-emerald-700">{form.id ? 'Edit record' : 'New record'}</p><h3 className="text-lg font-bold">{spec(form.key)?.label}</h3></div><button type="button" className={secondaryStyle} onClick={() => setForm(null)}>Close</button></div>
      {(form.draft.courseId || form.draft.enrollmentId) && <p className="mt-2 text-sm text-stone-500">Course: {data.courses.find(row => row.id === (form.draft.courseId || data.course?.id))?.name ?? 'Selected course'}{form.draft.enrollmentId ? ` · Trainee: ${data.enrollments.find(row => row.id === form.draft.enrollmentId)?.studentName ?? 'Selected trainee'}` : ''}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">{primaryFields.map(renderField)}</div>
      {extraFields.length > 0 && <details className="mt-4 rounded-lg border border-stone-200 p-3 dark:border-stone-700"><summary className="cursor-pointer text-sm font-semibold">More course settings</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{extraFields.map(renderField)}</div></details>}
      {newEnrollment && <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/20"><h4 className="font-semibold">Training payment</h4><p className="mt-1">Course fee: {money(Number(data.course?.feeMinor ?? 0))}</p>
        {!newTraineeStudentId ? <p className="mt-2 text-stone-500">Select a student to continue.</p> : Number(data.course?.feeMinor ?? 0) === 0 ? <p className="mt-2 text-emerald-700">Free course — no invoice or payment needed.</p> : invoicesLoading ? <p className="mt-2 text-stone-500">Checking training invoices…</p> : paidTrainingInvoice ? <div className="mt-2 space-y-2"><p className="font-medium text-emerald-700">Training invoice paid. This trainee can now be enrolled.</p><label className="block font-medium">Paid training invoice<select className={`${inputStyle} mt-1`} value={form.draft.invoiceId || paidTrainingInvoice.id} onChange={event => setForm(current => current && { ...current, draft: { ...current.draft, invoiceId: event.target.value } })}>{trainingInvoices.filter(row => row.status === 'PAID' && row.balanceDue === 0).map(row => <option key={row.id} value={row.id}>{row.invoiceNumber} · {money(Math.round(row.totalAmount * 100))}</option>)}</select></label>{!data.canBill && <p className="text-amber-700">A billing manager must confirm this paid enrollment.</p>}</div> : pendingTrainingInvoice ? <div className="mt-2 space-y-2"><p>Invoice <Link href={`/billing/invoices/${pendingTrainingInvoice.id}`} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 underline">{pendingTrainingInvoice.invoiceNumber}</Link> is {pendingTrainingInvoice.status.replaceAll('_', ' ')}. Record payment there first.</p><button type="button" className={secondaryStyle} onClick={() => void refreshTrainingInvoices(newTraineeStudentId)}>Refresh payment status</button></div> : data.canBill ? <button type="button" disabled={busy} className={`${secondaryStyle} mt-2`} onClick={() => void createTrainingInvoice()}>{busy ? 'Creating…' : 'Generate training invoice'}</button> : <p className="mt-2 text-amber-700">Ask an owner with billing access to generate the training invoice.</p>}
      </div>}
      <button type="submit" disabled={busy || (newEnrollment && Number(data.course?.feeMinor ?? 0) > 0 && (!data.canBill || !paidTrainingInvoice || invoicesLoading))} className={`${buttonStyle} mt-4`}>{busy ? 'Saving…' : newEnrollment ? 'Enroll trainee' : 'Save'}</button>
    </form>}

    {view === 'course' && <section className={`${cardStyle} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold">Course setup</h3>{data.course && <div className="flex items-center gap-2">{action('courses', 'Edit course', data.course)}{deleteAction('courses', data.course)}</div>}</div>
      {data.course ? <div className="grid gap-3 text-sm sm:grid-cols-3"><div><span className="text-stone-500">Duration</span><strong className="block">{data.course.hours} hours · {data.course.durationDays} days</strong></div><div><span className="text-stone-500">Completion rules</span><strong className="block">{data.course.requiredAttendance}% attendance · {data.course.passPercent}% exam</strong></div><div><span className="text-stone-500">Capacity</span><strong className="block">{data.course.capacity} trainees</strong></div><div className="sm:col-span-3"><span className="text-stone-500">Syllabus</span><p className="mt-1 whitespace-pre-wrap">{data.course.syllabus}</p></div>{data.course.materialUrl && <a className="font-medium text-emerald-700 underline" href={data.course.materialUrl} target="_blank" rel="noreferrer">Study material ↗</a>}{data.course.imageUrl && <a className="font-medium text-emerald-700 underline" href={data.course.imageUrl} target="_blank" rel="noreferrer">Course image ↗</a>}</div> : <p className="text-sm text-stone-500">Create a course to start managing academics.</p>}
      <details className="rounded-xl border border-stone-200 p-3 dark:border-stone-700"><summary className="cursor-pointer font-semibold">Category master ({data.categories.length})</summary><div className="mt-3 space-y-2">{data.categories.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm"><span>{row.name}{row.description ? ` · ${row.description}` : ''}</span><span className="flex gap-2">{action('categories', 'Edit', row)}{deleteAction('categories', row)}</span></div>)}{action('categories', '+ Add category')}</div></details>
    </section>}

    {view === 'assessments' && <section className="grid gap-4 lg:grid-cols-2">
      {(['assignments', 'exams'] as Key[]).filter(can).map(key => <div key={key} className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">{key === 'assignments' ? 'Assignments' : 'Theory & practical exams'}</h3><p className="text-xs text-stone-500">{resourceRows(key).length} records for this course</p></div>{data.course && action(key, key === 'assignments' ? '+ Assignment' : '+ Exam', undefined, { courseId: courseId })}</div><div className="mt-4 space-y-2">{resourceRows(key).length ? resourceRows(key).map(row => <article key={row.id} className="rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><strong>{row.title}</strong><p className="text-xs text-stone-500">{key === 'exams' ? `${row.kind} · ${row.examDate}` : `Due ${row.dueDate}`}</p>{key === 'assignments' && <p className="mt-1 line-clamp-2 text-xs">{row.instructions}</p>}<div className="mt-2 flex gap-2">{action(key, 'Edit', row)}{deleteAction(key, row)}</div></article>) : <p className="text-sm text-stone-500">No {key} yet.</p>}</div></div>)}
    </section>}

    {view === 'certificates' && can('certificates') && <section className={cardStyle}>
      <div><h3 className="text-lg font-bold">Certificates</h3><p className="mt-1 text-sm text-stone-500">Choose a trainee, complete the checklist, then generate the certificate. The certificate page has the PDF download button.</p></div>
      <div className="mt-4 space-y-3">{data.enrollments.length ? data.enrollments.map(enrollment => {
        const certificate = data.certificates.find(row => row.enrollmentId === enrollment.id);
        const pending = certificatePending(enrollment, data);
        return <article key={enrollment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-4 dark:border-stone-700">
          <div className="min-w-0"><h4 className="font-semibold">{enrollment.studentName}</h4><p className="text-xs text-stone-500">{enrollment.status} · {Math.floor(enrollment.trainingMinutes / 60)}/{data.course?.hours ?? 0} hours · {enrollment.attendancePercent}% attendance</p>{!certificate && <p className={`mt-2 text-xs ${pending.length ? 'text-amber-700' : 'font-semibold text-emerald-700'}`}>{pending.length ? `Still needed: ${pending.join(', ')}` : 'Ready to generate'}</p>}{certificate && <p className="mt-2 text-xs font-semibold text-emerald-700">Issued · {certificate.completionDate} · {certificate.signatureName}</p>}</div>
          {certificate ? <Link className={secondaryStyle} href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/certificate/${certificate.number}`} target="_blank" rel="noreferrer">View / download PDF ↗</Link> : pending.length === 0 ? action('certificates', 'Generate certificate', undefined, { enrollmentId: enrollment.id }) : <button type="button" disabled className={`${secondaryStyle} opacity-50`}>Complete requirements first</button>}
        </article>;
      }) : <p className="text-sm text-stone-500">No trainees enrolled in this course yet.</p>}</div>
    </section>}

    {view === 'trainees' && <section className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold">Trainees ({data.enrollments.length})</h3>{data.course && action('enrollments', '+ Enroll', undefined, { courseId })}</div><input className={`${inputStyle} mt-3`} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Find trainee" aria-label="Find trainee" /><div className="mt-3 max-h-[32rem] space-y-2 overflow-y-auto">{visibleEnrollments.length ? visibleEnrollments.map(row => <button key={row.id} type="button" onClick={() => { setEnrollmentId(row.id); setForm(null); }} className={`block w-full rounded-lg border p-3 text-left text-sm ${row.id === enrollmentId ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950' : 'border-stone-200 dark:border-stone-700'}`}><strong>{row.studentName}</strong><span className="block text-xs text-stone-500">{row.status} · {row.batchName ?? 'No batch'}</span></button>) : <p className="text-sm text-stone-500">{loading ? 'Loading…' : 'No trainees for this course.'}</p>}</div></div>
      <div className={`${cardStyle} min-w-0`}>{selectedEnrollment ? <TraineeDetail enrollment={selectedEnrollment} data={data} can={can} action={action} /> : <div className="py-8 text-center text-sm text-stone-500">Select a trainee to see progress, submissions, exams, practice and certificate.</div>}</div>
    </section>}

    <details className={cardStyle}><summary className="cursor-pointer text-sm font-semibold">Export academic records</summary><div className="mt-3 flex flex-wrap gap-2">{keys.filter(can).map(key => <button type="button" key={key} className={secondaryStyle} onClick={() => exportCsv(`academics-${key}`, spec(key)?.fields.map(field => field.key) ?? [], resourceRows(key))}>{spec(key)?.label} CSV</button>)}</div></details>
  </div>;
}

function TraineeDetail({ enrollment, data, can, action }: { enrollment: Enrollment; data: WorkspaceData; can: (key: Key) => boolean; action: (key: Key, label: string, row?: Row, preset?: Record<string, string>) => React.ReactNode }) {
  const submissions = data.submissions.filter(row => row.enrollmentId === enrollment.id);
  const results = data.results.filter(row => row.enrollmentId === enrollment.id);
  const practice = data.practice.filter(row => row.enrollmentId === enrollment.id);
  const certificate = data.certificates.find(row => row.enrollmentId === enrollment.id);
  const certificateRequirements = certificatePending(enrollment, data);
  return <div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-xl font-bold">{enrollment.studentName}</h3><p className="text-xs text-stone-500">{enrollment.status} · {enrollment.batchName ?? 'No class batch'}</p>{enrollment.invoiceId && <Link className="mt-1 inline-block text-xs font-medium text-emerald-700 underline" href={`/billing/invoices/${enrollment.invoiceId}`}>Training invoice {enrollment.invoiceNumber ?? ''} · {enrollment.invoiceStatus ?? 'View payment'} ↗</Link>}</div>{action('enrollments', 'Edit progress', enrollment)}</div>
    <div className="grid grid-cols-2 gap-3 text-sm"><div className="rounded-lg bg-stone-50 p-3 dark:bg-stone-800"><span className="text-stone-500">Verified hours</span><strong className="block text-xl">{Math.round(enrollment.trainingMinutes / 60)} / {data.course?.hours ?? 0}</strong></div><div className="rounded-lg bg-stone-50 p-3 dark:bg-stone-800"><span className="text-stone-500">Attendance</span><strong className="block text-xl">{enrollment.attendancePercent}%</strong></div></div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 text-sm dark:bg-emerald-950"><div><h4 className="font-semibold">Certificate</h4><p className="text-xs text-stone-500">{certificate ? 'Issued and ready to download.' : certificateRequirements.length ? `Still needed: ${certificateRequirements.join(', ')}` : 'All requirements met. Ready to generate.'}</p></div>{certificate ? <Link className={secondaryStyle} href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/certificate/${certificate.number}`} target="_blank" rel="noreferrer">View / download PDF ↗</Link> : can('certificates') && certificateRequirements.length === 0 ? action('certificates', 'Generate certificate', undefined, { enrollmentId: enrollment.id }) : null}</div>
    <div><h4 className="font-semibold">Assignments & submissions</h4><div className="mt-2 space-y-2">{data.assignments.map(assignment => { const submission = submissions.find(row => row.assignmentId === assignment.id); return <div key={assignment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><span><strong>{assignment.title}</strong><span className="block text-xs text-stone-500">{submission ? `${submission.status} · ${submission.score}%` : `Due ${assignment.dueDate} · No submission`}</span></span>{can('submissions') && action('submissions', submission ? 'Review' : 'Record', submission, { assignmentId: assignment.id, enrollmentId: enrollment.id })}</div>; })}{!data.assignments.length && <p className="text-xs text-stone-500">No assignments for this course.</p>}</div></div>
    <div><h4 className="font-semibold">Exams & results</h4><div className="mt-2 space-y-2">{data.exams.map(exam => { const result = results.find(row => row.examId === exam.id); return <div key={exam.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><span><strong>{exam.title}</strong><span className="block text-xs text-stone-500">{exam.kind} · {result ? `${result.score}%` : 'No result'}</span></span>{can('results') && action('results', result ? 'Edit result' : 'Record result', result, { examId: exam.id, enrollmentId: enrollment.id })}</div>; })}{!data.exams.length && <p className="text-xs text-stone-500">No exams for this course.</p>}</div></div>
    <div><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Teaching practice</h4>{action('practice', '+ Log practice', undefined, { enrollmentId: enrollment.id })}</div><div className="mt-2 space-y-2">{practice.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><span>{row.practiceDate} · {row.minutes} min · {row.status}<span className="block text-xs text-stone-500">{row.notes}</span></span>{action('practice', 'Edit', row)}</div>)}{!practice.length && <p className="text-xs text-stone-500">No practice logged.</p>}</div></div>
  </div>;
}
