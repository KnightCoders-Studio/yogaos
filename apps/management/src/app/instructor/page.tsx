'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { TeacherYttcClasses } from '../../components/yttc-schedule';
import { getApiClient } from '@yogaos/api-client';
import type {
  InstructorBatchSummary,
  InstructorHubResponse,
  InstructorHubSession,
  MyInstructorPayrollResponse,
} from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { AttendanceDueBanner } from '../../components/attendance-due-banner';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Button,
  Badge,
} from '@yogaos/ui';
import {
  Calendar,
  Clock,
  Play,
  Users,
  Award,
  CheckCircle2,
  Wallet,
  Video,
  Layers,
  RefreshCw,
  AlertCircle,
  BookOpen,
  ArrowRight,
  ClipboardCheck,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  extractConductorSessionId,
  formatSessionDateLabel,
  formatSessionTimeRange,
  getNextTeacherClass,
  getStatusBadgeVariant,
  getTeacherSessionActionFlags,
} from '../../lib/teacher-session-actions';

const CATEGORY_LABELS: Record<string, string> = {
  YTTC: 'YTTC',
  PRACTICING: 'Practicing',
  THERAPY: 'Therapy',
  OTHER: 'Other',
};

export default function InstructorHubPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, activeTenantId, activeRole, token } = useAuth();
  const requestedInstructorId = searchParams.get('instructorId');
  const isDelegatedMode = Boolean(
    activeRole === 'OWNER' &&
      requestedInstructorId &&
      user &&
      requestedInstructorId !== user.id
  );
  const targetInstructorId = isDelegatedMode ? requestedInstructorId! : null;
  const [hub, setHub] = useState<InstructorHubResponse | null>(null);
  const [payroll, setPayroll] = useState<MyInstructorPayrollResponse | null>(null);
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [launchingSessionId, setLaunchingSessionId] = useState<string | null>(null);

  // Profile form state (draft preserved across tab switches)
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [certificationsText, setCertificationsText] = useState('');
  const [stylesText, setStylesText] = useState('');
  const [profileDirty, setProfileDirty] = useState(false);

  type TeacherTabId = 'overview' | 'schedule' | 'batches' | 'earnings' | 'account';
  const [activeTab, setActiveTab] = useState<TeacherTabId>('overview');

  useEffect(() => {
    const resolveHashTab = (raw: string): TeacherTabId => {
      const h = raw.replace(/^#/, '');
      if (h === 'account' || h === 'instructor-profile') return 'account';
      if (h === 'schedule') return 'schedule';
      if (h === 'batches' || h === 'my-batches' || h === 'assigned-courses') return 'batches';
      if (h === 'earnings' && !isDelegatedMode) return 'earnings';
      return 'overview';
    };
    const syncHash = () => setActiveTab(resolveHashTab(window.location.hash));
    syncHash();
    window.addEventListener('hashchange', syncHash);
    window.addEventListener('popstate', syncHash);
    return () => {
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('popstate', syncHash);
    };
  }, [isDelegatedMode]);

  const selectTab = useCallback((tab: TeacherTabId) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const base = `${window.location.pathname}${window.location.search}`;
      const nextUrl = tab === 'overview' ? base : `${base}#${tab}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
        window.history.pushState(null, '', nextUrl);
      }
    }
  }, []);

  const canManageTeaching =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'INSTRUCTOR' ||
    activeRole === 'THERAPIST';

  const loadHub = useCallback(async () => {
    if (!activeTenantId || !token) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [data, org] = await Promise.all([
        targetInstructorId
          ? client.getDelegatedInstructorHub(targetInstructorId)
          : client.getInstructorHub(),
        client.getOrganizationSettings().catch(() => null),
      ]);
      setHub(data);
      if (org?.timezone) setTimezone(org.timezone);
      if (!profileDirty) {
        setDisplayName(
          data.profile?.displayName || (targetInstructorId ? '' : user?.fullName || '')
        );
        setBio(data.profile?.bio || '');
        setCertificationsText((data.profile?.certifications || []).join(', '));
        setStylesText((data.profile?.teachingStyles || []).join(', '));
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load instructor hub.');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, user?.fullName, targetInstructorId, profileDirty]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  // Deferred fetch: load payroll only when Earnings tab is opened in SELF mode
  useEffect(() => {
    if (activeTab !== 'earnings' || isDelegatedMode || !activeTenantId || !token || payroll || payrollLoading) {
      return;
    }
    let cancelled = false;
    setPayrollLoading(true);
    const client = getApiClient();
    client.setAuthToken(token);
    client.setTenantId(activeTenantId);
    client
      .getMyInstructorPayroll()
      .then((res) => {
        if (!cancelled) setPayroll(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPayrollLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, isDelegatedMode, activeTenantId, token, payroll, payrollLoading]);

  const handleStatusChange = async (
    session: InstructorHubSession,
    nextStatus: 'IN_PROGRESS' | 'COMPLETED'
  ) => {
    if (!activeTenantId || !token || busySessionId) return;
    setBusySessionId(session.id);
    setActionError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.updateSession(session.id, { status: nextStatus });
      setMessage(
        nextStatus === 'IN_PROGRESS'
          ? `Started "${session.title || session.classTypeName}".`
          : `Completed "${session.title || session.classTypeName}".`
      );
      await loadHub();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update class status.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleLaunchSequence = async (session: InstructorHubSession) => {
    if (!activeTenantId || !token || launchingSessionId) return;
    if (!session.attachedSequenceVersionId) {
      setActionError(
        'No published Studio V3 sequence is attached to this class. Ask a manager to attach one in the Calendar.'
      );
      return;
    }
    setLaunchingSessionId(session.id);
    setActionError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.launchConductorV2ForClassSession(session.id);
      const conductorId = extractConductorSessionId(res);
      if (!conductorId) {
        throw new Error('Sequence player session could not be resolved.');
      }
      router.push(`/conductor-v2/${conductorId}`);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to launch sequence playback.');
      setLaunchingSessionId(null);
    }
  };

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
      const profilePayload = {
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
      };
      if (targetInstructorId) {
        await client.updateTeacherProfile(targetInstructorId, profilePayload);
      } else {
        await client.updateInstructorProfile(profilePayload);
      }
      setProfileDirty(false);
      setMessage('Instructor profile updated.');
      await loadHub();
    } catch (err: any) {
      setError(err?.message || 'Failed to save instructor profile.');
    } finally {
      setSaving(false);
    }
  };

  const todaySessions = hub?.todaySessions ?? [];
  const upcomingSessions = hub?.upcomingSessions ?? [];
  const myBatches: InstructorBatchSummary[] = hub?.myBatches ?? [];
  const recentCompleted = hub?.recentCompletedSessions ?? [];

  const nextClass = useMemo(
    () => getNextTeacherClass(todaySessions, upcomingSessions),
    [todaySessions, upcomingSessions]
  );

  // Exclude today's classes from upcoming list so rows aren't duplicated
  const todayIds = useMemo(() => new Set(todaySessions.map((s) => s.id)), [todaySessions]);
  const laterUpcomingSessions = useMemo(
    () => upcomingSessions.filter((s) => !todayIds.has(s.id)),
    [upcomingSessions, todayIds]
  );

  if (!user || !activeTenantId) {
    return (
      <div className="py-12 text-center text-sm text-stone-500 dark:text-stone-400">
        Sign in and select a studio to view your Teacher Dashboard.
      </div>
    );
  }

  const renderSessionActions = (session: InstructorHubSession, compact = false) => {
    const flags = getTeacherSessionActionFlags(session, canManageTeaching);
    const isBusy = busySessionId === session.id;
    const isLaunching = launchingSessionId === session.id;
    const size = compact ? 'sm' : 'sm';
    const btnClass = compact ? 'h-8 text-xs' : 'h-8 text-xs';

    return (
      <div className="flex flex-wrap items-center gap-2">
        {(activeRole === 'OWNER' || (activeRole === 'INSTRUCTOR' && session.instructorId === user?.id)) && !['COMPLETED','CANCELLED'].includes(session.status) && (
          <details className="rounded border p-2 text-xs">
            <summary className="cursor-pointer font-medium">Student Access</summary>
            {(['classTimeAccess','viewSequence','livePresentation'] as const).map((key,i)=>(
              <label key={key} className="flex gap-2 mt-2">
                <input type="checkbox" disabled={isBusy} checked={session.studentAccessConfig?.[key] ?? true} onChange={async e=>{
                  setBusySessionId(session.id);
                  try {
                    await getApiClient().updateSession(session.id,{studentAccessConfig:{...(session.studentAccessConfig ?? {classTimeAccess:true,viewSequence:true,livePresentation:true}),[key]:e.target.checked}});
                    await loadHub();
                  } catch(err:any){setActionError(err.message);} finally {setBusySessionId(null);}
                }}/>
                {['Class-Time Access','View Sequence','Live Presentation'][i]}
              </label>
            ))}
          </details>
        )}
        {flags.canStart && (
          <Button
            variant="primary"
            size={size}
            className={btnClass}
            disabled={isBusy || isLaunching}
            onClick={() => void handleStatusChange(session, 'IN_PROGRESS')}
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 mr-1" />
            )}
            Start Class
          </Button>
        )}

        {flags.canComplete && (
          <Button
            variant="outline"
            size={size}
            className={`${btnClass} border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-950/40`}
            disabled={isBusy || isLaunching}
            onClick={() => void handleStatusChange(session, 'COMPLETED')}
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
            )}
            Complete Class
          </Button>
        )}

        {flags.canLaunchSequence && (
          <Button
            variant="outline"
            size={size}
            className={btnClass}
            disabled={isLaunching || isBusy}
            onClick={() => void handleLaunchSequence(session)}
          >
            {isLaunching ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <BookOpen className="h-3.5 w-3.5 mr-1" />
            )}
            {session.conductorV2SessionId ? 'Resume Sequence' : 'Launch Sequence'}
          </Button>
        )}

        {flags.canJoinLive && (
          <Link href={`/live/${session.id}`}>
            <Button variant="primary" size={size} className={btnClass}>
              <Video className="h-3.5 w-3.5 mr-1" />
              Live Classroom
            </Button>
          </Link>
        )}

        {flags.canTakeAttendance && (
          <Link href={`/classes/sessions/${session.id}/attendance`}>
            <Button variant="outline" size={size} className={btnClass}>
              <ClipboardCheck className="h-3.5 w-3.5 mr-1" />
              {compact ? 'Attendance' : 'Open Attendance'}
            </Button>
          </Link>
        )}

        {!compact && session.batchId && (
          <Link href={`/classes/batches/${session.batchId}?tab=calendar`}>
            <Button variant="outline" size={size} className={btnClass}>
              View Class
            </Button>
          </Link>
        )}
      </div>
    );
  };

  const renderSessionRow = (s: InstructorHubSession) => {
    const effectiveTitle = s.title || s.classTypeName;
    return (
      <div
        key={s.id}
        className="py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
              {effectiveTitle}
            </span>
            {s.batchName && (
              <Badge variant="outline" className="text-[11px]">
                {s.batchName}
              </Badge>
            )}
            <Badge
              variant={
                s.deliveryMode === 'ONLINE'
                  ? 'success'
                  : s.deliveryMode === 'HYBRID'
                  ? 'default'
                  : 'outline'
              }
              className="text-[11px]"
            >
              {s.deliveryMode || 'OFFLINE'}
            </Badge>
            <Badge variant={getStatusBadgeVariant(s.status)} className="text-[11px]">
              {s.status.replace('_', ' ')}
            </Badge>
            {s.isSubstitute && (
              <Badge
                variant="outline"
                className="text-[11px] border-amber-400 text-amber-800 dark:border-amber-600 dark:text-amber-300"
              >
                Substitute
              </Badge>
            )}
            {s.isMakeup && (
              <Badge
                variant="outline"
                className="text-[11px] border-sky-400 text-sky-800 dark:border-sky-600 dark:text-sky-300"
              >
                Makeup
              </Badge>
            )}
            {s.attachedSequenceVersion && (
              <Badge
                variant="outline"
                className="text-[11px] border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-300"
              >
                <BookOpen className="h-3 w-3 mr-1" />
                {s.attachedSequenceVersion.sequence.title} v{s.attachedSequenceVersion.versionNumber}
              </Badge>
            )}
          </div>
          {s.description && (
            <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-1">
              {s.description}
            </p>
          )}
          <p className="text-xs text-stone-600 dark:text-stone-400">
            {formatSessionDateLabel(s.startTimestamp, timezone)} ·{' '}
            {formatSessionTimeRange(s.startTimestamp, s.endTimestamp, timezone)} ({timezone}) ·{' '}
            {s.branchName}
          </p>
          {s.status === 'CANCELLED' && s.cancellationReason && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              Cancelled: {s.cancellationReason}
            </p>
          )}
        </div>
        <div className="shrink-0">{renderSessionActions(s, true)}</div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {isDelegatedMode && (
        <div className="flex items-center justify-between">
          <Link
            href="/teachers"
            aria-label="Exit delegated teacher view and return to Teachers"
            title={`Owner Delegated Mode — Operating Teacher Dashboard${hub?.profile?.displayName ? `: ${hub.profile.displayName}` : ''}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-700 backdrop-blur-sm transition-colors hover:bg-rose-500/25 dark:border-rose-400/30 dark:bg-rose-500/20 dark:text-rose-300 dark:hover:bg-rose-500/30"
          >
            ← Back
          </Link>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            {isDelegatedMode
              ? `${hub?.profile?.displayName || 'Selected Teacher'} — Teacher Dashboard`
              : `Welcome back, ${hub?.profile?.displayName || user.fullName || 'Teacher'}`}
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5">
            Your daily classes, assigned batches, Studio V3 playback, and attendance roster ·{' '}
            <span className="font-medium text-stone-700 dark:text-stone-300">{timezone}</span>
            {hub ? ` · ${hub.stats.totalTeachingHours} hrs taught` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadHub()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link href="/instructor/sequences">
            <Button variant="outline" size="sm">
              <Play className="h-3.5 w-3.5 mr-1.5" />
              Assigned Sequences
            </Button>
          </Link>
          <Link href="/classes/schedule">
            <Button variant="outline" size="sm">
              <Calendar className="h-3.5 w-3.5 mr-1.5" />
              Class Calendar
            </Button>
          </Link>
          <Link href="/sequences-v2">
            <Button variant="outline" size="sm">
              <BookOpen className="h-3.5 w-3.5 mr-1.5" />
              My Sequences
            </Button>
          </Link>
        </div>
      </div>

      {!isDelegatedMode && <AttendanceDueBanner />}

      {/* Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadHub()}>
            Retry
          </Button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {message}
        </div>
      )}

      {activeTab === 'overview' && (
      <div className="space-y-6 animate-tab-enter">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                Today&apos;s Sessions
              </p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
                {loading ? '—' : hub?.stats.todayCount ?? todaySessions.length}
              </p>
            </div>
            <Clock className="h-6 w-6 text-emerald-600 shrink-0" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                Upcoming Sessions
              </p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
                {loading ? '—' : hub?.stats.upcomingCount ?? upcomingSessions.length}
              </p>
            </div>
            <Calendar className="h-6 w-6 text-emerald-600 shrink-0" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                Active Batches
              </p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
                {loading ? '—' : hub?.stats.batchCount ?? myBatches.length}
              </p>
            </div>
            <Layers className="h-6 w-6 text-emerald-600 shrink-0" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                Completed Sessions
              </p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
                {loading ? '—' : hub?.stats.completedCount ?? 0}
              </p>
            </div>
            <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
          </CardContent>
        </Card>
      </div>

      {token && <TeacherYttcClasses token={token} tenantId={activeTenantId} teacherId={targetInstructorId ?? user.id} />}

      {/* Next Class Spotlight */}
      {!loading && nextClass && (
        <Card variant="sage" className="shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="success" className="text-[11px]">
                  {nextClass.status === 'IN_PROGRESS' ? 'In Progress Now' : 'Next Class'}
                </Badge>
                {nextClass.isSubstitute && (
                  <Badge
                    variant="outline"
                    className="text-[11px] border-amber-400 text-amber-800 dark:border-amber-600 dark:text-amber-300"
                  >
                    Substitute Assignment
                  </Badge>
                )}
              </div>
              <Badge variant="outline" className="text-[11px]">
                {nextClass.deliveryMode || 'OFFLINE'}
              </Badge>
            </div>
            <CardTitle className="text-xl mt-1">
              {nextClass.title || nextClass.classTypeName}
            </CardTitle>
            <CardDescription className="text-xs text-stone-600 dark:text-stone-300">
              {nextClass.batchName ? `${nextClass.batchName} · ` : ''}
              {formatSessionDateLabel(nextClass.startTimestamp, timezone)} ·{' '}
              {formatSessionTimeRange(nextClass.startTimestamp, nextClass.endTimestamp, timezone)} (
              {timezone}) · {nextClass.branchName}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {nextClass.description && (
              <p className="text-xs text-stone-600 dark:text-stone-300">{nextClass.description}</p>
            )}
            {nextClass.attachedSequenceVersion ? (
              <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white/80 px-2.5 py-1 text-xs font-medium text-emerald-900 dark:border-emerald-800 dark:bg-stone-900 dark:text-emerald-200">
                <BookOpen className="h-3.5 w-3.5" />
                <span>
                  Sequence: {nextClass.attachedSequenceVersion.sequence.title} v
                  {nextClass.attachedSequenceVersion.versionNumber}
                </span>
              </div>
            ) : (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                No published Studio V3 sequence attached to this class.
              </p>
            )}
            <div className="pt-1">{renderSessionActions(nextClass, false)}</div>
          </CardContent>
        </Card>
      )}

          {/* Overview: Today's Classes */}
          <Card>
            <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Clock className="h-4 w-4 text-emerald-700" />
                  Today&apos;s Classes
                </CardTitle>
                <CardDescription className="text-xs">
                  Manage live status, launch Studio V3 sequences, and record batch attendance.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => selectTab('schedule')}>
                Full Schedule
              </Button>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="py-6 text-center text-xs text-stone-500">
                  Loading today&apos;s schedule...
                </div>
              ) : todaySessions.length === 0 ? (
                <div className="py-6 text-center text-xs text-stone-500 dark:text-stone-400">
                  No classes scheduled for you today.
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {todaySessions.map(renderSessionRow)}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Overview: Assigned Batches Summary */}
          <Card>
            <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Layers className="h-4 w-4 text-emerald-700" />
                  Assigned Batches ({myBatches.length})
                </CardTitle>
                <CardDescription className="text-xs">
                  Quick summary of batches where you teach or cover classes.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => selectTab('batches')}>
                All Batches
              </Button>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-xs text-stone-500 py-4 text-center">Loading batches...</p>
              ) : myBatches.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-4 text-center">
                  No batches assigned to you yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {myBatches.slice(0, 3).map((b) => (
                    <div
                      key={b.id}
                      className="rounded-xl border border-stone-200 p-3 dark:border-stone-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-stone-900 dark:text-stone-100 truncate">
                          {b.name}
                        </span>
                        <Badge variant="outline">{b.deliveryMode}</Badge>
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {b.branchName} · {b.category === 'OTHER' && b.customCategoryLabel ? b.customCategoryLabel : CATEGORY_LABELS[b.category] || b.category}
                      </p>
                      <Link
                        href={`/classes/batches/${b.id}`}
                        className="inline-block text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Open Batch →
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
      </div>
      )}

      {/* Schedule Tab */}
      {activeTab === 'schedule' && (
        <div className="space-y-6 animate-tab-enter">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Teaching Schedule
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Today&apos;s classes, upcoming sessions, and recent completed classes.
              </p>
            </div>
            <Link href="/classes/schedule">
              <Button variant="outline" size="sm">
                <Calendar className="h-3.5 w-3.5 mr-1.5" />
                Open Full Studio Calendar
              </Button>
            </Link>
          </div>
          {token && <TeacherYttcClasses token={token} tenantId={activeTenantId} teacherId={targetInstructorId ?? user.id} />}
          {/* Today's Classes */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="h-4 w-4 text-emerald-700" />
                Today&apos;s Classes
              </CardTitle>
              <CardDescription className="text-xs">
                Manage live status, launch Studio V3 sequences, and record batch attendance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="py-6 text-center text-xs text-stone-500">
                  Loading today&apos;s schedule...
                </div>
              ) : todaySessions.length === 0 ? (
                <div className="py-6 text-center text-xs text-stone-500 dark:text-stone-400">
                  No classes scheduled for you today.
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {todaySessions.map(renderSessionRow)}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Upcoming Classes */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-700" />
                Upcoming Classes
              </CardTitle>
              <CardDescription className="text-xs">
                Scheduled and substitute sessions assigned to you across your studio branches.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-xs text-stone-500 py-6 text-center">Loading schedule...</p>
              ) : laterUpcomingSessions.length === 0 ? (
                <div className="py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                  {todaySessions.length > 0
                    ? 'No additional upcoming sessions beyond today.'
                    : 'No upcoming sessions assigned to you yet. Ask a Studio Manager to assign you to a batch.'}
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {laterUpcomingSessions.map(renderSessionRow)}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Assigned Courses & My Batches */}
        </div>
      )}

      {activeTab === 'batches' && (
          <section
            id="assigned-courses"
            aria-label="Assigned Courses"
            className="scroll-mt-28 space-y-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20 animate-tab-enter"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                  Assigned Courses
                </h2>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  Academy courses and assigned batches where you teach or cover substitute classes.
                </p>
              </div>
              <Link
                href="/teaching"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-stone-900 dark:text-emerald-200 dark:hover:bg-emerald-950/60 shrink-0"
              >
                <span>Assigned academy courses</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* My Batches */}
            <Card id="my-batches" className="scroll-mt-28">
              <CardHeader className="pb-2">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Layers className="h-4 w-4 text-emerald-700" />
                  My Batches
                </CardTitle>
                <CardDescription className="text-xs">
                  Batches where you are the default teacher or covering substitute classes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <p className="text-xs text-stone-500 py-6 text-center">Loading batches...</p>
                ) : myBatches.length === 0 ? (
                  <div className="py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                    No batches assigned to you yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {myBatches.map((batch) => {
                      const categoryLabel =
                        batch.category === 'OTHER' && batch.customCategoryLabel
                          ? batch.customCategoryLabel
                          : CATEGORY_LABELS[batch.category] || batch.category;
                      return (
                        <div
                          key={batch.id}
                          className="rounded-xl border border-stone-200 p-4 flex flex-col justify-between gap-3 bg-white dark:border-stone-800 dark:bg-stone-900"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="font-semibold text-sm text-stone-900 dark:text-stone-100">
                                {batch.name}
                              </h3>
                              <Badge variant="outline" className="text-[11px]">
                                {categoryLabel}
                              </Badge>
                              <Badge
                                variant={
                                  batch.deliveryMode === 'ONLINE'
                                    ? 'success'
                                    : batch.deliveryMode === 'HYBRID'
                                    ? 'default'
                                    : 'outline'
                                }
                                className="text-[11px]"
                              >
                                {batch.deliveryMode}
                              </Badge>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-stone-400">
                              {batch.branchName} · {batch.upcomingSessionCount} upcoming session
                              {batch.upcomingSessionCount === 1 ? '' : 's'}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {batch.isDefaultTeacher && (
                                <Badge variant="success" className="text-[10px]">
                                  Primary Teacher
                                </Badge>
                              )}
                              {batch.hasSubstituteSessions && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] border-amber-400 text-amber-800 dark:border-amber-600 dark:text-amber-300"
                                >
                                  Substitute Classes
                                </Badge>
                              )}
                              {batch.defaultSequenceVersion && (
                                <Badge variant="outline" className="text-[10px]">
                                  {batch.defaultSequenceVersion.sequence.title} v
                                  {batch.defaultSequenceVersion.versionNumber}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                            <Link href={`/classes/batches/${batch.id}`}>
                              <Button variant="outline" size="sm" className="h-8 text-xs">
                                View Batch
                              </Button>
                            </Link>
                            <Link href={`/classes/batches/${batch.id}?tab=calendar`}>
                              <Button variant="outline" size="sm" className="h-8 text-xs">
                                <Calendar className="h-3 w-3 mr-1" />
                                View Calendar
                              </Button>
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
      )}

      {activeTab === 'schedule' && (
        <div className="space-y-6 animate-tab-enter">
          {/* Recent Completed Sessions */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">Recent Completed Classes</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-xs text-stone-500 py-4 text-center">Loading history...</p>
              ) : recentCompleted.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-4 text-center">
                  No completed classes recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {recentCompleted.map((s) => (
                    <div
                      key={s.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-stone-900 dark:text-stone-100">
                          {s.title || s.classTypeName}
                        </span>
                        {s.batchName && <Badge variant="outline">{s.batchName}</Badge>}
                        <span className="text-stone-500 dark:text-stone-400">
                          {formatSessionDateLabel(s.startTimestamp, timezone)}
                        </span>
                      </div>
                      <Link
                        href={`/classes/sessions/${s.id}/attendance`}
                        className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        View Attendance
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Earnings & Payslips Tab */}
      {activeTab === 'earnings' && !isDelegatedMode && (
        <div className="space-y-6 animate-tab-enter">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-700" />
                My Earnings &amp; Payslips
              </CardTitle>
              <CardDescription className="text-xs">
                {payroll?.compensation
                  ? `Pay Model: ${payroll.compensation.payModel.replace('_', ' ')} • Est. this month: ₹${payroll.compensation.estimatedPayAmount.toLocaleString('en-IN')} (Paid: ₹${payroll.compensation.paidThisPeriodAmount.toLocaleString('en-IN')})${payroll.compensation.absentClasses ? ` • ${payroll.compensation.absentClasses} absent, ₹${payroll.compensation.attendanceCut.toLocaleString('en-IN')} cut` : ''}`
                  : 'Your monthly teaching compensation & payout history.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {payrollLoading ? (
                <div className="space-y-2 py-4">
                  <div className="h-10 rounded-lg bg-stone-200/70 animate-pulse dark:bg-stone-800" />
                  <div className="h-10 rounded-lg bg-stone-200/70 animate-pulse dark:bg-stone-800" />
                </div>
              ) : !payroll || payroll.payouts.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-4 text-center">
                  No payslips generated yet. Your studio manager creates monthly payslips from
                  Teacher payroll.
                </p>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {payroll.payouts.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-stone-900 dark:text-stone-100">
                          ₹{p.netAmount.toLocaleString('en-IN')} ({p.sessionsCount} classes •{' '}
                          {p.totalHours} hrs)
                        </div>
                        <div className="text-stone-500 dark:text-stone-400">
                          {new Date((Date.parse(p.periodStart) + Date.parse(p.periodEnd)) / 2).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                          {p.payoutReference ? ` • Ref: ${p.payoutReference}` : ''}
                        </div>
                      </div>
                      <Badge variant={p.status === 'PAID' ? 'success' : 'default'}>
                        {p.status === 'PAID' ? 'Paid' : p.status === 'CANCELLED' ? 'Cancelled' : 'Payment due'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Account & Instructor Profile Tab */}
      {activeTab === 'account' && (
        <div id="instructor-profile" className="max-w-2xl mx-auto space-y-4 animate-tab-enter">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Account &amp; Instructor Profile
              </h2>
              {profileDirty && <Badge variant="warning">Unsaved changes</Badge>}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => selectTab('overview')}
            >
              ← Back to Overview
            </Button>
          </div>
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
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => { setDisplayName(e.target.value); setProfileDirty(true); }}
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Certifications (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={certificationsText}
                    onChange={(e) => { setCertificationsText(e.target.value); setProfileDirty(true); }}
                    placeholder="RYT-500, Ashtanga Mysore, Yoga Alliance"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Teaching Styles (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={stylesText}
                    onChange={(e) => { setStylesText(e.target.value); setProfileDirty(true); }}
                    placeholder="Hatha, Vinyasa, Pranayama, Yin"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Bio
                  </label>
                  <textarea
                    rows={4}
                    value={bio}
                    onChange={(e) => { setBio(e.target.value); setProfileDirty(true); }}
                    placeholder="Teaching lineage, focus areas, and experience..."
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="w-full"
                  disabled={saving}
                >
                  {saving ? 'Saving Profile...' : 'Save Instructor Profile'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
