'use client';
import { Loader, Toast } from '@yogaos/ui';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '../../../../../../context/auth-context';
import Link from 'next/link';
import { instituteRequest, cardStyle, inputStyle, buttonStyle } from '../../../../../../lib/institute-api';
import { EnquiryForm } from '../../../../../../components/enquiry-form';

type Catalog = { currency: string; courses: any[]; vacancies: any[] };

/**
 * Course admission or teaching job. A signed-in student applies here (the institute reviews
 * it, then they pay from their dashboard); anyone else sends an enquiry and the studio follows up.
 */
export default function Apply() {
  const { slug, kind, id } = useParams<{ slug: string; kind: string; id: string }>();
  const [currency, setCurrency] = useState('INR');
  const [item, setItem] = useState<any>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const { user, token } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [applyError, setApplyError] = useState('');

  async function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token) return;
    setBusy(true); setApplyError('');
    try {
      await instituteRequest(`/academy/admissions/${kind}/${id}`, token, null, 'POST', Object.fromEntries(new FormData(e.currentTarget)));
      router.push('/' + (user?.academyJourney || 'student') + '#my-applications');
    } catch (caught) {
      setApplyError(caught instanceof Error ? caught.message : 'Application failed');
    } finally { setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    setLoaded(false); setItem(null); setError('');
    instituteRequest<Catalog>(`/public/admissions/catalog/${encodeURIComponent(slug)}`)
      .then(catalog => {
        if (!active) return;
        setCurrency(catalog.currency);
        setItem((kind === 'course' ? catalog.courses : kind === 'teacher' ? catalog.vacancies : []).find((row: any) => row.id === id) ?? null);
      })
      .catch(caught => { if (active) setError(caught instanceof Error ? caught.message : 'Could not load this page.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [slug, kind, id]);

  if (!loaded) return <Loader label="Loading…" page />;
  if (!item) return <p>{error || 'This opportunity is no longer open.'} <Link className="underline" href={`/site/${slug}`}>Back to institute</Link></p>;

  const isTeacher = kind === 'teacher';
  const name: string = isTeacher ? item.title : item.course.name;
  return <section className="mx-auto max-w-2xl space-y-5">
    <Link href={`/site/${slug}`} className="text-sm text-emerald-600">← Back to institute</Link>
    <div className={cardStyle}>
      <p className="text-xs uppercase tracking-widest text-emerald-600">{isTeacher ? 'Teaching opportunity' : item.course.kind === 'YTTC' ? 'Teacher training course' : 'Yoga course'}</p>
      <h1 className="mt-3 font-serif text-3xl">{name}</h1>
      {!isTeacher && <>
        {item.course.imageUrl && <img className="mt-4 h-48 w-full rounded-xl object-cover" src={item.course.imageUrl} alt={item.course.name} />}
        <p className="mt-2 text-sm">{item.batch.name} · {item.batch.branch.name}</p>
        <p className="mt-3 text-2xl font-bold">{new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(item.course.feeMinor / 100)}</p>
        <p className="mt-2 text-sm text-stone-500">Course fee before applicable tax · {item.seats > 0 ? `${item.seats} seats available` : 'Currently full: you can still enquire for the next batch'}.</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-stone-500">Training hours</dt><dd>{item.course.hours} hrs</dd></div>
          <div><dt className="text-stone-500">Duration</dt><dd>{item.course.durationDays} days</dd></div>
          <div><dt className="text-stone-500">Delivery mode</dt><dd>{item.batch.deliveryMode}</dd></div>
          {item.closesAt && <div><dt className="text-stone-500">Admissions close</dt><dd>{new Date(item.closesAt).toLocaleDateString('en-IN')}</dd></div>}
        </dl>
        {item.course.rel_instructorId && <p className="mt-3 text-sm">Instructor: {item.course.rel_instructorId.displayName}</p>}
        <h2 className="mt-5 font-semibold">Course syllabus</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-6">{item.course.syllabus || 'Contact the institute for syllabus details.'}</p>
      </>}
      {isTeacher && <>
        <p className="mt-3 text-sm text-stone-500">{item.employmentType?.replaceAll('_', ' ') || 'Employment type not specified'}{item.branch?.name ? ` · ${item.branch.name}` : ''}</p>
        {item.applicationDeadline && <p className="mt-2 text-sm">Apply by {new Date(item.applicationDeadline).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
        <h2 className="mt-5 font-semibold">Role description & eligibility</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-6">{item.description}</p>
      </>}
    </div>
    {user && token ? <form className={`${cardStyle} space-y-4`} onSubmit={apply}>
      <h2 className="text-xl font-semibold">{isTeacher ? 'Apply for this role' : 'Apply for admission'}</h2>
      {applyError && <Toast variant="error" onClose={() => setApplyError('')}>{applyError}</Toast>}
      <p className="text-sm text-stone-500">Applying as {user.fullName}{user.email ? ` (${user.email})` : ''}</p>
      {!isTeacher && ([['fullName', 'Full name', 'text', user.fullName || ''], ['phone', 'Mobile number', 'tel', user.phone || ''], ['emergencyName', 'Emergency contact name', 'text', ''], ['emergencyPhone', 'Emergency contact phone', 'tel', ''], ['emergencyRelation', 'Emergency contact relation', 'text', '']] as const).map(([field, label, type, value]) => <label className="block text-sm" key={field}>{label}<input className={inputStyle} name={field} type={type} defaultValue={value} required maxLength={150} /></label>)}
      <label className="block text-sm">Yoga experience<textarea name="experience" className={inputStyle} required maxLength={2000} placeholder="Training and experience; enter beginner if new to yoga" /></label>
      {isTeacher && <>
        <label className="block text-sm">Qualifications and certifications<textarea name="qualifications" className={inputStyle} required maxLength={2000} /></label>
        <label className="block text-sm">Availability<input name="availability" className={inputStyle} required maxLength={500} /></label>
      </>}
      <p className="text-sm text-stone-500">{isTeacher ? 'The institute reviews your application and contacts you.' : 'The institute reviews your application. Once approved, you pay the course fee from your dashboard to confirm your seat.'}</p>
      <button className={buttonStyle} disabled={busy || (!isTeacher && item.seats <= 0)}>{busy ? 'Submitting…' : !isTeacher && item.seats <= 0 ? 'Fully booked' : 'Submit application'}</button>
    </form> : <div className={cardStyle}>
      {!isTeacher && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">Already a student? <Link className="font-semibold underline" href={`/login?next=${encodeURIComponent(`/site/${slug}/apply/${kind}/${id}`)}`}>Sign in</Link> to apply directly.</p>}
      <EnquiryForm
        slug={slug}
        interest={isTeacher ? `Teaching job: ${name}` : name}
        title={isTeacher ? 'Interested in this role?' : 'Enquire about admission'}
        intro={isTeacher ? 'Share your details and the institute will contact you about this role.' : 'Leave your details and the institute will call you about admission, fees and batch dates. No account or payment needed.'}
        notePlaceholder={isTeacher ? 'Your qualifications, teaching experience and availability' : 'Your yoga experience and any questions'}
      />
    </div>}
  </section>;
}
