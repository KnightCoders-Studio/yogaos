'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type { PublicStudioInfo, PublicTrialInquiryResponse } from '@yogaos/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, Badge } from '@yogaos/ui';
import { Calendar, MapPin, CheckCircle2, Clock, User } from 'lucide-react';

const PHONE_PATTERN = '\\+?[0-9 \\(\\)\\.\\-]{8,32}';
const PHONE_TITLE = 'Enter a valid phone number: 8–15 digits, optional + country code';
const inputClass = 'mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900';

type Mode = 'trial' | 'enquiry';

export default function PublicStudioBookingPage() {
  const params = useParams();
  const slug = String(params?.slug || '');

  const [studio, setStudio] = useState<PublicStudioInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>('trial');
  const [sessionInstanceId, setSessionInstanceId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchId, setBranchId] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');
  const [notes, setNotes] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PublicTrialInquiryResponse | null>(null);

  const timezone = studio?.timezone || 'Asia/Kolkata';
  const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString('en-IN', { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  const loadStudio = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getApiClient().getPublicStudio(slug);
      setStudio(data);
      if (data.branches.length > 0) setBranchId((current) => current || data.branches[0]!.id);
    } catch (err: any) {
      setError(err?.message || 'Studio page not found');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (slug) void loadStudio();
  }, [slug]); // loadStudio only reads slug

  const selectedSession = useMemo(
    () => studio?.upcomingSessions.find((s) => s.id === sessionInstanceId) ?? null,
    [studio, sessionInstanceId],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'trial' && !selectedSession) {
      setError('Pick a class from the list first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await getApiClient().submitPublicTrial(slug, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        notes: notes.trim() || null,
        ...(mode === 'trial'
          ? {
              sessionInstanceId,
              emergencyContactName: emergencyName.trim(),
              emergencyContactPhone: emergencyPhone.trim(),
              emergencyContactRelation: emergencyRelation.trim(),
              acceptedTerms,
            }
          : { branchId: branchId || null }),
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || 'Could not submit your request.');
      // Seats may have changed while the visitor was filling the form.
      if (mode === 'trial') void loadStudio();
    } finally {
      setSubmitting(false);
    }
  };

  const startOver = () => {
    setResult(null);
    setSessionInstanceId('');
    setNotes('');
    setAcceptedTerms(false);
    void loadStudio();
  };

  if (loading && !studio) {
    return <div className="py-16 text-center text-sm text-stone-500" role="status">Loading studio schedule…</div>;
  }

  if (error && !studio) {
    return (
      <div className="mx-auto max-w-lg space-y-2 py-16 text-center">
        <h1 className="text-xl font-bold text-stone-900">Studio not found</h1>
        <p className="text-sm text-stone-500">{error}</p>
      </div>
    );
  }

  if (!studio) return null;

  if (result) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-900 dark:bg-emerald-950/40">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h1 className="text-2xl font-bold text-emerald-950 dark:text-emerald-100">
            {result.trial ? 'Your free trial is booked!' : 'Request received'}
          </h1>
          {result.trial ? (
            <div className="space-y-2 rounded-xl bg-white p-4 text-left text-sm text-stone-800 dark:bg-stone-900 dark:text-stone-100">
              <p className="text-lg font-semibold">{result.trial.className}</p>
              <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-emerald-600" />{formatWhen(result.trial.startTimestamp)}</p>
              <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-emerald-600" />{result.trial.branchName}{result.trial.address ? ` · ${result.trial.address}` : ''}</p>
              <p className="flex items-center gap-2"><User className="h-4 w-4 text-emerald-600" />With {result.trial.instructorName}</p>
            </div>
          ) : null}
          <p className="text-sm text-emerald-900 dark:text-emerald-200">
            {result.trial
              ? 'Please arrive 10 minutes early and bring a water bottle. The front desk will check you in, and can tell you about plans after class. To change or cancel, call the studio.'
              : result.message}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link href={`/site/${slug}`} className="rounded border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-900 dark:text-emerald-100">Back to {studio.name}</Link>
            <Button variant="outline" size="sm" onClick={startOver}>Done</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 py-6">
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6 shadow-sm sm:p-8 dark:border-emerald-900 dark:from-emerald-950 dark:to-stone-950">
        <Badge variant="success" className="mb-2">Free trial class</Badge>
        <h1 className="text-3xl font-bold tracking-tight text-stone-900 dark:text-white">{studio.name}</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
          Pick a class, tell us who you are, and your mat is reserved. One free trial per person.
        </p>
        <ol className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-stone-700 dark:text-stone-300">
          <li className="rounded-full bg-white px-3 py-1 dark:bg-stone-900">1 · Pick a class</li>
          <li className="rounded-full bg-white px-3 py-1 dark:bg-stone-900">2 · Your details</li>
          <li className="rounded-full bg-white px-3 py-1 dark:bg-stone-900">3 · Come to class</li>
        </ol>
        {studio.branches.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
            {studio.branches.map((b) => (
              <div key={b.id} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300">
                <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                <span className="font-semibold">{b.name}</span>
                <span className="text-stone-400">•</span>
                <span>{b.city}, {b.state}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Calendar className="h-4 w-4 text-emerald-700" />
                1 · Pick a class (next 7 days)
              </CardTitle>
              <CardDescription className="text-xs">Times are shown in the studio&apos;s local time. Booking closes 30 minutes before class.</CardDescription>
            </CardHeader>
            <CardContent>
              {studio.upcomingSessions.length === 0 ? (
                <p className="py-8 text-center text-xs text-stone-500">
                  No classes open for trials in the next 7 days. Send an enquiry and the studio will call you.
                </p>
              ) : (
                <div className="space-y-2.5" role="radiogroup" aria-label="Choose a class">
                  {studio.upcomingSessions.map((s) => {
                    const selected = sessionInstanceId === s.id;
                    const full = (s.seatsLeft ?? s.capacity) <= 0;
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        key={s.id}
                        disabled={full}
                        onClick={() => { setSessionInstanceId(s.id); setMode('trial'); setError(null); }}
                        className={`block w-full rounded-xl border p-3.5 text-left transition-all ${
                          full
                            ? 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-60 dark:border-stone-800 dark:bg-stone-900'
                            : selected
                              ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                              : 'border-stone-200 bg-white hover:border-emerald-300 dark:border-stone-700 dark:bg-stone-900'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-stone-900 dark:text-white">{s.classTypeName}</span>
                          <Badge variant={full ? 'outline' : selected ? 'success' : 'outline'}>
                            {full ? 'Full' : selected ? 'Selected' : `${s.seatsLeft ?? s.capacity} seats left`}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">
                          {formatWhen(s.startTimestamp)} • {s.branchName} ({s.roomName})
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-500">Instructor: {s.instructorName}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">2 · Your details</CardTitle>
              <div className="mt-2 flex gap-1 rounded-lg bg-stone-100 p-1 text-xs dark:bg-stone-800" role="tablist">
                {(['trial', 'enquiry'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => { setMode(m); setError(null); }}
                    className={`flex-1 rounded-md px-2 py-1.5 font-medium ${mode === m ? 'bg-white shadow-sm dark:bg-stone-900' : 'text-stone-600 dark:text-stone-400'}`}
                  >
                    {m === 'trial' ? 'Book free trial' : 'Just ask a question'}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-3">
                {error && (
                  <div role="alert" className="rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</div>
                )}
                {mode === 'trial' && (
                  <div className={`rounded-lg p-2.5 text-xs ${selectedSession ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100' : 'bg-amber-50 text-amber-900'}`}>
                    {selectedSession
                      ? <>Class: <strong>{selectedSession.classTypeName}</strong>, {formatWhen(selectedSession.startTimestamp)}</>
                      : 'Pick a class from the list to book your free trial.'}
                  </div>
                )}
                <div>
                  <label htmlFor="trial-name" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Full name *</label>
                  <input id="trial-name" type="text" required minLength={2} maxLength={150} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" className={inputClass} />
                </div>
                <div>
                  <label htmlFor="trial-phone" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Mobile phone *</label>
                  <input id="trial-phone" type="tel" inputMode="tel" required maxLength={32} pattern={PHONE_PATTERN} title={PHONE_TITLE} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className={inputClass} />
                </div>
                <div>
                  <label htmlFor="trial-email" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Email (optional)</label>
                  <input id="trial-email" type="email" maxLength={254} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={inputClass} />
                </div>

                {mode === 'trial' ? (
                  <>
                    <fieldset className="space-y-2 rounded-lg border border-stone-200 p-2.5 dark:border-stone-700">
                      <legend className="px-1 text-xs font-semibold text-stone-700 dark:text-stone-300">Emergency contact *</legend>
                      <input aria-label="Emergency contact name" required minLength={2} maxLength={150} value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} placeholder="Name" className={inputClass} />
                      <input aria-label="Emergency contact phone" type="tel" inputMode="tel" required maxLength={32} pattern={PHONE_PATTERN} title={PHONE_TITLE} value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} placeholder="Phone" className={inputClass} />
                      <input aria-label="Emergency contact relation" required minLength={2} maxLength={64} value={emergencyRelation} onChange={(e) => setEmergencyRelation(e.target.value)} placeholder="Relation (e.g. spouse, parent)" className={inputClass} />
                    </fieldset>
                    <div>
                      <label htmlFor="trial-notes" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Injuries, health or experience (optional)</label>
                      <textarea id="trial-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="First time, mild back pain…" className={inputClass} />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-stone-700 dark:text-stone-300">
                      <input type="checkbox" required checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5" />
                      <span>I am fit to take part in a yoga class and will tell the teacher about any injury or condition.</span>
                    </label>
                    <Button type="submit" variant="primary" size="sm" className="w-full" disabled={submitting || !selectedSession}>
                      {submitting ? 'Booking…' : 'Book my free trial'}
                    </Button>
                  </>
                ) : (
                  <>
                    {studio.branches.length > 1 && (
                      <div>
                        <label htmlFor="trial-branch" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Preferred branch</label>
                        <select id="trial-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={inputClass}>
                          {studio.branches.map((b) => (
                            <option key={b.id} value={b.id}>{b.name} ({b.city})</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label htmlFor="trial-question" className="block text-xs font-medium text-stone-700 dark:text-stone-300">Your question *</label>
                      <textarea id="trial-question" rows={3} required minLength={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Timings, fees, beginner batches…" className={inputClass} />
                    </div>
                    <Button type="submit" variant="primary" size="sm" className="w-full" disabled={submitting}>
                      {submitting ? 'Sending…' : 'Send enquiry'}
                    </Button>
                  </>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
