'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type {
  PublicReceiptResponse,
  PublicRegistrationResponse,
  PublicWebsiteBatchSummary,
} from '@yogaos/contracts';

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

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pubreg_${crypto.randomUUID()}`;
  }
  return `pubreg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function PublicBatchDetailPage() {
  const { slug, batchId } = useParams<{ slug: string; batchId: string }>();
  const [studio, setStudio] = useState<{ name: string; slug: string; currency: string; timezone: string } | null>(null);
  const [batch, setBatch] = useState<PublicWebsiteBatchSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Registration & Checkout state
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');
  const [fullName, setFullName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [registration, setRegistration] = useState<PublicRegistrationResponse | null>(null);
  const [receipt, setReceipt] = useState<PublicReceiptResponse | null>(null);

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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch || submitting) return;
    setSubmitting(true);
    setRegError(null);
    setReceipt(null);
    try {
      const res = await getApiClient().registerForPublicBatch(slug, batch.id, {
        fullName,
        mobilePhone,
        email: email || undefined,
        pricingPackageId: selectedPkgId || undefined,
        notes: notes || undefined,
        idempotencyKey,
      });
      setRegistration(res);
    } catch (err: any) {
      setRegError(err?.message || 'Unable to complete registration right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxOutcome = async (outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED') => {
    if (!registration || checkoutBusy) return;
    setCheckoutBusy(true);
    setRegError(null);
    try {
      const updated = await getApiClient().submitSandboxCheckout(
        slug,
        registration.registrationReference,
        { outcome }
      );
      setRegistration(updated);
      if (outcome === 'SUCCEEDED' && updated.receiptNumber) {
        const rcpt = await getApiClient()
          .getPublicRegistrationReceipt(slug, updated.registrationReference)
          .catch(() => null);
        if (rcpt) setReceipt(rcpt);
      }
    } catch (err: any) {
      setRegError(err?.message || 'Payment verification failed.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleReset = () => {
    setRegistration(null);
    setReceipt(null);
    setRegError(null);
    setIdempotencyKey(makeIdempotencyKey());
  };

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
  const displayPrice = selectedPkg
    ? selectedPkg.effectivePrice
    : batch.dropInPrice !== null
    ? batch.dropInPrice
    : 0;
  const displayCurrency = selectedPkg?.currency || batch.currency;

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
            href="#register"
            className="rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Register for This Batch
          </a>
          <Link
            href="/login"
            className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
          >
            Existing Student Login
          </Link>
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
          <h2 className="text-xl font-semibold text-stone-900">Choose a Pricing Package</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {batch.pricingPackages.map((pkg) => {
              const selected = pkg.id === selectedPkgId;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => {
                    if (!registration) setSelectedPkgId(pkg.id);
                  }}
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

      {/* Registration & Sandbox Checkout */}
      <section id="register" className="scroll-mt-24 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <div>
          <h2 className="text-xl font-semibold text-stone-900">Student Registration &amp; Checkout</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {displayPrice > 0
              ? `Selected fee: ${formatMoney(displayPrice, displayCurrency)} (calculated and verified server-side)`
              : 'Free registration — no payment required.'}
          </p>
        </div>

        {regError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {regError}
          </div>
        )}

        {!registration ? (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-stone-700">Full Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700">Mobile Phone *</label>
                <input
                  type="tel"
                  required
                  minLength={7}
                  value={mobilePhone}
                  onChange={(e) => setMobilePhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-stone-700">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700">Notes (optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Experience level or questions"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {submitting
                ? 'Creating Registration…'
                : displayPrice > 0
                ? `Continue to Payment (${formatMoney(displayPrice, displayCurrency)})`
                : 'Complete Free Registration'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-1 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-stone-900">
                  Reference: <span className="font-mono">{registration.registrationReference}</span>
                </p>
                <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-semibold text-emerald-900">
                  {registration.status.replaceAll('_', ' ')}
                </span>
              </div>
              <p className="text-xs text-stone-600">{registration.message}</p>
              {registration.packageName && (
                <p className="text-xs text-stone-600">
                  Package: <strong>{registration.packageName}</strong> · Amount:{' '}
                  <strong>{formatMoney(registration.amount, registration.currency)}</strong>
                </p>
              )}
            </div>

            {registration.status === 'PENDING_PAYMENT' && registration.paymentMode === 'SANDBOX' && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
                <p className="text-xs font-semibold text-amber-950">
                  Sandbox / Test Payment Mode — No real money is charged.
                </p>
                <p className="text-xs text-amber-900">
                  Choose a simulated outcome below. Your selection is sent through the server-side
                  HMAC-SHA256 webhook verifier before enrollment can activate.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={checkoutBusy}
                    onClick={() => void handleSandboxOutcome('SUCCEEDED')}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {checkoutBusy ? 'Verifying…' : 'Complete Sandbox Payment'}
                  </button>
                  <button
                    type="button"
                    disabled={checkoutBusy}
                    onClick={() => void handleSandboxOutcome('FAILED')}
                    className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    Simulate Failure
                  </button>
                  <button
                    type="button"
                    disabled={checkoutBusy}
                    onClick={() => void handleSandboxOutcome('CANCELLED')}
                    className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                  >
                    Cancel Payment
                  </button>
                </div>
              </div>
            )}

            {receipt && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-emerald-950">Payment Receipt</h3>
                  {receipt.isSandbox && (
                    <span className="rounded bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                      SANDBOX
                    </span>
                  )}
                </div>
                <p><strong>Receipt #:</strong> <span className="font-mono">{receipt.receiptNumber}</span></p>
                <p><strong>Studio:</strong> {receipt.studioName}</p>
                <p><strong>Student:</strong> {receipt.studentName}</p>
                <p><strong>Batch:</strong> {receipt.batchName}{receipt.packageName ? ` (${receipt.packageName})` : ''}</p>
                <p><strong>Amount Paid:</strong> {formatMoney(receipt.amount, receipt.currency)}</p>
                <p><strong>Status:</strong> {receipt.status}</p>
                <p><strong>Paid At:</strong> {new Date(receipt.paidAt).toLocaleString()}</p>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <Link
                href="/login"
                className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Student Login
              </Link>
              {(registration.status === 'PAYMENT_FAILED' || registration.status === 'CANCELLED') && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  Start New Registration
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
