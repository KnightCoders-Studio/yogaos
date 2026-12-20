'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type { PublicStudioInfo } from '@yogaos/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, Badge } from '@yogaos/ui';
import { Calendar, MapPin, CheckCircle2 } from 'lucide-react';

export default function PublicStudioBookingPage() {
  const params = useParams();
  const slug = String(params?.slug || '');

  const [studio, setStudio] = useState<PublicStudioInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Trial inquiry form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchId, setBranchId] = useState('');
  const [sessionInstanceId, setSessionInstanceId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const client = getApiClient();
        const data = await client.getPublicStudio(slug);
        setStudio(data);
        if (data.branches.length > 0) setBranchId(data.branches[0].id);
      } catch (err: any) {
        setError(err?.message || 'Studio page not found');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSubmittedMsg(null);
    try {
      const client = getApiClient();
      const res = await client.submitPublicTrial(slug, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        branchId: branchId || null,
        sessionInstanceId: sessionInstanceId || null,
        notes: notes.trim() || null,
      });
      setSubmittedMsg(res.message);
      setFullName('');
      setPhone('');
      setEmail('');
      setNotes('');
    } catch (err: any) {
      setError(err?.message || 'Could not submit trial request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-stone-500">Loading studio schedule...</div>;
  }

  if (error && !studio) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center space-y-2">
        <h1 className="text-xl font-bold text-stone-900">Studio Not Found</h1>
        <p className="text-sm text-stone-500">{error}</p>
      </div>
    );
  }

  if (!studio) return null;

  return (
    <div className="mx-auto max-w-5xl py-6 space-y-8">
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6 sm:p-8 shadow-sm">
        <Badge variant="success" className="mb-2">Trial Class &amp; Studio Schedule</Badge>
        <h1 className="text-3xl font-bold tracking-tight text-stone-900">{studio.name}</h1>
        <p className="mt-1 text-sm text-stone-600">
          Explore upcoming yoga sessions and request your trial class spot.
        </p>
        {studio.branches.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
            {studio.branches.map((b) => (
              <div
                key={b.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-700"
              >
                <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                <span className="font-semibold">{b.name}</span>
                <span className="text-stone-400">•</span>
                <span>{b.city}, {b.state}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-700" />
                Upcoming Classes (Next 7 Days)
              </CardTitle>
              <CardDescription className="text-xs">
                Click any session to select it for your trial request.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {studio.upcomingSessions.length === 0 ? (
                <p className="text-xs text-stone-500 py-8 text-center">
                  No scheduled public sessions in the next 7 days. Submit an enquiry on the right and our team will reach out!
                </p>
              ) : (
                <div className="space-y-2.5">
                  {studio.upcomingSessions.map((s) => {
                    const selected = sessionInstanceId === s.id;
                    return (
                      <div
                        key={s.id}
                        onClick={() => setSessionInstanceId(s.id)}
                        className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                          selected
                            ? 'border-emerald-500 bg-emerald-50/70 shadow-xs'
                            : 'border-stone-200 hover:border-emerald-300 bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-stone-900">{s.classTypeName}</span>
                          <Badge variant={selected ? 'success' : 'outline'}>
                            {selected ? 'Selected for Trial' : `${s.capacity} Mats`}
                          </Badge>
                        </div>
                        <p className="text-xs text-stone-600 mt-1">
                          {new Date(s.startTimestamp).toLocaleString()} • {s.branchName} ({s.roomName})
                        </p>
                        <p className="text-[11px] text-stone-500 mt-0.5">Instructor: {s.instructorName}</p>
                      </div>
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
              <CardTitle className="text-lg">Book a Trial Class</CardTitle>
              <CardDescription className="text-xs">
                Send your details to reserve a mat or ask a question.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {submittedMsg ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2">
                  <CheckCircle2 className="h-7 w-7 text-emerald-600 mx-auto" />
                  <p className="text-sm font-semibold text-emerald-900">Request Received!</p>
                  <p className="text-xs text-emerald-800">{submittedMsg}</p>
                  <Button variant="outline" size="sm" onClick={() => setSubmittedMsg(null)}>
                    Submit Another Request
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3">
                  {error && (
                    <div className="rounded bg-red-50 p-2.5 text-xs text-red-800 border border-red-200">
                      {error}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name"
                      className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Mobile Phone</label>
                    <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 9876543210"
                      className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Email (Optional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  {studio.branches.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-stone-700">Preferred Branch</label>
                      <select
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value)}
                        className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                      >
                        {studio.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Experience / Health Note (Optional)</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Beginner, interested in morning Hatha..."
                      className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <Button type="submit" variant="primary" size="sm" className="w-full" disabled={submitting}>
                    {submitting ? 'Submitting...' : 'Request Trial Spot'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
