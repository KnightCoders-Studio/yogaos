'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, Flame, MapPin, PlayCircle, Plus, RefreshCw } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { StudentEngagementBundle } from '@yogaos/contracts';

interface UpcomingSessionRef {
  id: string;
  title: string;
  deliveryMode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  status: string;
}

export function StudentEngagementPanel({
  studentToken,
  upcomingSessions,
  onAttendanceUpdated,
}: {
  studentToken: string;
  upcomingSessions: UpcomingSessionRef[];
  onAttendanceUpdated?: () => void;
}) {
  const [bundle, setBundle] = useState<StudentEngagementBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Self-practice form
  const [showLogForm, setShowLogForm] = useState(false);
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [logMinutes, setLogMinutes] = useState(30);
  const [logType, setLogType] = useState<'SELF_PRACTICE' | 'SEQUENCE_REPLAY' | 'PRANAYAMA' | 'MEDITATION' | 'STRENGTH' | 'MOBILITY'>('SELF_PRACTICE');
  const [logTitle, setLogTitle] = useState('');
  const [logNotes, setLogNotes] = useState('');
  const [savingLog, setSavingLog] = useState(false);
  const [logMsg, setLogMsg] = useState<string | null>(null);

  // GPS check-in state
  const [checkingInSessionId, setCheckingInSessionId] = useState<string | null>(null);
  const [checkInMessage, setCheckInMessage] = useState<string | null>(null);
  const [checkInError, setCheckInError] = useState<string | null>(null);

  const loadBundle = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getApiClient().getStudentEngagementBundle(studentToken);
      setBundle(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load recordings, practice tracking, and rewards.');
    } finally {
      setLoading(false);
    }
  }, [studentToken]);

  useEffect(() => {
    void loadBundle();
  }, [loadBundle]);

  const handleLogPractice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLog) return;
    setSavingLog(true);
    setLogMsg(null);
    setError(null);
    try {
      await getApiClient().createStudentPracticeLog(studentToken, {
        practiceDate: logDate,
        durationMinutes: Number(logMinutes),
        practiceType: logType,
        title: logTitle.trim(),
        notes: logNotes.trim() || undefined,
      });
      setLogTitle('');
      setLogNotes('');
      setShowLogForm(false);
      setLogMsg('Self-practice logged successfully.');
      await loadBundle();
    } catch (err: any) {
      setError(err?.message || 'Failed to log self-practice.');
    } finally {
      setSavingLog(false);
    }
  };

  const handleLocationCheckIn = (sessionId: string) => {
    setCheckInError(null);
    setCheckInMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCheckInError('Your browser does not support GPS location check-in.');
      return;
    }
    setCheckingInSessionId(sessionId);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await getApiClient().performStudentLocationCheckIn(
            studentToken,
            sessionId,
            {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: pos.coords.accuracy,
            }
          );
          if (res.attendanceMarked) {
            setCheckInMessage(res.message);
            onAttendanceUpdated?.();
            await loadBundle();
          } else {
            setCheckInError(res.message);
          }
        } catch (err: any) {
          setCheckInError(err?.message || 'Location check-in failed.');
        } finally {
          setCheckingInSessionId(null);
        }
      },
      (geoErr) => {
        setCheckingInSessionId(null);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setCheckInError('Location permission denied. Enable location access to check in, or ask your instructor.');
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          setCheckInError('GPS position is currently unavailable on this device.');
        } else {
          setCheckInError('Location check-in timed out. Please try again.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const physicalSessions = upcomingSessions.filter(
    (s) => (s.deliveryMode === 'OFFLINE' || s.deliveryMode === 'HYBRID') && s.status !== 'CANCELLED' && s.status !== 'COMPLETED'
  );

  if (loading && !bundle) {
    return (
      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 space-y-3 dark:border-stone-800 dark:bg-stone-900">
        <div className="yoga-skeleton h-5 w-52 rounded-lg" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="yoga-skeleton h-36 rounded-2xl" />
          <div className="yoga-skeleton h-36 rounded-2xl" />
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Practice tracking, recordings and rewards" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
          Practice, Recordings &amp; Rewards
        </h2>
        <button
          type="button"
          onClick={() => void loadBundle()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}
      {logMsg && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {logMsg}
        </div>
      )}

      {/* Location-Assisted Check-In (explicit one-time permission only) */}
      {physicalSessions.length > 0 && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-emerald-700" />
            <h3 className="text-sm font-semibold">Studio Location Check-In (Optional)</h3>
          </div>
          <p className="text-xs text-stone-500">
            One-time GPS check-in for physical classes when enabled by your studio. No background location tracking is used.
          </p>
          {checkInError && <p role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{checkInError}</p>}
          {checkInMessage && <p role="status" className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{checkInMessage}</p>}
          <div className="flex flex-wrap gap-2">
            {physicalSessions.slice(0, 4).map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={checkingInSessionId === s.id}
                onClick={() => handleLocationCheckIn(s.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
              >
                <MapPin className="h-3.5 w-3.5" />
                {checkingInSessionId === s.id ? 'Checking GPS…' : `Check in: ${s.title}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {bundle && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Practice Tracking */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4 dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-orange-600" />
                <h3 className="text-sm font-semibold">Practice Tracking &amp; Streaks</h3>
              </div>
              {bundle.settings.selfPracticeEnabled && (
                <button
                  type="button"
                  onClick={() => setShowLogForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-semibold hover:bg-stone-50 dark:border-stone-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Log Practice
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-3 transition-colors hover:border-emerald-300 dark:border-stone-700/60 dark:bg-stone-800">
                <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">This Week</p>
                <p className="mt-0.5 text-lg font-bold text-stone-900 dark:text-stone-100">{bundle.practice.weeklyMinutes}m</p>
              </div>
              <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-3 transition-colors hover:border-emerald-300 dark:border-stone-700/60 dark:bg-stone-800">
                <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">This Month</p>
                <p className="mt-0.5 text-lg font-bold text-stone-900 dark:text-stone-100">{bundle.practice.monthlyMinutes}m</p>
              </div>
              <div className="rounded-xl border border-orange-200/80 bg-orange-50/60 p-3 transition-colors hover:border-orange-300 dark:border-orange-900/50 dark:bg-orange-950/30">
                <p className="text-[10px] font-medium uppercase tracking-wide text-orange-700 dark:text-orange-300">Current Streak</p>
                <p className="mt-0.5 text-lg font-bold text-orange-800 dark:text-orange-200">{bundle.practice.currentStreakDays}d</p>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 transition-colors hover:border-emerald-300 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <p className="text-[10px] font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Best Streak</p>
                <p className="mt-0.5 text-lg font-bold text-emerald-800 dark:text-emerald-200">{bundle.practice.bestStreakDays}d</p>
              </div>
            </div>

            {showLogForm && (
              <form onSubmit={handleLogPractice} className="space-y-2.5 rounded-xl border border-stone-200 p-3 dark:border-stone-700">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    required
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    className="rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                  <input
                    type="number"
                    min={1}
                    max={600}
                    required
                    value={logMinutes}
                    onChange={(e) => setLogMinutes(Number(e.target.value))}
                    placeholder="Minutes"
                    className="rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    minLength={2}
                    placeholder="Practice title (e.g. Sun Salutations)"
                    value={logTitle}
                    onChange={(e) => setLogTitle(e.target.value)}
                    className="rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                  <select
                    value={logType}
                    onChange={(e) => setLogType(e.target.value as any)}
                    className="rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                  >
                    <option value="SELF_PRACTICE">Self Practice</option>
                    <option value="SEQUENCE_REPLAY">Sequence Replay</option>
                    <option value="PRANAYAMA">Pranayama</option>
                    <option value="MEDITATION">Meditation</option>
                    <option value="STRENGTH">Strength</option>
                    <option value="MOBILITY">Mobility</option>
                  </select>
                </div>
                <input
                  type="text"
                  placeholder="Optional notes"
                  value={logNotes}
                  onChange={(e) => setLogNotes(e.target.value)}
                  className="w-full rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                />
                <button
                  type="submit"
                  disabled={savingLog}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {savingLog ? 'Saving…' : 'Save Practice Entry'}
                </button>
              </form>
            )}

            {bundle.practice.entries.length === 0 ? (
              <p className="py-4 text-center text-xs text-stone-500">
                No completed classes or self-practice entries yet.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100 text-xs max-h-56 overflow-y-auto dark:divide-stone-800">
                {bundle.practice.entries.slice(0, 12).map((e) => (
                  <li key={`${e.source}-${e.id}`} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{e.title}</p>
                      <p className="text-[11px] text-stone-500">
                        {e.practiceDate} · {e.source === 'CLASS_ATTENDANCE' ? 'Studio Class' : e.practiceType.replaceAll('_', ' ')}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-stone-600">{e.durationMinutes} min</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Class Recordings + Rewards */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-2">
                <PlayCircle className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-semibold">Class Recordings</h3>
              </div>
              {!bundle.settings.recordingsEnabled ? (
                <p className="text-xs text-stone-500">Class recordings are disabled by your studio.</p>
              ) : bundle.recordings.length === 0 ? (
                <p className="text-xs text-stone-500">
                  No class recordings are available for your enrolled batches yet.
                  {!bundle.egressConfigured && ' (Automatic LiveKit recording storage is not configured in this environment.)'}
                </p>
              ) : (
                <div className="space-y-3">
                  {bundle.recordings.map((r) => (
                    <div key={r.id} className="rounded-xl border border-stone-200 p-3 text-xs space-y-1.5 dark:border-stone-700">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{r.title}</span>
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold dark:bg-stone-800">
                          {r.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-500">
                        {r.batchName ? `${r.batchName} · ` : ''}
                        {r.instructorName ? `${r.instructorName} · ` : ''}
                        {r.durationSeconds ? `${Math.round(r.durationSeconds / 60)} min` : 'Duration N/A'}
                      </p>
                      {r.status === 'READY' && r.mediaUrl ? (
                        <video controls className="mt-1 w-full rounded-lg bg-black max-h-48" src={r.mediaUrl} />
                      ) : r.status === 'PROCESSING' ? (
                        <p className="text-[11px] text-amber-700">Recording is processing…</p>
                      ) : (
                        <p className="text-[11px] text-rose-600">{r.failureReason || 'Recording unavailable.'}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-semibold">Badges &amp; Milestones</h3>
              </div>
              {!bundle.settings.rewardsEnabled ? (
                <p className="text-xs text-stone-500">Rewards and badges are currently turned off by your studio.</p>
              ) : bundle.rewards.length === 0 ? (
                <p className="text-xs text-stone-500">
                  Attend classes or log your practice to earn consistency badges!
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {bundle.rewards.map((b) => (
                    <div key={b.id} className="rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/80 to-white p-3.5 text-xs shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-sm dark:border-amber-900/60 dark:from-amber-950/40 dark:to-stone-900">
                      <p className="font-semibold text-amber-950 dark:text-amber-100">{b.badgeTitle}</p>
                      <p className="mt-0.5 text-[11px] text-amber-900/80 dark:text-amber-200/80">{b.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
