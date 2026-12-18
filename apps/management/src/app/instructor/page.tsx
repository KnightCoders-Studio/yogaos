'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { getApiClient, type AssignedBatchSequence } from '@yogaos/api-client';
import type { InstructorHubResponse, MyInstructorPayrollResponse } from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, Badge } from '@yogaos/ui';
import { Calendar, Clock, Play, Users, Award, CheckCircle2, Wallet, Video } from 'lucide-react';
import { StudioLibraryPlayer } from '../../components/studio-library-player';

export default function InstructorHubPage() {
  const { user, activeTenantId, token } = useAuth();
  const [hub, setHub] = useState<InstructorHubResponse | null>(null);
  const [payroll, setPayroll] = useState<MyInstructorPayrollResponse | null>(null);
  const [assignedFlows, setAssignedFlows] = useState<AssignedBatchSequence[]>([]);
  const [playingFlow, setPlayingFlow] = useState<AssignedBatchSequence['sequence']>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [certificationsText, setCertificationsText] = useState('');
  const [stylesText, setStylesText] = useState('');

  const loadHub = useCallback(async () => {
    if (!activeTenantId || !token) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [data, myPay, flows] = await Promise.all([
        client.getInstructorHub(),
        client.getMyInstructorPayroll().catch(() => null),
        client.getMyAssignedSequences().catch(() => [] as AssignedBatchSequence[]),
      ]);
      setHub(data);
      setPayroll(myPay);
      setAssignedFlows(flows);
      setDisplayName(data.profile?.displayName || user?.fullName || '');
      setBio(data.profile?.bio || '');
      setCertificationsText((data.profile?.certifications || []).join(', '));
      setStylesText((data.profile?.teachingStyles || []).join(', '));
    } catch (err: any) {
      setError(err?.message || 'Failed to load instructor hub');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, user?.fullName]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !token) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.updateInstructorProfile({
        displayName: displayName.trim(),
        bio: bio.trim() || null,
        certifications: certificationsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        teachingStyles: stylesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: true,
      });
      setMessage('Instructor profile updated.');
      await loadHub();
    } catch (err: any) {
      setError(err?.message || 'Failed to save instructor profile');
    } finally {
      setSaving(false);
    }
  };

  if (!user || !activeTenantId) {
    return (
      <div className="py-12 text-center text-sm text-stone-500">
        Sign in and select a studio to view your Instructor Hub.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link href="/teaching" className="block rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Assigned academy courses →</Link>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Instructor Workspace</h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Your upcoming classes, teaching hours, student safety rosters, and studio bio.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/instructor/sequences">
            <Button variant="outline" size="sm">Assigned Sequences</Button>
          </Link>
          <Link href="/conductor/history">
            <Button variant="outline" size="sm">Conductor History</Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Upcoming Classes</p>
              <p className="text-2xl font-bold text-stone-900 mt-1">{hub?.stats.upcomingCount ?? 0}</p>
            </div>
            <Calendar className="h-6 w-6 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Completed Classes</p>
              <p className="text-2xl font-bold text-stone-900 mt-1">{hub?.stats.completedCount ?? 0}</p>
            </div>
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Total Teaching Hours</p>
              <p className="text-2xl font-bold text-stone-900 mt-1">{hub?.stats.totalTeachingHours ?? 0} hrs</p>
            </div>
            <Clock className="h-6 w-6 text-emerald-600" />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upcoming Classes */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">My Upcoming Classes</CardTitle>
              <CardDescription className="text-xs">
                Review student rosters and play the published flow assigned to your batch.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-xs text-stone-500 py-6 text-center">Loading schedule...</p>
              ) : !hub || hub.upcomingSessions.length === 0 ? (
                <div className="py-8 text-center text-xs text-stone-500">
                  No upcoming sessions assigned to you yet. Ask a Studio Manager to assign you to a batch or schedule one-off classes.
                </div>
              ) : (
                <div className="divide-y divide-stone-200">
                  {hub.upcomingSessions.map((s) => (
                    <div key={s.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-stone-900">{s.classTypeName}</span>
                          {s.batchName && <Badge variant="outline">{s.batchName}</Badge>}
                          <Badge variant={s.deliveryMode === 'ONLINE' ? 'success' : 'outline'}>
                            {s.deliveryMode || 'OFFLINE'}
                          </Badge>
                          <Badge variant="success">{s.status}</Badge>
                        </div>
                        <p className="text-xs text-stone-600 mt-1">
                          {new Date(s.startTimestamp).toLocaleString()} • {s.branchName} ({s.roomName})
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(s.deliveryMode === 'ONLINE' || s.deliveryMode === 'HYBRID') && (
                          <Link href={`/live/${s.id}`}>
                            <Button variant="primary" size="sm" className="h-8 text-xs">
                              <Video className="h-3.5 w-3.5 mr-1" />
                              Live Classroom
                            </Button>
                          </Link>
                        )}
                        <Link href={`/bookings/roster/${s.id}`}>
                          <Button variant="outline" size="sm" className="h-8 text-xs">
                            <Users className="h-3.5 w-3.5 mr-1" />
                            Roster
                          </Button>
                        </Link>
                        {assignedFlows.find(flow => flow.batchId === s.batchId)?.sequence && <button type="button" onClick={() => setPlayingFlow(assignedFlows.find(flow => flow.batchId === s.batchId)!.sequence)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"><Play size={14} fill="currentColor"/>Play flow</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Recent Completed Sessions</CardTitle>
            </CardHeader>
            <CardContent>
              {!hub || hub.recentCompletedSessions.length === 0 ? (
                <p className="text-xs text-stone-500 py-4 text-center">No completed sessions recorded yet.</p>
              ) : (
                <div className="divide-y divide-stone-200">
                  {hub.recentCompletedSessions.map((s) => (
                    <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-stone-900">{s.classTypeName}</span>
                        <span className="text-stone-500 ml-2">
                          {new Date(s.startTimestamp).toLocaleDateString()} • {s.roomName}
                        </span>
                      </div>
                      <Link href={`/conductor/history/${s.id}`} className="text-emerald-700 hover:underline">
                        View Log
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-700" />
                My Earnings &amp; Payslips
              </CardTitle>
              <CardDescription className="text-xs">
                {payroll?.compensation
                  ? `Pay Model: ${payroll.compensation.payModel.replace('_', ' ')} • Est. this month: ₹${payroll.compensation.estimatedPayAmount.toLocaleString('en-IN')} (Paid: ₹${payroll.compensation.paidThisPeriodAmount.toLocaleString('en-IN')})`
                  : 'Your monthly teaching compensation & payout history.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!payroll || payroll.payouts.length === 0 ? (
                <p className="text-xs text-stone-500 py-4 text-center">
                  No payslips generated yet. Your studio manager creates monthly payslips from Payroll &amp; Fees.
                </p>
              ) : (
                <div className="divide-y divide-stone-200">
                  {payroll.payouts.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-stone-900">
                          ₹{p.netAmount.toLocaleString('en-IN')} ({p.sessionsCount} classes • {p.totalHours} hrs)
                        </div>
                        <div className="text-stone-500">
                          {new Date(p.periodStart).toLocaleDateString()} – {new Date(p.periodEnd).toLocaleDateString()}
                          {p.payoutReference ? ` • Ref: ${p.payoutReference}` : ''}
                        </div>
                      </div>
                      <Badge variant={p.status === 'PAID' ? 'success' : 'default'}>{p.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Instructor Profile */}
        <div className="lg:col-span-1">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-emerald-700" />
                <CardTitle className="text-lg">Instructor Profile</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Credentials and yoga styles visible to your studio team.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Display Name</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Certifications (comma-separated)</label>
                  <input
                    type="text"
                    value={certificationsText}
                    onChange={(e) => setCertificationsText(e.target.value)}
                    placeholder="RYT-500, Ashtanga Mysore, Yoga Alliance"
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Teaching Styles (comma-separated)</label>
                  <input
                    type="text"
                    value={stylesText}
                    onChange={(e) => setStylesText(e.target.value)}
                    placeholder="Hatha, Vinyasa, Pranayama, Yin"
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Bio</label>
                  <textarea
                    rows={4}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Teaching lineage, focus areas, and experience..."
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" className="w-full" disabled={saving}>
                  {saving ? 'Saving Profile...' : 'Save Instructor Profile'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
      {playingFlow && <StudioLibraryPlayer key={playingFlow.versionId} assigned={playingFlow} onClose={() => setPlayingFlow(null)}/>}
    </div>
  );
}
