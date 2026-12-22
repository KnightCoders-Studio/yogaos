'use client';

import { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { buttonStyle, inputStyle } from '../lib/institute-api';

/**
 * Public enquiry form. Visitors never sign in on the academy site: they leave
 * their details here, the studio gets a NEW lead (source WEBSITE) in
 * Management > Enquiries and calls them back.
 */
export function EnquiryForm({ slug, interest, title = 'Send an enquiry', intro, notePlaceholder, submitLabel = 'Send enquiry', extraNote, branchId, hideHeading = false }: {
  slug: string;
  /** Saved as the lead's "interested in", e.g. the course or batch name. */
  interest: string;
  title?: string;
  intro?: string;
  notePlaceholder?: string;
  submitLabel?: string;
  /** Prepended to the visitor's message, e.g. the fee package they picked. */
  extraNote?: string;
  /** Branch the visitor picked, so the lead lands at that branch. */
  branchId?: string;
  hideHeading?: boolean;
}) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const message = [extraNote, notes.trim()].filter(Boolean).join('\n');
      const res = await getApiClient().submitPublicWebsiteInquiry(slug, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        interestedProgram: interest.slice(0, 160),
        branchId: branchId || '',
        notes: message.slice(0, 1500),
      });
      setDone(res.message || 'Thank you! The studio will contact you soon.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send your enquiry. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100" role="status">
      <CheckCircle2 className="mt-0.5 shrink-0" size={22} />
      <div><p className="font-semibold">Enquiry sent</p><p className="mt-1 text-sm">{done} We will call you on {phone}.</p></div>
    </div>;
  }

  return <form onSubmit={event => void submit(event)} className="space-y-4">
    {!hideHeading && <div>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{intro ?? 'Leave your details and the studio will call you back. No account or payment needed.'}</p>
    </div>}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/60 dark:text-red-200">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium">Full name *<input className={`${inputStyle} mt-1`} required minLength={2} maxLength={120} autoComplete="name" value={fullName} onChange={event => setFullName(event.target.value)} /></label>
      <label className="block text-sm font-medium">Mobile number *<input className={`${inputStyle} mt-1`} required minLength={7} maxLength={30} type="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} /></label>
      <label className="block text-sm font-medium sm:col-span-2">Email <span className="font-normal text-stone-400">(optional)</span><input className={`${inputStyle} mt-1`} type="email" maxLength={160} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
      <label className="block text-sm font-medium sm:col-span-2">Message <span className="font-normal text-stone-400">(optional)</span><textarea className={`${inputStyle} mt-1`} rows={3} maxLength={1200} placeholder={notePlaceholder ?? 'Anything the studio should know: preferred timing, experience, questions…'} value={notes} onChange={event => setNotes(event.target.value)} /></label>
    </div>
    <button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Sending…' : submitLabel}</button>
  </form>;
}
