'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { PublicWebsiteBatchSummary } from '@yogaos/contracts';
import { EnquiryForm } from '../../../../../components/enquiry-form';
import { JoinClassForm } from '../../../../../components/join-class-form';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatMoney(amount: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}


export default function PublicBatchDetailPage() {
  const { slug, batchId } = useParams<{ slug: string; batchId: string }>();
  const [studio, setStudio] = useState<{ name: string; slug: string; currency: string; timezone: string } | null>(null);
  const [batch, setBatch] = useState<PublicWebsiteBatchSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPkgId, setSelectedPkgId] = useState<string>('');

  useEffect(() => {
    let alive = true;
    getApiClient()
      .getPublicWebsiteBatch(slug, batchId)
      .then((res) => {
        if (!alive) return;
        setStudio(res.studio);
        setBatch(res.batch);
        if (res.batch.pricingPackages.length > 0) {
          setSelectedPkgId(res.batch.pricingPackages[0].id);
        }
        if (typeof document !== 'undefined') {
          document.title = `${res.batch.name} — ${res.studio.name}`;
        }
      })
      .catch((err: any) => {
        if (!alive) return;
        setError(err?.message || 'Batch not found.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug, batchId]);

  if (loading) {
    return <main className="mx-auto max-w-4xl px-4 py-20 text-center text-sm text-stone-500">Loading class details…</main>;
  }

  if (error || !batch || !studio) {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <h1 className="font-serif text-2xl font-bold text-stone-900">Class Not Available</h1>
        <p className="text-sm text-stone-600">{error || 'This batch is no longer publicly listed.'}</p>
        <Link href={`/site/${slug}/classes`} className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
          Browse All Classes
        </Link>
      </main>
    );
  }

  const selectedPkg = batch.pricingPackages.find((p) => p.id === selectedPkgId) ?? null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 space-y-8">
      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
        <Link href={`/site/${slug}`} className="hover:underline">{studio.name}</Link>
        <span>/</span>
        <Link href={`/site/${slug}/classes`} className="hover:underline">Classes</Link>
        <span>/</span>
        <span className="text-stone-900 font-medium">{batch.name}</span>
      </div>

      <section className="rounded-3xl border border-stone-200 bg-white p-7 sm:p-10 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-900">
            {batch.category === 'OTHER' && batch.customCategoryLabel ? batch.customCategoryLabel : batch.category}
          </span>
          <span className="rounded-full border border-stone-200 px-3 py-1 text-stone-700">
            {batch.deliveryMode}
          </span>
          <span className="text-stone-500">{batch.sessionDurationMins} mins / session</span>
        </div>

        <h1 className="font-serif text-3xl sm:text-5xl font-bold text-stone-900">{batch.name}</h1>
        {batch.description && (
          <p className="max-w-3xl whitespace-pre-line text-sm sm:text-base text-stone-600 leading-relaxed">
            {batch.description}
          </p>
        )}

        <div className="flex flex-wrap gap-3 pt-2">
          <a
            href="#join"
            className="rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Join this class
          </a>
          <a
            href="#enquire"
            className="rounded-xl border border-stone-300 px-6 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"
          >
            Ask a question
          </a>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-6 space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">Weekly Schedule</h2>
          {batch.weeklySlots.length === 0 ? (
            <p className="text-sm text-stone-500">Schedule announced upon inquiry.</p>
          ) : (
            <ul className="divide-y divide-stone-100 text-sm">
              {batch.weeklySlots.map((slot) => (
                <li key={slot.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="font-medium text-stone-800">{DAY_NAMES[slot.dayOfWeek] ?? `Day ${slot.dayOfWeek}`}</span>
                  <span className="text-stone-600">{slot.startTime} – {slot.endTime}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Branch &amp; Location</h2>
            <p className="mt-1 text-sm font-medium text-stone-800">{batch.branchName}</p>
            <p className="text-xs text-stone-600">
              {[batch.branchAddress, batch.branchCity].filter(Boolean).join(', ') || 'Studio location shared upon enrollment.'}
            </p>
          </div>
          {batch.instructorName && (
            <div className="border-t border-stone-100 pt-4">
              <h2 className="text-lg font-semibold text-stone-900">Instructor</h2>
              <p className="mt-1 text-sm font-medium text-stone-800">{batch.instructorName}</p>
              {batch.instructorBio && <p className="mt-1 text-xs text-stone-600">{batch.instructorBio}</p>}
            </div>
          )}
        </section>
      </div>

      {/* Pricing Packages */}
      {batch.pricingPackages.length > 0 && (
        <section className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <h2 className="text-xl font-semibold text-stone-900">Fee packages</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {batch.pricingPackages.map((pkg) => {
              const selected = pkg.id === selectedPkgId;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => setSelectedPkgId(pkg.id)}
                  aria-pressed={selected}
                  className={`rounded-xl border p-4 text-left space-y-1.5 transition-colors ${
                    selected
                      ? 'border-emerald-700 bg-emerald-50/70 ring-2 ring-emerald-700/20'
                      : 'border-stone-200 hover:border-emerald-400'
                  }`}
                >
                  <p className="font-semibold text-stone-900">{pkg.name}</p>
                  <p className="text-xs text-stone-500">
                    {pkg.intervalType.replaceAll('_', ' ')} · {pkg.durationDays} days
                  </p>
                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="text-2xl font-bold text-emerald-800">
                      {formatMoney(pkg.effectivePrice, pkg.currency)}
                    </span>
                    {pkg.effectivePrice < pkg.price && (
                      <span className="text-xs text-stone-400 line-through">
                        {formatMoney(pkg.price, pkg.currency)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Join: pick a plan, pay online or at the studio; the owner confirms the seat. */}
      <section id="join" className="scroll-mt-24 rounded-2xl border border-emerald-200 bg-white p-6 sm:p-8 shadow-sm dark:border-emerald-900 dark:bg-stone-900">
        <JoinClassForm slug={slug} batch={batch} selectedPkgId={selectedPkgId} onSelectPkg={setSelectedPkgId} />
      </section>

      {/* Questions before joining: an enquiry, and the studio calls back. */}
      <section id="enquire" className="scroll-mt-24 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 shadow-sm">
        <EnquiryForm
          slug={slug}
          interest={batch.name}
          extraNote={selectedPkg ? `Interested package: ${selectedPkg.name} (${formatMoney(selectedPkg.effectivePrice, selectedPkg.currency)})` : undefined}
          title={`Questions about ${batch.name}?`}
          submitLabel="Send enquiry"
        />
      </section>
    </main>
  );
}
