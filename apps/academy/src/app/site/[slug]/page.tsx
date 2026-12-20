'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { PublicStudioWebsitePayload } from '@yogaos/contracts';
import { StudioWebsiteRenderer } from '@yogaos/ui';
import { useAuth } from '../../../context/auth-context';
import { useAcademyAccess } from '../../../components/academy-access';
import { instituteRequest, cardStyle, buttonStyle } from '../../../lib/institute-api';

export default function Site() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { token } = useAuth();
  const { role, ready } = useAcademyAccess();
  const [published, setPublished] = useState<PublicStudioWebsitePayload | null>(null);
  const [publishedChecked, setPublishedChecked] = useState(false);
  const [catalog, setCatalog] = useState<any>(null);
  const [site, setSite] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    getApiClient()
      .getPublicWebsite(slug)
      .then((data) => {
        if (!alive) return;
        setPublished(data);
        setPublishedChecked(true);
        if (typeof document !== 'undefined') {
          const home = data.config.pages.find((p) => p.slug === 'home');
          document.title = home?.seoTitle || data.config.seo.title || data.config.branding.studioName;
        }
      })
      .catch(() => {
        if (!alive) return;
        setPublished(null);
        setPublishedChecked(true);
        Promise.all([
          instituteRequest(`/${token ? 'academy' : 'public'}/admissions/catalog/${encodeURIComponent(slug)}`, token),
          instituteRequest(`/public/institute/site/${encodeURIComponent(slug)}`),
        ])
          .then(([c, s]) => {
            if (!alive) return;
            setCatalog(c);
            setSite(s);
          })
          .catch((e) => {
            if (alive) setError(e.message);
          });
      });
    return () => {
      alive = false;
    };
  }, [slug, token]);

  if (!publishedChecked) {
    return <p className="py-16 text-center text-sm text-stone-500">Loading studio website…</p>;
  }

  // Render published Website Builder homepage when available
  if (published) {
    const homePage = published.config.pages.find((p) => p.slug === 'home') ?? published.config.pages[0];
    if (homePage) {
      return (
        <StudioWebsiteRenderer
          slug={slug}
          config={published.config}
          page={homePage}
          batches={published.batches}
          teachers={published.teachers}
          branches={published.branches}
          onNavigate={(href) => router.push(href)}
          onSubmitInquiry={async (body) => {
            const res = await getApiClient().submitPublicWebsiteInquiry(slug, body);
            return { message: res.message };
          }}
        />
      );
    }
  }

  // Graceful fallback to existing institute admissions/catalog view if no StudioWebsite is published yet
  if (!ready) return <p>Loading…</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!catalog) return <p>Loading institute…</p>;
  const money = (v: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: catalog.currency }).format(v / 100);
  const home = site?.pages.find((p: any) => p.slug === 'home');

  return (
    <main className="mx-auto max-w-6xl space-y-10">
      <header className="rounded-3xl bg-emerald-950 p-8 text-white sm:p-14">
        <p className="text-xs uppercase tracking-widest text-emerald-200">Yoga &amp; mindful living</p>
        <h1 className="mt-4 font-serif text-4xl sm:text-6xl">{home?.title || catalog.name}</h1>
        <p className="mt-4 max-w-2xl whitespace-pre-line text-emerald-100">
          {home?.content || 'Explore yoga training and teaching opportunities.'}
        </p>
        {home?.imageUrl && (
          <img src={home.imageUrl} alt="Institute" className="mt-5 max-h-72 w-full rounded-xl object-cover" />
        )}
        <nav className="mt-6 flex flex-wrap gap-4">
          {role !== 'careers' && role !== 'training' && (
            <Link className="rounded bg-amber-300 px-4 py-2 font-semibold text-emerald-950 hover:bg-amber-200" href={`/book/${slug}`}>
              Book a free trial class
            </Link>
          )}
          {role !== 'careers' && (
            <a className={buttonStyle} href="#courses">
              Open admissions
            </a>
          )}
          {(!role || role === 'careers') && (
            <a className="rounded border px-4 py-2" href="#careers">
              Teaching careers
            </a>
          )}
        </nav>
      </header>
      {role !== 'careers' && (
        <section id="courses">
          <h2 className="mb-5 font-serif text-3xl">
            {role === 'student' ? 'Yoga course admissions' : role ? 'YTTC admissions' : 'Courses & YTTC admissions'}
          </h2>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {catalog.courses
              .filter((o: any) => !role || (role === 'student' ? o.course.kind === 'GENERAL' : o.course.kind === 'YTTC'))
              .map((o: any) => (
                <article className={`${cardStyle} flex flex-col gap-3`} key={o.id}>
                  {o.course.imageUrl && (
                    <img src={o.course.imageUrl} alt={o.course.name} className="h-44 w-full rounded-xl object-cover" />
                  )}
                  <p className="text-xs uppercase tracking-wide text-emerald-600">
                    {o.course.kind} · {o.course.hours} hours
                  </p>
                  <h3 className="font-serif text-2xl">{o.course.name}</h3>
                  <p className="text-sm">
                    {o.batch.name} · {o.batch.branch.name} · {o.batch.deliveryMode}
                  </p>
                  <p className="text-sm">
                    Starts {new Date(o.batch.startDate).toLocaleDateString('en-IN')} · Apply by{' '}
                    {new Date(o.closesAt).toLocaleDateString('en-IN')}
                  </p>
                  <p className="whitespace-pre-line text-sm text-stone-500">{o.course.syllabus}</p>
                  <div className="mt-auto flex justify-between gap-2 font-semibold">
                    <span>{money(o.course.feeMinor)}</span>
                    <span>{o.seats} seats</span>
                  </div>
                  {o.seats > 0 ? (
                    <Link className={buttonStyle} href={`/site/${slug}/apply/course/${o.id}`}>
                      Apply for admission
                    </Link>
                  ) : (
                    <span className="text-sm text-stone-500">Fully booked</span>
                  )}
                </article>
              ))}
          </div>
          {!catalog.courses.length && <p>No published batches accepting applications.</p>}
        </section>
      )}
      {(!role || role === 'careers') && (
        <section id="careers">
          <h2 className="mb-5 font-serif text-3xl">Teaching careers</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {catalog.vacancies.map((v: any) => (
              <article className={cardStyle} key={v.id}>
                <h3 className="text-xl font-semibold">{v.title}</h3>
                <p className="mt-2 text-xs text-stone-500">
                  {v.employmentType?.replaceAll('_', ' ') || 'Employment type not specified'}
                  {v.branch?.name ? ` · ${v.branch.name}` : ''}
                </p>
                <p className="my-4 whitespace-pre-line text-sm">{v.description}</p>
                <Link href={`/site/${slug}/apply/teacher/${v.id}`} className={buttonStyle}>
                  Apply to teach
                </Link>
              </article>
            ))}
          </div>
          {!catalog.vacancies.length && <p>No open teaching vacancies.</p>}
        </section>
      )}
      {role !== 'careers' && (
        <section>
          <h2 className="mb-4 font-serif text-3xl">Retreats &amp; workshops</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {site?.programs.map((p: any, i: number) => (
              <article className={cardStyle} key={i}>
                <h3 className="text-lg font-semibold">{p.name}</h3>
                <p>
                  {p.kind} · {p.location}
                </p>
                <p>{money(p.feeMinor)}</p>
                <Link className="text-emerald-600 underline" href="/student">
                  Student dashboard
                </Link>
              </article>
            ))}
          </div>
        </section>
      )}
      {site?.pages
        .filter((p: any) => p.slug !== 'home')
        .map((p: any) => (
          <section className={cardStyle} key={p.slug}>
            <h2 className="text-xl font-semibold">{p.title}</h2>
            <p className="mt-3 whitespace-pre-line">{p.content}</p>
          </section>
        ))}
    </main>
  );
}
