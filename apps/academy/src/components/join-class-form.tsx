'use client';

import { signInStorage } from '../lib/owner-view';
import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, CreditCard, Store } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { PublicRegistrationResponse, PublicWebsiteBatchSummary } from '@yogaos/contracts';

/**
 * Join a class batch: pick a plan, then pay online now or pay at the studio.
 * Either way the request waits as "Pending" until the studio owner confirms it
 * (and, for pay-at-studio, records the payment). Then the student is enrolled.
 */

function money(n: number, currency = 'INR') {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n); } catch { return `${currency} ${n}`; }
}
function newKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? `pubreg_${crypto.randomUUID()}` : `pubreg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function JoinClassForm({ slug, batch, selectedPkgId, onSelectPkg }: {
  slug: string;
  batch: PublicWebsiteBatchSummary;
  selectedPkgId: string;
  onSelectPkg: (id: string) => void;
}) {
  const [fullName, setFullName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [choice, setChoice] = useState<'ONLINE' | 'OFFLINE'>('ONLINE');
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reg, setReg] = useState<PublicRegistrationResponse | null>(null);

  /** Set when a student is signed in: the class then goes to their own account. */
  const [studentToken, setStudentToken] = useState('');

  useEffect(() => {
    try {
      const profile = JSON.parse(signInStorage.getItem('yogaos_student_profile') || 'null') as { fullName?: string } | null;
      if (profile?.fullName) setFullName((v) => v || profile.fullName!);
      setStudentToken(signInStorage.getItem('yogaos_student_token') ?? '');
    } catch { /* ignore */ }
  }, []);

  const pkg = batch.pricingPackages.find((p) => p.id === selectedPkgId) ?? null;
  const amount = pkg ? pkg.effectivePrice : batch.dropInPrice ?? 0;
  const currency = pkg?.currency ?? batch.currency;
  const free = amount <= 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!studentToken && fullName.trim().length < 2) { setError('Please enter your full name.'); return; }
    if (!studentToken && mobilePhone.replace(/\D/g, '').length < 10) { setError('Please enter a valid mobile number.'); return; }
    setBusy(true); setError('');
    try {
      const res = await getApiClient().registerForPublicBatch(slug, batch.id, {
        ...(studentToken ? {} : { fullName: fullName.trim(), mobilePhone: mobilePhone.trim(), email: email.trim() || undefined }),
        pricingPackageId: selectedPkgId || undefined,
        notes: notes.trim() || undefined,
        paymentChoice: free ? undefined : choice,
        idempotencyKey: key,
      }, studentToken || undefined);
      setReg(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your request. Please try again.');
    } finally { setBusy(false); }
  }

  async function payOnline(outcome: 'SUCCEEDED' | 'CANCELLED') {
    if (!reg) return;
    setBusy(true); setError('');
    try { setReg(await getApiClient().submitSandboxCheckout(slug, reg.registrationReference, { outcome })); }
    catch (err) { setError(err instanceof Error ? err.message : 'Payment could not be completed.'); }
    finally { setBusy(false); }
  }

  const field = 'w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';

  if (reg) {
    const waitingOnline = reg.status === 'PENDING_PAYMENT';
    const failed = reg.status === 'PAYMENT_FAILED' || reg.status === 'CANCELLED';
    return <div className="space-y-4">
      <div className="flex items-start gap-3">
        {reg.status === 'APPROVED_ENROLLED' ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={28} /> : <Clock className="mt-0.5 shrink-0 text-amber-600" size={28} />}
        <div>
          <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-100">
            {reg.status === 'APPROVED_ENROLLED' ? 'You are enrolled!' : waitingOnline ? 'Complete your payment' : failed ? 'Payment not completed' : 'Request sent: pending confirmation'}
          </h2>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{reg.message}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-stone-50 p-4 text-sm dark:bg-stone-800/60">
        <div><dt className="text-stone-500">Reference</dt><dd className="font-semibold">{reg.registrationReference}</dd></div>
        <div><dt className="text-stone-500">Class</dt><dd className="font-semibold">{reg.batchName}</dd></div>
        <div><dt className="text-stone-500">Plan</dt><dd>{reg.packageName ?? '—'}</dd></div>
        <div><dt className="text-stone-500">Amount</dt><dd className="font-semibold">{reg.amount > 0 ? money(reg.amount, reg.currency) : 'Free'}</dd></div>
        <div><dt className="text-stone-500">Payment</dt><dd>{reg.paymentChoice === 'OFFLINE' ? 'Pay at studio' : reg.paymentChoice === 'ONLINE' ? (reg.paymentStatus === 'COMPLETED' ? 'Paid online' : 'Online') : 'No payment needed'}</dd></div>
        {reg.receiptNumber && <div><dt className="text-stone-500">Receipt</dt><dd>{reg.receiptNumber}</dd></div>}
      </dl>
      {waitingOnline && <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30">
        <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test checkout · no real money is charged</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => void payOnline('SUCCEEDED')} className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">{busy ? 'Processing…' : `Pay ${money(reg.amount, reg.currency)} now`}</button>
          <button disabled={busy} onClick={() => void payOnline('CANCELLED')} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm hover:bg-white dark:border-stone-700">Cancel</button>
        </div>
      </div>}
      {reg.status === 'PENDING_APPROVAL' && <p className="text-sm text-stone-600 dark:text-stone-400">
        {reg.paymentChoice === 'OFFLINE' ? 'Visit the studio and pay at the desk (cash or UPI). Once the studio records your payment, your seat is confirmed and the class appears in your dashboard.' : 'The studio will confirm your seat shortly. The class then appears in your dashboard.'}
      </p>}
      {failed && <button onClick={() => { setReg(null); setKey(newKey()); }} className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">Try again</button>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>;
  }

  return <form onSubmit={submit} noValidate className="space-y-5">
    <div>
      <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Join {batch.name}</h2>
      <p className="mt-1 text-sm text-stone-500">Choose a plan and how you&apos;d like to pay. The studio confirms your seat.</p>
    </div>

    {batch.pricingPackages.length > 0 && <fieldset>
      <legend className="mb-2 text-sm font-medium">Plan</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {batch.pricingPackages.map((p) => <label key={p.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-sm transition ${p.id === selectedPkgId ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/20 dark:bg-emerald-950/30' : 'border-stone-200 hover:border-stone-300 dark:border-stone-700'}`}>
          <span className="flex items-center gap-2"><input type="radio" name="plan" className="accent-emerald-700" checked={p.id === selectedPkgId} onChange={() => onSelectPkg(p.id)} />{p.name} <span className="text-xs text-stone-500">· {p.durationDays} days</span></span>
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">{money(p.effectivePrice, p.currency)}</span>
        </label>)}
      </div>
    </fieldset>}

    {studentToken && <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
      <CheckCircle2 size={18} className="mt-0.5 shrink-0" /><span>Joining as <strong>{fullName || 'your student account'}</strong>. The class will show in this account&apos;s dashboard once the studio confirms.</span>
    </p>}
    <div className="grid gap-3 sm:grid-cols-2">
      {!studentToken && <>
      <label className="text-sm">Full name *<input className={`${field} mt-1`} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></label>
      <label className="text-sm">Mobile number *<input className={`${field} mt-1`} value={mobilePhone} onChange={(e) => setMobilePhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="Same number the studio has for you" /></label>
      <label className="text-sm">Email <span className="text-stone-400">(optional)</span><input type="email" className={`${field} mt-1`} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      </>}
      <label className="text-sm">Note <span className="text-stone-400">(optional)</span><input className={`${field} mt-1`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Health notes or questions" /></label>
    </div>

    {!free && <fieldset>
      <legend className="mb-2 text-sm font-medium">How would you like to pay {money(amount, currency)}?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {([
          ['ONLINE', 'Pay online now', 'UPI, card or netbanking. The studio then confirms your seat.', CreditCard],
          ['OFFLINE', 'Pay at the studio', 'Cash or UPI at the desk. Your seat is confirmed once the studio records it.', Store],
        ] as const).map(([v, t, d, Icon]) => <label key={v} className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition ${choice === v ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/20 dark:bg-emerald-950/30' : 'border-stone-200 hover:border-stone-300 dark:border-stone-700'}`}>
          <input type="radio" name="pay" className="mt-1 accent-emerald-700" checked={choice === v} onChange={() => setChoice(v)} />
          <span><span className="flex items-center gap-1.5 text-sm font-semibold"><Icon size={15} />{t}</span><span className="mt-0.5 block text-xs text-stone-500">{d}</span></span>
        </label>)}
      </div>
    </fieldset>}

    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
    <button disabled={busy} className="w-full rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 sm:w-auto">
      {busy ? 'Sending…' : free ? 'Request to join' : choice === 'ONLINE' ? `Continue to pay ${money(amount, currency)}` : 'Reserve & pay at studio'}
    </button>
  </form>;
}
