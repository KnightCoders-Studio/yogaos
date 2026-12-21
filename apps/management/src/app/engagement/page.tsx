'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, MapPin, PlayCircle, RefreshCw, Save, Trash2 } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type {
  ClassRecordingView,
  EngagementSettings,
  LocationExceptionView,
} from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, SkeletonCard } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';

type Tab = 'recordings' | 'exceptions' | 'settings';

export default function EngagementManagementPage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [tab, setTab] = useState<Tab>('recordings');
  const [recordings, setRecordings] = useState<ClassRecordingView[]>([]);
  const [exceptions, setExceptions] = useState<LocationExceptionView[]>([]);
  const [settings, setSettings] = useState<EngagementSettings | null>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // New recording form
  const [recSessionId, setRecSessionId] = useState('');
  const [recTitle, setRecTitle] = useState('');
  const [recUrl, setRecUrl] = useState('');
  const [recVisibility, setRecVisibility] = useState<'ENROLLED_STUDENTS' | 'TEACHERS_ONLY' | 'PRIVATE'>('ENROLLED_STUDENTS');
  const [recConsent, setRecConsent] = useState(false);
  const [saving, setSaving] = useState(false);

  const isOwner = activeRole === 'OWNER';
  const canAccess = ['OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST'].includes(activeRole || '');

  const loadAll = useCallback(async () => {
    if (!token || !activeTenantId || !canAccess) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [recs, excs, cfg, brs] = await Promise.all([
        client.listStaffRecordings(),
        client.listLocationExceptions(),
        client.getEngagementSettings(),
        client.getBranches().catch(() => []),
      ]);
      setRecordings(recs);
      setExceptions(excs);
      setSettings(cfg);
      setBranches(Array.isArray(brs) ? brs : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load engagement data.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, canAccess]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateRecording = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !activeTenantId || saving) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.createClassRecording({
        sessionInstanceId: recSessionId.trim(),
        title: recTitle.trim(),
        mediaUrl: recUrl.trim() || undefined,
        visibility: recVisibility,
        consentAcknowledged: recConsent,
      });
      setRecSessionId('');
      setRecTitle('');
      setRecUrl('');
      setRecConsent(false);
      setMessage('Recording entry saved.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to create recording.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecording = async (id: string) => {
    if (!token || !activeTenantId || !window.confirm('Delete this recording entry?')) return;
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.deleteClassRecording(id);
      setMessage('Recording deleted.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete recording.');
    }
  };

  const handleResolveException = async (id: string, decision: 'MARK_PRESENT' | 'MARK_ABSENT') => {
    if (!token || !activeTenantId) return;
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.resolveLocationException(id, { decision });
      setMessage(`Exception resolved as ${decision === 'MARK_PRESENT' ? 'PRESENT' : 'ABSENT'}.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to resolve exception.');
    }
  };

  const handleSaveSettings = async () => {
    if (!token || !activeTenantId || !settings || !isOwner) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const updated = await client.updateEngagementSettings(settings);
      setSettings(updated);
      setMessage('Engagement settings updated.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 py-4">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={4} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Student Engagement &amp; Extras</h1>
          <p className="text-xs text-stone-500">
            Manage class recordings, GPS check-in exceptions, practice tracking, and engagement badges.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          Refresh
        </Button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{message}</div>}

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1.5 text-xs font-medium dark:border-stone-800 dark:bg-stone-950">
        <button type="button" onClick={() => setTab('recordings')} className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 ${tab === 'recordings' ? 'bg-emerald-700 text-white' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
          <PlayCircle className="h-4 w-4" /> Class Recordings
        </button>
        <button type="button" onClick={() => setTab('exceptions')} className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 ${tab === 'exceptions' ? 'bg-emerald-700 text-white' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
          <MapPin className="h-4 w-4" /> GPS Exceptions ({exceptions.length})
        </button>
        {isOwner && (
          <button type="button" onClick={() => setTab('settings')} className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 ${tab === 'settings' ? 'bg-emerald-700 text-white' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
            <Award className="h-4 w-4" /> Owner Settings
          </button>
        )}
      </nav>

      {tab === 'recordings' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Add Class Recording</CardTitle>
              <CardDescription className="text-xs">
                Automatic LiveKit egress recording requires egress/storage credentials. Without egress credentials, attach a verified ready media URL — never automatic recording without consent.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateRecording} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input required type="text" placeholder="Class Session Instance ID (UUID)" value={recSessionId} onChange={(e) => setRecSessionId(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-900" />
                  <input required type="text" placeholder="Recording title" value={recTitle} onChange={(e) => setRecTitle(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-900" />
                  <input type="url" placeholder="Ready media URL (optional)" value={recUrl} onChange={(e) => setRecUrl(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-900" />
                  <select value={recVisibility} onChange={(e) => setRecVisibility(e.target.value as any)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-900">
                    <option value="ENROLLED_STUDENTS">Enrolled Students</option>
                    <option value="TEACHERS_ONLY">Teachers Only</option>
                    <option value="PRIVATE">Private</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" required checked={recConsent} onChange={(e) => setRecConsent(e.target.checked)} />
                  I confirm participant recording notice &amp; consent have been obtained for this session.
                </label>
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  Save Recording
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Manage Recordings ({recordings.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {recordings.length === 0 ? (
                <p className="text-xs text-stone-500 py-6 text-center">No class recordings yet.</p>
              ) : (
                recordings.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 text-xs dark:border-stone-800">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{r.title}</span>
                        <Badge variant={r.status === 'READY' ? 'success' : 'outline'}>{r.status}</Badge>
                        <Badge variant="outline">{r.visibility}</Badge>
                      </div>
                      <p className="text-stone-500">{r.sessionTitle} {r.batchName ? `· ${r.batchName}` : ''}</p>
                      {r.failureReason && <p className="text-amber-700">{r.failureReason}</p>}
                    </div>
                    <Button variant="outline" size="sm" onClick={() => void handleDeleteRecording(r.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'exceptions' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Location Check-In Exceptions</CardTitle>
            <CardDescription className="text-xs">
              Review flagged GPS check-ins and manually mark Present or Absent.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {exceptions.length === 0 ? (
              <p className="py-8 text-center text-xs text-stone-500">No open GPS check-in exceptions.</p>
            ) : (
              exceptions.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 text-xs dark:border-stone-800">
                  <div>
                    <p className="font-semibold">{e.studentName} — {e.sessionTitle}</p>
                    <p className="text-stone-500">
                      {e.branchName} · Outcome: {e.outcome}
                      {e.distanceMeters !== null ? ` · Distance: ${e.distanceMeters}m` : ''}
                      {e.accuracyMeters !== null ? ` · Accuracy: ±${e.accuracyMeters}m` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onClick={() => void handleResolveException(e.id, 'MARK_PRESENT')}>
                      Mark Present
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void handleResolveException(e.id, 'MARK_ABSENT')}>
                      Mark Absent
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'settings' && isOwner && settings && (
        <div className="space-y-6">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle className="text-base">Engagement Feature Settings</CardTitle>
              <CardDescription className="text-xs">Non-monetary consistency badges only — no wallet or redeemable liabilities.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={settings.rewardsEnabled} onChange={(e) => setSettings({ ...settings, rewardsEnabled: e.target.checked })} />
                Enable Student Badges &amp; Milestones
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={settings.recordingsEnabled} onChange={(e) => setSettings({ ...settings, recordingsEnabled: e.target.checked })} />
                Enable Class Recordings for Enrolled Students
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={settings.selfPracticeEnabled} onChange={(e) => setSettings({ ...settings, selfPracticeEnabled: e.target.checked })} />
                Allow Student Self-Practice Logging
              </label>
              <div>
                <label className="block font-medium">Location Signal Retention (days)</label>
                <input type="number" min={1} max={365} value={settings.locationRetentionDays} onChange={(e) => setSettings({ ...settings, locationRetentionDays: Number(e.target.value) })} className="mt-1 w-32 rounded border border-stone-300 px-2 py-1 dark:border-stone-700 dark:bg-stone-900" />
              </div>
              <Button variant="primary" size="sm" disabled={saving} onClick={() => void handleSaveSettings()}>
                <Save className="h-3.5 w-3.5 mr-1.5" /> Save Settings
              </Button>
            </CardContent>
          </Card>

          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle className="text-base">Branch Location-Assisted Attendance</CardTitle>
              <CardDescription className="text-xs">Disabled by default. Configure studio coordinates to enable optional student GPS check-in.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {branches.length === 0 ? (
                <p className="text-stone-500">No branches found.</p>
              ) : (
                branches.map((b) => (
                  <BranchLocationRow
                    key={b.id}
                    branch={b}
                    token={token!}
                    tenantId={activeTenantId!}
                    onSaved={() => {
                      setMessage(`Location settings saved for ${b.name}.`);
                      void loadAll();
                    }}
                  />
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function BranchLocationRow({
  branch,
  token,
  tenantId,
  onSaved,
}: {
  branch: any;
  token: string;
  tenantId: string;
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(Boolean(branch.locationAttendanceEnabled));
  const [lat, setLat] = useState(branch.latitude !== null && branch.latitude !== undefined ? String(branch.latitude) : '');
  const [lng, setLng] = useState(branch.longitude !== null && branch.longitude !== undefined ? String(branch.longitude) : '');
  const [radius, setRadius] = useState(String(branch.attendanceRadiusMeters ?? 150));
  const [accuracy, setAccuracy] = useState(String(branch.maxAccuracyMeters ?? 100));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);
      await client.updateBranchLocationSettings(branch.id, {
        locationAttendanceEnabled: enabled,
        latitude: lat ? Number(lat) : null,
        longitude: lng ? Number(lng) : null,
        attendanceRadiusMeters: Number(radius) || 150,
        maxAccuracyMeters: Number(accuracy) || 100,
      });
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-stone-200 p-3 space-y-2 dark:border-stone-700">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{branch.name}</span>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Enabled
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <input placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} className="rounded border border-stone-300 px-2 py-1 dark:border-stone-700 dark:bg-stone-900" />
        <input placeholder="Longitude" value={lng} onChange={(e) => setLng(e.target.value)} className="rounded border border-stone-300 px-2 py-1 dark:border-stone-700 dark:bg-stone-900" />
        <input placeholder="Radius (m)" value={radius} onChange={(e) => setRadius(e.target.value)} className="rounded border border-stone-300 px-2 py-1 dark:border-stone-700 dark:bg-stone-900" />
        <input placeholder="Max acc (m)" value={accuracy} onChange={(e) => setAccuracy(e.target.value)} className="rounded border border-stone-300 px-2 py-1 dark:border-stone-700 dark:bg-stone-900" />
      </div>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save Branch GPS'}
      </Button>
    </div>
  );
}
