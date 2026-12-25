'use client';
import { Loader, Toast } from '@yogaos/ui';
import { AdmissionDecision } from '../../components/admission-decision';
import { BatchPicker } from '../../components/batch-picker';
import { staffAccess } from '../../lib/staff-access';
import { useSearchParams } from 'next/navigation';
import { Suspense, useRef } from 'react';
import { useEffect, useState, FormEvent, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import {
  instituteRequest,
  cardStyle,
  inputStyle,
  buttonStyle,
  secondaryStyle,
} from '../../lib/institute-api';
const base = '/management/admissions';
const Status = ({ value }: { value: string }) => (
  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-800">{value}</span>
);
export default function Admissions() {
  return (
    <Suspense fallback={<Loader label="Loading admissions…" page />}>
      <AdmissionsView />
    </Suspense>
  );
}
function AdmissionsView() {
  const { token, activeTenantId, memberships } = useAuth();
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const tab = useSearchParams().get('tab') === 'teachers' && access.recruitment ? 'teachers' : 'courses';
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(''),
    [courseId, setCourseId] = useState(''),
    [batchIds, setBatchIds] = useState<string[]>([]);
  const courseKind = data?.courses?.find((c: any) => c.id === courseId)?.kind;
  const slug = memberships.find((m) => m.tenantId === activeTenantId)?.organizationSlug;
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    const request = ++latest.current;
    setError('');
    try {
      const result = await instituteRequest<Record<string, unknown>>(
        base + (tab === 'teachers' ? '/recruitment' : ''),
        token,
        activeTenantId,
      );
      if (request === latest.current) setData({ ...result, tab });
    } catch (e) {
      if (request === latest.current) {
        setData(null);
        setError(e instanceof Error ? e.message : 'Load failed');
      }
    }
  }, [token, activeTenantId, tab]);
  useEffect(() => {
    setData(null);
    setMessage('');
    void load();
    return () => {
      latest.current++;
    };
  }, [load]);
  async function mutate(path: string, method: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await instituteRequest(base + path, token, activeTenantId, method, body);
      setMessage('Saved successfully.');
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
      return false;
    } finally {
      setBusy(false);
    }
  }
  function form(path: string) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const b: Record<string, unknown> = Object.fromEntries(new FormData(e.currentTarget));
      if (path === '/offerings') {
        b.batchIds = batchIds;
        b.opensAt = new Date(String(b.opensAt)).toISOString();
        b.closesAt = new Date(String(b.closesAt)).toISOString();
      }
      if (b.applicationDeadline)
        b.applicationDeadline = new Date(String(b.applicationDeadline)).toISOString();
      void mutate(path, 'POST', b).then((saved) => {
        if (saved && path === '/offerings') setBatchIds([]);
      });
    };
  }
  function review(path: string) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.currentTarget));
      for (const key of ['applicationDeadline', 'interviewAt'])
        if (body[key]) body[key] = new Date(String(body[key])).toISOString();
      void mutate(path, 'PATCH', body);
    };
  }
  const link = (kind: string, id: string) =>
    `${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/site/${slug}/apply/${kind}/${id}`;
  return (
    <main className="mx-auto max-w-6xl space-y-6 break-words [&_input]:min-w-0 [&_select]:min-w-0 [&_label]:min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-emerald-950 p-6 text-white">
        <div>
          <p className="text-xs uppercase tracking-widest text-emerald-200">Institute management</p>
          <h1 className="mt-2 text-3xl font-bold">Admissions &amp; recruitment</h1>
          <p className="mt-2 text-sm">Publish opportunities, review applications and confirm access.</p>
        </div>
        {slug && (
          <a
            className="rounded-lg border border-emerald-300 px-4 py-2"
            href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/site/${slug}`}
            target="_blank"
            rel="noreferrer"
          >
            View public institute ↗
          </a>
        )}
      </header>
      <div className="flex flex-wrap gap-3">
        <Link
          className={tab === 'courses' ? buttonStyle : secondaryStyle}
          href="/admissions"
          onClick={() => setQuery('')}
        >
          Course admissions
        </Link>
        {access.recruitment && (
          <Link
            className={tab === 'teachers' ? buttonStyle : secondaryStyle}
            href="/admissions?tab=teachers"
            onClick={() => setQuery('')}
          >
            Teacher recruitment
          </Link>
        )}
        <Link
          className={secondaryStyle}
          href="/website/registrations"
        >
          Public Batch Registrations →
        </Link>
        <button className={secondaryStyle} disabled={busy} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error && (
        <Toast variant="error">{error}</Toast>
      )}
      {message && (
        <Toast variant="success" onClose={() => setMessage('')}>{message}</Toast>
      )}
      {!data || data.tab !== tab ? (
        error ? <p>Unable to load this section.</p> : <Loader />
      ) : tab === 'courses' ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            {[
              ['Published batches', data.offerings.filter((o: any) => o.status === 'PUBLISHED').length],
              [
                'Awaiting review',
                data.applications.filter((a: any) =>
                  ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED'].includes(a.status),
                ).length,
              ],
              ['Confirmed admissions', data.applications.filter((a: any) => a.status === 'CONFIRMED').length],
            ].map(([k, v]) => (
              <article key={k} className={cardStyle}>
                <p className="text-sm text-stone-500">{k}</p>
                <p className="mt-2 text-3xl font-bold">{v}</p>
              </article>
            ))}
          </section>
          {access.academics && (
            <>
              <form className={`${cardStyle} grid gap-4 md:grid-cols-2`} onSubmit={form('/offerings')}>
                <h2 className="text-lg font-bold md:col-span-2">Assign batches to a course</h2>
                <p className="text-sm md:col-span-2">
                  First create an OPEN course in{' '}
                  <Link className="underline" href="/institute">
                    Institute Management
                  </Link>{' '}
                  and a published batch in{' '}
                  <Link className="underline" href="/classes">
                    Classes
                  </Link>
                  .
                </p>
                <label>
                  Course
                  <select name="courseId" required className={inputStyle} value={courseId} onChange={(e) => { setCourseId(e.target.value); setBatchIds([]); }}>
                    <option value="">Select course</option>
                    {data.courses.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.kind}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="md:col-span-2">
                  <BatchPicker
                    label="Batches"
                    batches={data.batches.filter((b: any) => courseKind && (b.category === 'YTTC') === (courseKind === 'YTTC'))}
                    value={batchIds}
                    onChange={setBatchIds}
                    empty={courseId ? 'No published batch for this course type yet.' : 'Select a course to see its batches.'}
                  />
                </div>
                <label>
                  Admissions open
                  <input type="datetime-local" name="opensAt" required className={inputStyle} />
                </label>
                <label>
                  Admissions close
                  <input type="datetime-local" name="closesAt" required className={inputStyle} />
                </label>
                <label>
                  Publication status
                  <select name="status" className={inputStyle}>
                    <option>DRAFT</option>
                    <option>PUBLISHED</option>
                  </select>
                </label>
                <div className="self-end">
                  <button className={buttonStyle} disabled={busy || !batchIds.length}>
                    {batchIds.length > 1 ? `Assign ${batchIds.length} batches` : 'Assign batch'}
                  </button>
                </div>
              </form>
              <section className={cardStyle}>
                <h2 className="text-lg font-bold">Course offerings</h2>
                {data.offerings.map((o: any) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b py-4" key={o.id}>
                    <div>
                      <p className="font-semibold">
                        {o.course.name} · {o.batch.name} ({o.batch.branch.name})
                      </p>
                      <p className="text-sm">
                        {new Date(o.opensAt).toLocaleString()} – {new Date(o.closesAt).toLocaleString()}
                      </p>
                      <Status value={o.status} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {o.status === 'PUBLISHED' && (
                        <>
                          <a
                            className={secondaryStyle}
                            href={link('course', o.id)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open link
                          </a>
                          <button
                            className={secondaryStyle}
                            onClick={() =>
                              void navigator.clipboard
                                .writeText(link('course', o.id))
                                .then(() => setMessage('Link copied.'))
                                .catch(() => setError('Could not copy link'))
                            }
                          >
                            Copy link
                          </button>
                        </>
                      )}
                      <button
                        disabled={busy}
                        className={secondaryStyle}
                        onClick={() =>
                          void mutate(`/offerings/${o.id}`, 'PATCH', {
                            status: o.status === 'PUBLISHED' ? 'CLOSED' : 'PUBLISHED',
                          })
                        }
                      >
                        {o.status === 'PUBLISHED' ? 'Close' : 'Publish'}
                      </button>
                    </div>
                  </div>
                ))}
                {!data.offerings.length && <p className="mt-3 text-sm">No offerings.</p>}
              </section>
            </>
          )}
          <section className={`${cardStyle} space-y-4`}>
            <h2 className="text-lg font-bold">Admission applications</h2>
            <input
              className={inputStyle}
              placeholder="Search candidate, course or status"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {data.applications
              .filter((a: any) =>
                `${a.fullName} ${a.user.email} ${a.offering.course.name} ${a.status}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((a: any) => (
                <article
                  className="scroll-mt-32 break-words rounded-xl border p-4 dark:border-stone-700"
                  id={`application-${a.id}`}
                  key={a.id}
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-bold">{a.fullName}</h3>
                    <Status value={a.status} />
                  </div>
                  <p className="text-sm">
                    {a.user.email} · {a.phone}
                  </p>
                  <p className="text-sm">
                    {a.offering.course.name} · {a.offering.batch.name}
                  </p>
                  <p className="mt-2 text-sm">Experience: {a.experience}</p>
                  <p className="text-sm">
                    Emergency contact: {a.emergencyName} · {a.emergencyPhone} ({a.emergencyRelation})
                  </p>
                  <p className="text-sm">
                    Quoted fee:{' '}
                    {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(
                      a.feeMinor / 100,
                    )}
                  </p>
                  {a.reviewNote && <p className="text-sm">Review: {a.reviewNote}</p>}
                  <AdmissionDecision application={a} reload={load} />
                </article>
              ))}
            {!data.applications.length && <p>No applications received.</p>}
          </section>
        </>
      ) : (
        <>
          <form className={`${cardStyle} grid gap-4 md:grid-cols-2`} onSubmit={form('/vacancies')}>
            <h2 className="text-lg font-bold md:col-span-2">Publish a teacher vacancy</h2>
            <label>
              Position title
              <input name="title" required maxLength={150} className={inputStyle} />
            </label>
            <label>
              Branch
              <select name="branchId" required className={inputStyle}>
                <option value="">Select branch</option>
                {data.branches.map((b: any) => (
                  <option value={b.id} key={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Employment type
              <select name="employmentType" className={inputStyle}>
                <option value="">Not specified</option>
                <option value="FULL_TIME">Full-time</option>
                <option value="PART_TIME">Part-time</option>
                <option value="CONTRACT">Contract</option>
                <option value="FREELANCE">Freelance</option>
                <option value="VISITING">Visiting faculty</option>
              </select>
            </label>
            <label>
              Application deadline
              <input type="datetime-local" name="applicationDeadline" className={inputStyle} />
            </label>
            <label className="md:col-span-2">
              Description and eligibility
              <textarea name="description" required maxLength={3000} className={inputStyle} />
            </label>
            <label>
              Status
              <select name="status" className={inputStyle}>
                <option>DRAFT</option>
                <option>PUBLISHED</option>
              </select>
            </label>
            <div className="self-end">
              <button className={buttonStyle} disabled={busy}>
                Save vacancy
              </button>
            </div>
          </form>
          <section className={cardStyle}>
            <h2 className="text-lg font-bold">Vacancies</h2>
            {data.vacancies.map((v: any) => (
              <article key={v.id} className="flex flex-wrap justify-between gap-3 border-b py-4">
                <div>
                  <p className="font-bold">{v.title}</p>
                  <p className="text-xs text-stone-500">
                    {v.employmentType?.replaceAll('_', ' ') || 'Employment type not specified'}
                  </p>
                  {v.applicationDeadline && (
                    <p className="text-sm">Closes {new Date(v.applicationDeadline).toLocaleString()}</p>
                  )}
                  <Status value={v.status} />
                  <form
                    onSubmit={review(`/vacancies/${v.id}`)}
                    className="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="status" value={v.status} />
                    <select
                      aria-label={`Employment type for ${v.title}`}
                      name="employmentType"
                      defaultValue={v.employmentType || ''}
                      className={inputStyle}
                    >
                      <option value="">Not specified</option>
                      <option value="FULL_TIME">Full-time</option>
                      <option value="PART_TIME">Part-time</option>
                      <option value="CONTRACT">Contract</option>
                      <option value="FREELANCE">Freelance</option>
                      <option value="VISITING">Visiting faculty</option>
                    </select>
                    <button className={secondaryStyle} disabled={busy}>
                      Update type
                    </button>
                  </form>
                </div>
                <div className="flex flex-wrap gap-2">
                  {v.status === 'PUBLISHED' && (
                    <a
                      href={link('teacher', v.id)}
                      className={secondaryStyle}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open application
                    </a>
                  )}
                  <button
                    className={secondaryStyle}
                    disabled={busy}
                    onClick={() =>
                      void mutate(`/vacancies/${v.id}`, 'PATCH', {
                        status: v.status === 'PUBLISHED' ? 'CLOSED' : 'PUBLISHED',
                      })
                    }
                  >
                    {v.status === 'PUBLISHED' ? 'Close' : 'Publish'}
                  </button>
                </div>
              </article>
            ))}
          </section>
          <section className={`${cardStyle} space-y-4`}>
            <h2 className="text-lg font-bold">Teacher applications</h2>
            <input
              className={inputStyle}
              placeholder="Search teachers"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {data.applications
              .filter((a: any) =>
                `${a.user.fullName} ${a.user.email} ${a.vacancy.title} ${a.status}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((a: any) => (
                <article key={a.id} className="rounded-xl border p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-bold">
                      {a.user.fullName} · {a.vacancy.title}
                    </h3>
                    <Status value={a.status} />
                  </div>
                  <p className="text-sm">
                    {a.user.email} · {a.user.phone || 'No phone provided'}
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm">Experience: {a.experience}</p>
                  <p className="whitespace-pre-line text-sm">Qualifications: {a.qualifications}</p>
                  <p className="text-sm">Availability: {a.availability}</p>
                  {a.interviewAt && (
                    <p className="text-sm">Interview {new Date(a.interviewAt).toLocaleString()}</p>
                  )}
                  {a.reviewNote && <p className="text-sm">Review: {a.reviewNote}</p>}
                  {!['APPROVED', 'REJECTED'].includes(a.status) && (
                    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={review(`/teacher/${a.id}`)}>
                      <label>
                        Decision
                        <select name="action" className={inputStyle}>
                          <option>UNDER_REVIEW</option>
                          <option>SHORTLISTED</option>
                          <option>INTERVIEW_SCHEDULED</option>
                          <option>APPROVED</option>
                          <option>REJECTED</option>
                        </select>
                      </label>
                      <label>
                        Candidate update
                        <input name="note" maxLength={500} className={inputStyle} />
                      </label>
                      <label>
                        Interview time
                        <input type="datetime-local" name="interviewAt" className={inputStyle} />
                      </label>
                      <button className={buttonStyle} disabled={busy}>
                        Save decision
                      </button>
                    </form>
                  )}
                </article>
              ))}
            {!data.applications.length && <p>No teacher applications.</p>}
          </section>
        </>
      )}
    </main>
  );
}
