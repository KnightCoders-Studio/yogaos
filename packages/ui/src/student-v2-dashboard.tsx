'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Toast } from './toast.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card.js';
import { Badge } from './badge.js';
import { Button } from './button.js';

export type StudentV2DashboardMode = 'SELF' | 'OWNER_DELEGATED';

export interface StudentV2WeeklySlotData {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  title: string | null;
  description: string | null;
  instructorName: string | null;
  isActive: boolean;
}

export interface StudentV2EnrollmentData {
  id: string;
  batchId: string;
  batchName: string;
  batchDescription: string | null;
  category: string;
  customCategoryLabel: string | null;
  deliveryMode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  branchName: string;
  defaultTeacherName: string | null;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
  enrolledAt: string;
  startDate: string | null;
  endDate: string | null;
  pricingPackageLabel: string | null;
  weeklySlots: StudentV2WeeklySlotData[];
}

export interface StudentV2SessionData {
  id: string;
  batchId: string;
  batchName: string;
  branchName: string;
  title: string;
  description: string | null;
  instructorName: string;
  sessionDate: string;
  startTimestamp: string;
  endTimestamp: string;
  deliveryMode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  isMakeup: boolean;
  cancellationReason: string | null;
  sequenceTitle: string | null;
  canJoinLive: boolean;
  joinWindowState: 'NOT_APPLICABLE' | 'UPCOMING' | 'OPEN' | 'ENDED' | 'CANCELLED';
  canViewLivePresentation?: boolean;
  studentAccess: { classTimeAccess: boolean; viewSequence: boolean; livePresentation: boolean };
  /** The student's attendance once the class is over; null for future or cancelled classes. */
  attendanceStatus?: 'ATTENDED' | 'MISSED' | 'EXCUSED' | 'NOT_MARKED' | null;
  /** The student's own time in the video room of an online class, added up over every join. */
  onlineTime?: { joinedAt: string; lastSeenAt: string; seconds: number; joins: number; classSeconds: number } | null;
}

const timeText = (seconds: number) => {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} sec`;
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
};

/** "You were in class 42 min of 1 h", with how often the student came in and why a short stay is an absence. */
function OnlineTimeNote({ session: s }: { session: StudentV2SessionData }) {
  const t = s.onlineTime;
  if (!t) return null;
  const over = s.status === 'COMPLETED' || new Date(s.endTimestamp) <= new Date();
  return (
    <p className="font-semibold text-emerald-800 dark:text-emerald-300">
      {over ? `You were in class ${timeText(t.seconds)} of ${timeText(t.classSeconds)}` : `Your time in class so far: ${timeText(t.seconds)}`}
      {t.joins > 1 ? ` · joined ${t.joins} times` : ''}
      {over && s.attendanceStatus === 'MISSED' && t.seconds < t.classSeconds / 4 ? ' · less than a quarter of the class counts as absent' : ''}
    </p>
  );
}

export interface StudentV2AttendanceItemData {
  id: string;
  sessionInstanceId: string;
  batchId: string | null;
  batchName: string | null;
  sessionDate: string;
  sessionTitle: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
  recordedAt: string;
  notes: string | null;
}

export interface StudentProfileUpdatePayload {
  fullName?: string;
  mobilePhone?: string;
  email?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  billingAddress?: Record<string, any> | null;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
}

export interface StudentV2DashboardData {
  student: {
    id: string;
    fullName: string;
    mobilePhone: string;
    email: string | null;
    homeBranchName: string;
    dateOfBirth?: string | null;
    gender?: string | null;
    status?: string;
    joinedAt?: string;
    billingAddress?: Record<string, any> | null;
    billingStateCode?: string | null;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    emergencyContactRelation?: string;
  };
  studio: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
  };
  enrollments: StudentV2EnrollmentData[];
  upcomingSessions: StudentV2SessionData[];
  /** Classes from the last month that are over, newest first. */
  pastSessions?: StudentV2SessionData[];
  nextClass: StudentV2SessionData | null;
  attendanceHistory: StudentV2AttendanceItemData[];
  attendanceSummary: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    totalMarked: number;
  };
}

export interface StudentV2DashboardViewProps {
  mode: StudentV2DashboardMode;
  dashboard: StudentV2DashboardData | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRefresh?: () => void;
  /** SELF mode only: joins an eligible ONLINE/HYBRID session using student token */
  onJoinLiveClass?: (sessionId: string) => void;
  joiningSessionId?: string | null;
  joinError?: string | null;
  /** OWNER_DELEGATED context */
  ownerActorName?: string;
  profileHref?: string;
  ownerBackHref?: string;
  ownerLiveClassroomHref?: (sessionId: string) => string;
  ownerAttendanceHref?: (sessionId: string) => string;
  ownerBatchHref?: (batchId: string) => string;
  /** Profile edit callback (SELF -> /public/student-portal/profile, OWNER -> PATCH /students/:id) */
  onUpdateProfile?: (payload: StudentProfileUpdatePayload) => Promise<void>;
  /** SELF mode read-only Sequence & Live Presentation viewers */
  onOpenSequence?: (sessionId: string) => void;
  onOpenLivePresentation?: (sessionId: string) => void;
  /** Optional SELF-mode lazy-mounted tab slots */
  practiceSlot?: React.ReactNode;
  paymentsSlot?: React.ReactNode;
  /** Phones: shown on the overview instead of the row of tabs, for apps that have their own bottom bar. */
  phoneMenuSlot?: React.ReactNode;
  admissionsSlot?: React.ReactNode;
  /** Studio classes (regular & fixed-duration) with fee plans and the student's own fees. */
  classesSlot?: React.ReactNode;
  /** Studio shop: products and the student's own orders. */
  shopSlot?: React.ReactNode;
  attendanceExtrasSlot?: React.ReactNode;
  onTabChange?: (tabId: StudentModuleBarId) => void;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CATEGORY_LABELS: Record<string, string> = {
  YTTC: 'YTTC',
  PRACTICING: 'Practicing',
  THERAPY: 'Therapy',
  OTHER: 'Other',
};

function formatDate(iso: string, tz: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: tz,
    });
  } catch {
    return new Date(iso).toLocaleDateString('en-IN');
  }
}

function formatTimeRange(startIso: string, endIso: string, tz: string): string {
  try {
    const start = new Date(startIso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: tz,
    });
    const end = new Date(endIso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: tz,
    });
    return `${start} – ${end}`;
  } catch {
    return `${new Date(startIso).toLocaleTimeString('en-IN')} – ${new Date(endIso).toLocaleTimeString('en-IN')}`;
  }
}

function sessionStatusVariant(
  status: StudentV2SessionData['status']
): 'success' | 'default' | 'outline' | 'destructive' {
  if (status === 'IN_PROGRESS') return 'success';
  if (status === 'COMPLETED') return 'default';
  if (status === 'CANCELLED') return 'destructive';
  return 'outline';
}

function joinStateMessage(s: StudentV2SessionData): string {
  if (s.status === 'CANCELLED' || s.joinWindowState === 'CANCELLED') return 'Cancelled';
  if (s.deliveryMode === 'OFFLINE' || s.joinWindowState === 'NOT_APPLICABLE') return 'In-studio class';
  if (s.joinWindowState === 'ENDED' || s.status === 'COMPLETED') return 'Class ended';
  if (s.joinWindowState === 'UPCOMING') return 'Join Class appears when your teacher starts the class';
  return 'Ready to join';
}

export type StudentModuleBarId =
  | 'v2-dashboard'
  | 'v2-batches'
  | 'v2-calendar'
  | 'v2-attendance'
  | 'v2-resources'
  | 'v2-payments'
  | 'v2-admissions'
  | 'v2-classes'
  | 'v2-shop'
  | 'v2-account';

export function StudentV2DashboardView({
  mode,
  dashboard,
  loading = false,
  error = null,
  onRetry,
  onRefresh,
  onJoinLiveClass,
  joiningSessionId = null,
  joinError = null,
  ownerActorName,
  profileHref,
  ownerBackHref,
  ownerLiveClassroomHref,
  ownerAttendanceHref,
  ownerBatchHref,
  onUpdateProfile,
  onOpenSequence,
  onOpenLivePresentation,
  practiceSlot,
  paymentsSlot,
  phoneMenuSlot,
  admissionsSlot,
  classesSlot,
  shopSlot,
  attendanceExtrasSlot,
  onTabChange,
}: StudentV2DashboardViewProps) {
  const tz = dashboard?.studio.timezone || 'Asia/Kolkata';
  const [activeSection, setActiveSection] = useState<StudentModuleBarId>('v2-dashboard');

  const navItems = useMemo<{ id: StudentModuleBarId; label: string }[]>(() => {
    const base: { id: StudentModuleBarId; label: string }[] = [
      { id: 'v2-dashboard', label: 'Overview' },
      { id: 'v2-batches', label: 'My Batches' },
      ...(classesSlot !== undefined ? [{ id: 'v2-classes' as StudentModuleBarId, label: 'Classes & fees' }] : []),
      { id: 'v2-calendar', label: 'Calendar' },
      { id: 'v2-attendance', label: 'Attendance' },
      { id: 'v2-resources', label: practiceSlot !== undefined ? 'Practice' : 'Practice Resources' },
    ];
    if (shopSlot !== undefined) base.push({ id: 'v2-shop', label: 'Shop' });
    if (paymentsSlot !== undefined) base.push({ id: 'v2-payments', label: 'Payments' });
    if (admissionsSlot !== undefined) base.push({ id: 'v2-admissions', label: 'Admissions' });
    base.push({ id: 'v2-account', label: 'Account' });
    return base;
  }, [practiceSlot, paymentsSlot, admissionsSlot, classesSlot, shopSlot]);

  useEffect(() => {
    const resolveHash = (raw: string): StudentModuleBarId => {
      const h = raw.replace(/^#/, '');
      if (h === 'v2-profile' || h === 'v2-account' || h === 'account') return 'v2-account';
      if (h === 'v2-batches') return 'v2-batches';
      if ((h === 'v2-classes' || h === 'classes' || h === 'fees') && classesSlot !== undefined) return 'v2-classes';
      if (h === 'v2-calendar' || h === 'booked-week') return 'v2-calendar';
      if (h === 'v2-attendance') return 'v2-attendance';
      if (h === 'v2-resources' || h === 'practice' || h === 'rewards' || h === 'learning') return 'v2-resources';
      if ((h === 'v2-shop' || h === 'shop') && shopSlot !== undefined) return 'v2-shop';
      if ((h === 'v2-payments' || h === 'payment-history') && paymentsSlot !== undefined) return 'v2-payments';
      if ((h === 'v2-admissions' || h === 'my-applications' || h === 'opportunities') && admissionsSlot !== undefined) return 'v2-admissions';
      return 'v2-dashboard';
    };
    const syncHash = () => {
      const next = resolveHash(window.location.hash);
      setActiveSection(next);
      onTabChange?.(next);
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    window.addEventListener('popstate', syncHash);
    return () => {
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('popstate', syncHash);
    };
  }, [paymentsSlot, admissionsSlot, classesSlot, shopSlot, onTabChange]);

  const selectSection = (id: StudentModuleBarId) => {
    setActiveSection(id);
    onTabChange?.(id);
    if (typeof window !== 'undefined') {
      const base = `${window.location.pathname}${window.location.search}`;
      const nextUrl = id === 'v2-dashboard' ? base : `${base}#${id}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
        window.history.pushState(null, '', nextUrl);
      }
    }
  };

  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [formFullName, setFormFullName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formDob, setFormDob] = useState('');
  const [formGender, setFormGender] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formEmergencyName, setFormEmergencyName] = useState('');
  const [formEmergencyRelation, setFormEmergencyRelation] = useState('');
  const [formEmergencyPhone, setFormEmergencyPhone] = useState('');

  const openProfileEdit = () => {
    if (!dashboard) return;
    const s = dashboard.student;
    setProfileError(null);
    setProfileSuccess(null);
    setFormFullName(s.fullName || '');
    setFormPhone(s.mobilePhone || '');
    setFormEmail(s.email || '');
    setFormDob(s.dateOfBirth || '');
    setFormGender(s.gender || '');
    const addr = s.billingAddress;
    setFormAddress(
      addr && typeof addr === 'object'
        ? [addr.street, addr.city, addr.state, addr.postalCode].filter(Boolean).join(', ')
        : ''
    );
    setFormEmergencyName(s.emergencyContactName || '');
    setFormEmergencyRelation(s.emergencyContactRelation || '');
    setFormEmergencyPhone(s.emergencyContactPhone || '');
    setEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateProfile || savingProfile) return;
    setSavingProfile(true);
    setProfileError(null);
    setProfileSuccess(null);
    try {
      await onUpdateProfile({
        fullName: formFullName.trim(),
        mobilePhone: formPhone.trim(),
        email: formEmail.trim() || null,
        dateOfBirth: formDob.trim() || null,
        gender: formGender.trim() || null,
        billingAddress: formAddress.trim() ? { street: formAddress.trim() } : null,
        emergencyContactName: formEmergencyName.trim() || undefined,
        emergencyContactRelation: formEmergencyRelation.trim() || undefined,
        emergencyContactPhone: formEmergencyPhone.trim() || undefined,
      });
      setEditingProfile(false);
      setProfileSuccess('Profile updated successfully.');
    } catch (err: any) {
      setProfileError(err?.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const studentInitials = useMemo(() => {
    const parts = (dashboard?.student.fullName || 'S').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [dashboard?.student.fullName]);

  const formattedAddress = useMemo(() => {
    const addr = dashboard?.student.billingAddress;
    if (!addr || typeof addr !== 'object') return null;
    const text = [addr.street, addr.line1, addr.city, addr.state, addr.postalCode]
      .filter(Boolean)
      .join(', ');
    return text || null;
  }, [dashboard?.student.billingAddress]);

  const activeBatchesCount = useMemo(
    () => (dashboard?.enrollments ?? []).filter((e) => e.status === 'ACTIVE').length,
    [dashboard?.enrollments]
  );

  const activeUpcomingCount = useMemo(
    () =>
      (dashboard?.upcomingSessions ?? []).filter(
        (s) => s.status !== 'CANCELLED' && s.status !== 'COMPLETED'
      ).length,
    [dashboard?.upcomingSessions]
  );

  const groupedSessions = useMemo(() => {
    const byId = new Map<string, StudentV2SessionData>();
    for (const s of [...(dashboard?.pastSessions ?? []), ...(dashboard?.upcomingSessions ?? [])]) byId.set(s.id, s);
    const groups = new Map<string, StudentV2SessionData[]>();
    for (const s of byId.values()) {
      const list = groups.get(s.sessionDate) ?? [];
      list.push(s);
      groups.set(s.sessionDate, list);
    }
    for (const list of groups.values()) list.sort((a, b) => a.startTimestamp.localeCompare(b.startTimestamp));
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [dashboard?.upcomingSessions, dashboard?.pastSessions]);

  // Calendar layout the student picked: 'box' (cards) or 'list' (by date). Remembered on this device.
  const [calendarView, setCalendarView] = useState<'box' | 'list'>('list');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('yogaos_calendar_view');
      if (saved === 'box' || saved === 'list') setCalendarView(saved);
    } catch { /* ignore */ }
  }, []);
  const chooseCalendarView = (v: 'box' | 'list') => {
    setCalendarView(v);
    try { window.localStorage.setItem('yogaos_calendar_view', v); } catch { /* ignore */ }
  };

  // Which dates the calendar shows: everything, this month, next month, or up to a chosen date.
  const [calendarRange, setCalendarRange] = useState<'all' | 'past' | 'this-month' | 'next-month' | 'until'>('all');
  const [calendarUntil, setCalendarUntil] = useState('');
  const calendarToday = useMemo(() => {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { return new Date().toISOString().slice(0, 10); }
  }, [tz]);
  const monthKeys = useMemo(() => {
    const [y, m] = calendarToday.split('-').map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const label = (key: string) => {
      try { return new Date(`${key}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' }); } catch { return key; }
    };
    return { thisMonth: calendarToday.slice(0, 7), nextMonth: next, thisLabel: label(calendarToday.slice(0, 7)), nextLabel: label(next) };
  }, [calendarToday]);
  const visibleSessionGroups = useMemo(() => {
    if (calendarRange === 'past') {
      // Newest first: what the student attended or missed.
      return groupedSessions
        .map(([dateKey, items]) => [dateKey, items.filter((x) => x.attendanceStatus)] as [string, StudentV2SessionData[]])
        .filter(([, items]) => items.length > 0)
        .reverse();
    }
    return groupedSessions.filter(([dateKey]) => {
    if (calendarRange === 'this-month') return dateKey.startsWith(monthKeys.thisMonth);
    if (calendarRange === 'next-month') return dateKey.startsWith(monthKeys.nextMonth);
    if (calendarRange === 'until' && calendarUntil) return dateKey >= calendarToday && dateKey <= calendarUntil;
    return dateKey >= calendarToday;
  });
  }, [groupedSessions, calendarRange, calendarUntil, monthKeys, calendarToday]);
  const pastSummary = useMemo(() => {
    const c = { ATTENDED: 0, MISSED: 0, EXCUSED: 0, NOT_MARKED: 0 };
    for (const [, items] of groupedSessions) for (const x of items) if (x.attendanceStatus) c[x.attendanceStatus]++;
    return c;
  }, [groupedSessions]);
  const visibleSessionCount = visibleSessionGroups.reduce((n, [, items]) => n + items.length, 0);

  const sequenceResources = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ sessionId: string; title: string; batchName: string; sequenceTitle: string; date: string }> = [];
    for (const s of dashboard?.upcomingSessions ?? []) {
      if (!s.studentAccess.viewSequence || !s.sequenceTitle || s.status === 'CANCELLED') continue;
      const key = `${s.batchId}:${s.sequenceTitle}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        sessionId: s.id,
        title: s.title,
        batchName: s.batchName,
        sequenceTitle: s.sequenceTitle,
        date: s.sessionDate,
      });
    }
    return items;
  }, [dashboard?.upcomingSessions]);


  const renderSessionActions = (s: StudentV2SessionData) => (
    mode === 'SELF' ? (
                              <>
                                {s.studentAccess.classTimeAccess && s.canJoinLive && onJoinLiveClass ? (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={joiningSessionId === s.id}
                                    onClick={() => onJoinLiveClass(s.id)}
                                  >
                                    {joiningSessionId === s.id ? 'Joining…' : 'Join Class'}
                                  </Button>
                                ) : s.studentAccess.classTimeAccess ? (
                                  <span className="text-[11px] text-stone-500">
                                    {joinStateMessage(s)}
                                  </span>
                                ) : null}
                                {s.studentAccess.viewSequence && s.sequenceTitle && s.status !== 'CANCELLED' && onOpenSequence && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onOpenSequence(s.id)}
                                  >
                                    Sequence
                                  </Button>
                                )}
                                {s.canViewLivePresentation && s.sequenceTitle && s.status !== 'CANCELLED' && onOpenLivePresentation && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onOpenLivePresentation(s.id)}
                                  >
                                    Live View
                                  </Button>
                                )}
                              </>
                            ) : (
                              <>
                                {ownerAttendanceHref && (
                                  <a href={ownerAttendanceHref(s.id)}>
                                    <Button size="sm" variant="outline">
                                      Attendance
                                    </Button>
                                  </a>
                                )}
                                {s.deliveryMode !== 'OFFLINE' &&
                                  s.status !== 'CANCELLED' &&
                                  ownerLiveClassroomHref && (
                                    <a href={ownerLiveClassroomHref(s.id)}>
                                      <Button size="sm" variant="outline">
                                        Host Room
                                      </Button>
                                    </a>
                                  )}
                              </>
                            )
  );
  const lastOnline = dashboard?.pastSessions?.find((s) => s.onlineTime);
  const attendanceBadge = (s: StudentV2SessionData, big = false) => {
    if (!s.attendanceStatus) return null;
    const look = {
      ATTENDED: ['✓ Attended', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'],
      MISSED: ['✗ Missed', 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'],
      EXCUSED: ['Excused', 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'],
      NOT_MARKED: ['Attendance not marked yet', 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'],
    }[s.attendanceStatus];
    return <span className={`inline-flex items-center rounded-full font-bold ${big ? 'px-2.5 py-1 text-[11px]' : 'px-2 py-0.5 text-[10px]'} ${look[1]}`}>{look[0]}</span>;
  };
  const renderSessionDetails = (s: StudentV2SessionData, withAttendance = true) => (
    <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {withAttendance && attendanceBadge(s)}
                              <span className="font-semibold text-stone-900 dark:text-stone-100">
                                {s.title}
                              </span>
                              <Badge variant="outline" className="text-[10px]">
                                {s.batchName}
                              </Badge>
                              <Badge variant="outline" className="text-[10px]">
                                {s.deliveryMode}
                              </Badge>
                              <Badge variant={sessionStatusVariant(s.status)} className="text-[10px]">
                                {s.status.replace('_', ' ')}
                              </Badge>
                              {s.isMakeup && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] border-sky-400 text-sky-800"
                                >
                                  Makeup
                                </Badge>
                              )}
                            </div>
                            <p className="text-stone-500 dark:text-stone-400">
                              {formatTimeRange(s.startTimestamp, s.endTimestamp, tz)} ·{' '}
                              {s.instructorName} · {s.branchName}
                              {s.sequenceTitle ? ` · ${s.sequenceTitle}` : ''}
                            </p>
                            <OnlineTimeNote session={s} />
                            {s.status === 'CANCELLED' && s.cancellationReason && (
                              <p className="text-rose-600 dark:text-rose-400">
                                Cancelled: {s.cancellationReason}
                              </p>
                            )}
                          </div>
  );
  const calendarTile = (iso: string, size: 'sm' | 'lg' = 'sm') => {
    const part = (o: Intl.DateTimeFormatOptions) => {
      try { return new Date(iso).toLocaleDateString('en-IN', { ...o, timeZone: tz }); } catch { return ''; }
    };
    return (
      <div className={`shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-white text-center shadow-sm dark:border-stone-700 dark:bg-stone-900 ${size === 'lg' ? 'w-14 sm:w-16' : 'w-11 sm:w-12'}`}>
        <div className="bg-emerald-700 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">{part({ month: 'short' })}</div>
        <div className={`font-bold leading-none text-stone-900 dark:text-stone-100 ${size === 'lg' ? 'pt-1.5 text-2xl' : 'pt-1 text-lg'}`}>{part({ day: 'numeric' })}</div>
        <div className="pb-1 text-[10px] font-semibold uppercase text-stone-500">{part({ weekday: 'short' })}</div>
      </div>
    );
  };

  return (
    <div id="v2-dashboard" className="scroll-mt-28 space-y-6">
      {/* Owner Delegated Back Button (replaces bulky banner) */}
      {mode === 'OWNER_DELEGATED' && (
        <div className="flex items-center justify-between">
          <a
            href={ownerBackHref || '/students'}
            aria-label="Exit delegated student view and return to Students"
            title={`Owner Delegated View — Student Dashboard${dashboard ? `: ${dashboard.student.fullName}` : ''}${ownerActorName ? ` (${ownerActorName})` : ''}. No student session token is forged.`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-700 backdrop-blur-sm transition-colors hover:bg-rose-500/25 dark:border-rose-400/30 dark:bg-rose-500/20 dark:text-rose-300 dark:hover:bg-rose-500/30"
          >
            ← Back
          </a>
        </div>
      )}

      {phoneMenuSlot !== undefined && activeSection !== 'v2-dashboard' && (
        <button
          type="button"
          onClick={() => { selectSection('v2-dashboard'); window.scrollTo({ top: 0 }); }}
          className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl pr-3 text-sm font-semibold text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-emerald-300 lg:hidden"
        >
          <span aria-hidden="true">←</span> Dashboard
        </button>
      )}

      {/* Welcome Header */}
      <div className={`${phoneMenuSlot !== undefined && activeSection !== 'v2-dashboard' ? 'hidden lg:flex' : 'flex'} flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800`}>
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            {mode === 'SELF'
              ? `Welcome, ${dashboard?.student.fullName || 'Student'}`
              : dashboard?.student.fullName || 'Student Dashboard'}
          </h2>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5">
            {dashboard
              ? `${dashboard.studio.name} · ${dashboard.student.homeBranchName} · ${tz}`
              : 'Loading your batches, classes, and attendance...'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {profileHref && mode === 'SELF' && (
            <a
              href={profileHref}
              className="inline-flex h-8 items-center rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
            >
              Profile &amp; Settings
            </a>
          )}
          {onRefresh && (
            <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
              Refresh
            </Button>
          )}
        </div>
      </div>

      {phoneMenuSlot !== undefined && activeSection === 'v2-dashboard' && <div className="lg:hidden">{phoneMenuSlot}</div>}

      {/* Student Module Bar */}
      <nav
        aria-label="Student dashboard sections"
        className={`${mode === 'SELF' ? 'sticky top-[57px]' : 'sticky top-2'} ${phoneMenuSlot !== undefined ? 'hidden lg:flex' : 'flex'} z-20 gap-1.5 overflow-x-auto rounded-2xl border border-stone-200/90 bg-white/90 p-1.5 text-xs font-medium shadow-xs backdrop-blur-md dark:border-stone-800 dark:bg-stone-950/90 md:gap-2 md:px-2 md:text-sm`}
      >
        {navItems.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectSection(item.id)}
              className={`min-h-[34px] inline-flex items-center shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer ${
                isActive
                  ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-emerald-800 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-emerald-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Errors */}
      {error && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <span>{error}</span>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      )}

      {joinError && (
        <Toast variant="error">{joinError}</Toast>
      )}

      {loading && !dashboard ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="p-5 space-y-2">
                <div className="h-3 w-24 rounded bg-stone-200 dark:bg-stone-800" />
                <div className="h-7 w-12 rounded bg-stone-200 dark:bg-stone-800" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : dashboard ? (
        <>
          {activeSection === 'v2-dashboard' && (
          <div className="space-y-6 animate-tab-enter">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  Active Batches
                </p>
                <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                  {activeBatchesCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  Upcoming Classes
                </p>
                <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                  {activeUpcomingCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Classes Attended
                </p>
                <p className="mt-1 text-2xl font-bold text-emerald-800 dark:text-emerald-300">
                  {dashboard.attendanceSummary.present + dashboard.attendanceSummary.late}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  Total Marked
                </p>
                <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                  {dashboard.attendanceSummary.totalMarked}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Next Class Spotlight */}
          {lastOnline && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs text-stone-500 dark:text-stone-400">Your last online class · {formatDate(lastOnline.startTimestamp, tz)}</p>
                  <p className="font-semibold text-stone-900 dark:text-stone-100">{lastOnline.title}</p>
                  <OnlineTimeNote session={lastOnline} />
                </div>
                {attendanceBadge(lastOnline, true)}
              </CardContent>
            </Card>
          )}
          {dashboard.nextClass ? (
            <Card variant="sage" className="shadow-sm">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="success">
                    {dashboard.nextClass.status === 'IN_PROGRESS' ? 'Live Now' : 'Next Class'}
                  </Badge>
                  <Badge variant="outline">{dashboard.nextClass.deliveryMode}</Badge>
                  <Badge variant={sessionStatusVariant(dashboard.nextClass.status)}>
                    {dashboard.nextClass.status.replace('_', ' ')}
                  </Badge>
                  {dashboard.nextClass.isMakeup && (
                    <Badge variant="outline" className="border-sky-400 text-sky-800">
                      Makeup
                    </Badge>
                  )}
                </div>
                <CardTitle className="text-xl mt-1">{dashboard.nextClass.title}</CardTitle>
                <CardDescription className="text-xs text-stone-600 dark:text-stone-300">
                  {dashboard.nextClass.batchName} ·{' '}
                  {formatDate(dashboard.nextClass.startTimestamp, tz)} ·{' '}
                  {formatTimeRange(
                    dashboard.nextClass.startTimestamp,
                    dashboard.nextClass.endTimestamp,
                    tz
                  )}{' '}
                  ({tz}) · Teacher: {dashboard.nextClass.instructorName}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <OnlineTimeNote session={dashboard.nextClass} />
                {dashboard.nextClass.description && (
                  <p className="text-xs text-stone-600 dark:text-stone-300">
                    {dashboard.nextClass.description}
                  </p>
                )}
                {dashboard.nextClass.sequenceTitle && (
                  <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    Sequence: {dashboard.nextClass.sequenceTitle}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {mode === 'SELF' ? (
                    <>
                      {dashboard.nextClass.studentAccess.classTimeAccess && dashboard.nextClass.canJoinLive && onJoinLiveClass ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={joiningSessionId === dashboard.nextClass.id}
                          onClick={() => onJoinLiveClass(dashboard.nextClass!.id)}
                        >
                          {joiningSessionId === dashboard.nextClass.id
                            ? 'Joining…'
                            : 'Join Class'}
                        </Button>
                      ) : dashboard.nextClass.studentAccess.classTimeAccess ? (
                        <span className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300">
                          {joinStateMessage(dashboard.nextClass)}
                        </span>
                      ) : null}
                      {dashboard.nextClass.studentAccess.viewSequence && dashboard.nextClass.sequenceTitle && dashboard.nextClass.status !== 'CANCELLED' && onOpenSequence && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenSequence(dashboard.nextClass!.id)}
                        >
                          View Sequence
                        </Button>
                      )}
                      {dashboard.nextClass.canViewLivePresentation && dashboard.nextClass.sequenceTitle && dashboard.nextClass.status !== 'CANCELLED' && onOpenLivePresentation && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenLivePresentation(dashboard.nextClass!.id)}
                        >
                          Live Presentation
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      {ownerAttendanceHref && (
                        <a href={ownerAttendanceHref(dashboard.nextClass.id)}>
                          <Button variant="primary" size="sm">
                            Open Attendance / Roster
                          </Button>
                        </a>
                      )}
                      {dashboard.nextClass.deliveryMode !== 'OFFLINE' &&
                        ownerLiveClassroomHref && (
                          <a href={ownerLiveClassroomHref(dashboard.nextClass.id)}>
                            <Button variant="outline" size="sm">
                              Open Host Live Classroom
                            </Button>
                          </a>
                        )}
                      <span className="text-[11px] text-stone-500">
                        Student join window: {joinStateMessage(dashboard.nextClass)}
                      </span>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-5 text-xs text-stone-500 dark:text-stone-400">
                No upcoming classes scheduled right now. Enrolled batch sessions will appear here
                automatically.
              </CardContent>
            </Card>
          )}

          {/* Overview: Upcoming Classes Preview */}
          <Card>
            <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Upcoming Classes Preview</CardTitle>
                <CardDescription className="text-xs">
                  Next scheduled sessions across your enrolled batches.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => selectSection('v2-calendar')}>
                Open Calendar →
              </Button>
            </CardHeader>
            <CardContent className="divide-y divide-stone-100 dark:divide-stone-800 text-xs">
              {dashboard.upcomingSessions.filter((s) => s.status !== 'CANCELLED').length === 0 ? (
                <p className="py-4 text-center text-stone-500 dark:text-stone-400">
                  No upcoming classes scheduled.
                </p>
              ) : (
                dashboard.upcomingSessions
                  .filter((s) => s.status !== 'CANCELLED')
                  .slice(0, 3)
                  .map((s) => (
                    <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-stone-900 dark:text-stone-100">{s.title}</p>
                        <p className="text-stone-500 dark:text-stone-400">
                          {s.batchName} · {formatDate(s.startTimestamp, tz)} · {formatTimeRange(s.startTimestamp, s.endTimestamp, tz)}
                        </p>
                      </div>
                      <Badge variant="outline">{s.deliveryMode}</Badge>
                    </div>
                  ))
              )}
            </CardContent>
          </Card>

          {/* Overview: Quick Attendance & Batches Links */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    Attendance Rate
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {dashboard.attendanceSummary.totalMarked > 0
                      ? `${Math.round(((dashboard.attendanceSummary.present + dashboard.attendanceSummary.late) / dashboard.attendanceSummary.totalMarked) * 100)}% (${dashboard.attendanceSummary.present + dashboard.attendanceSummary.late}/${dashboard.attendanceSummary.totalMarked} marked)`
                      : 'No sessions marked yet'}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => selectSection('v2-attendance')}>
                  Details →
                </Button>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    Enrolled Batches ({dashboard.enrollments.length})
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    View weekly schedules, teachers &amp; routines.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => selectSection('v2-batches')}>
                  My Batches →
                </Button>
              </CardContent>
            </Card>
          </div>
          </div>
          )}

          {/* My Batches */}
          {activeSection === 'v2-batches' && (
          <section id="v2-batches" className="space-y-3 animate-tab-enter">
            <div>
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                My Batches ({dashboard.enrollments.length})
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Your enrolled batches, weekly routine, and assigned teachers.
              </p>
            </div>
            {dashboard.enrollments.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                  Not enrolled in any batches yet.
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {dashboard.enrollments.map((enr) => {
                  const categoryLabel =
                    enr.category === 'OTHER' && enr.customCategoryLabel
                      ? enr.customCategoryLabel
                      : CATEGORY_LABELS[enr.category] || enr.category;
                  const batchNext = dashboard.upcomingSessions.find(
                    (s) =>
                      s.batchId === enr.batchId &&
                      s.status !== 'CANCELLED' &&
                      s.status !== 'COMPLETED'
                  );
                  return (
                    <Card key={enr.id} className="hover:border-emerald-300/90 hover:shadow-md dark:hover:border-emerald-800">
                      <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <CardTitle className="text-base">
                            {mode === 'OWNER_DELEGATED' && ownerBatchHref ? (
                              <a
                                href={ownerBatchHref(enr.batchId)}
                                className="hover:text-emerald-700 hover:underline"
                              >
                                {enr.batchName}
                              </a>
                            ) : (
                              enr.batchName
                            )}
                          </CardTitle>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[10px]">
                              {categoryLabel}
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              {enr.deliveryMode}
                            </Badge>
                            <Badge
                              variant={enr.status === 'ACTIVE' ? 'success' : 'outline'}
                              className="text-[10px]"
                            >
                              {enr.status}
                            </Badge>
                          </div>
                        </div>
                        <CardDescription className="text-xs">
                          {enr.branchName}
                          {enr.defaultTeacherName ? ` · Teacher: ${enr.defaultTeacherName}` : ''}
                          {enr.pricingPackageLabel ? ` · Plan: ${enr.pricingPackageLabel}` : ''}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-2.5 text-xs">
                        {enr.batchDescription && (
                          <p className="text-stone-600 dark:text-stone-300">
                            {enr.batchDescription}
                          </p>
                        )}
                        <p className="text-stone-500 dark:text-stone-400">
                          Enrollment:{' '}
                          {enr.startDate
                            ? formatDate(enr.startDate, tz)
                            : formatDate(enr.enrolledAt, tz)}
                          {enr.endDate ? ` – ${formatDate(enr.endDate, tz)}` : ' (ongoing)'}
                        </p>
                        {enr.weeklySlots.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {enr.weeklySlots.map((slot) => (
                              <span
                                key={slot.id}
                                className="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] dark:border-stone-700 dark:bg-stone-900"
                              >
                                {DAY_NAMES[slot.dayOfWeek] ?? slot.dayOfWeek} {slot.startTime}–
                                {slot.endTime}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="text-[11px] text-emerald-800 dark:text-emerald-300 pt-1 border-t border-stone-100 dark:border-stone-800">
                          Next class:{' '}
                          {batchNext
                            ? `${formatDate(batchNext.startTimestamp, tz)} · ${formatTimeRange(
                                batchNext.startTimestamp,
                                batchNext.endTimestamp,
                                tz
                              )}`
                            : 'None scheduled'}
                        </p>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
          )}

          {/* Student Calendar: Box (cards) or List (by date, like a calendar page) */}
          {activeSection === 'v2-calendar' && (
          <section id="v2-calendar" className="space-y-3 animate-tab-enter">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                  Class Calendar ({visibleSessionCount})
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Eligible upcoming, cancelled, and makeup classes ({tz}).
                </p>
              </div>
              <div role="radiogroup" aria-label="Calendar view" className="inline-flex rounded-xl border border-stone-200 bg-white p-1 text-xs font-semibold dark:border-stone-700 dark:bg-stone-900">
                {([['box', 'Box'], ['list', 'List']] as const).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={calendarView === v}
                    onClick={() => chooseCalendarView(v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${calendarView === v ? 'bg-emerald-700 text-white' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'}`}
                  >
                    {v === 'box' ? (
                      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="1" width="6" height="6" rx="1.5"/><rect x="9" y="1" width="6" height="6" rx="1.5"/><rect x="1" y="9" width="6" height="6" rx="1.5"/><rect x="9" y="9" width="6" height="6" rx="1.5"/></svg>
                    ) : (
                      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="2" width="14" height="2.5" rx="1.2"/><rect x="1" y="6.75" width="14" height="2.5" rx="1.2"/><rect x="1" y="11.5" width="14" height="2.5" rx="1.2"/></svg>
                    )}
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-2 text-xs dark:border-stone-800 dark:bg-stone-900">
              {([
                ['all', 'Upcoming'],
                ['past', 'Past classes'],
                ['this-month', monthKeys.thisLabel],
                ['next-month', `Next month · ${monthKeys.nextLabel}`],
              ] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={calendarRange === v}
                  onClick={() => setCalendarRange(v)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${calendarRange === v ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'}`}
                >
                  {label}
                </button>
              ))}
              <label className={`ml-auto flex items-center gap-2 rounded-lg px-2 py-1 font-semibold ${calendarRange === 'until' ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-stone-600 dark:text-stone-300'}`}>
                Till date
                <input
                  type="date"
                  value={calendarUntil}
                  min={calendarToday}
                  onChange={(e) => {
                    setCalendarUntil(e.target.value);
                    setCalendarRange(e.target.value ? 'until' : 'all');
                  }}
                  className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 dark:[color-scheme:dark]"
                />
              </label>
            </div>
            {calendarRange === 'past' && (
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">✓ {pastSummary.ATTENDED} attended</span>
                <span className="rounded-full bg-rose-100 px-3 py-1 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">✗ {pastSummary.MISSED} missed</span>
                {pastSummary.EXCUSED > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{pastSummary.EXCUSED} excused</span>}
                {pastSummary.NOT_MARKED > 0 && <span className="rounded-full bg-stone-100 px-3 py-1 text-stone-600 dark:bg-stone-800 dark:text-stone-300">{pastSummary.NOT_MARKED} not marked yet</span>}
                <span className="self-center font-normal text-stone-500">Last 30 days</span>
              </div>
            )}
            {visibleSessionGroups.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                  {calendarRange === 'past'
                    ? 'No finished classes in the last 30 days.'
                    : groupedSessions.length === 0
                    ? 'No upcoming classes on your calendar yet.'
                    : calendarRange === 'next-month'
                    ? `No classes scheduled in ${monthKeys.nextLabel} yet. The studio may not have published that month's schedule.`
                    : 'No classes in the dates you picked.'}
                </CardContent>
              </Card>
            ) : calendarView === 'box' ? (
              <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
                {visibleSessionGroups.flatMap(([, items]) => items).map((s) => (
                  <Card key={s.id} className={`flex flex-col ${s.status === 'CANCELLED' ? 'opacity-70' : ''}`}>
                    <CardContent className="flex flex-1 flex-col gap-2.5 p-2.5 text-[11px] sm:gap-3 sm:p-4 sm:text-xs">
                      <div className="flex items-start gap-2 sm:gap-3">
                        {calendarTile(s.startTimestamp)}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 sm:text-sm">{formatTimeRange(s.startTimestamp, s.endTimestamp, tz)}</p>
                          <p className="truncate text-stone-500 dark:text-stone-400">{s.batchName}</p>
                          {s.attendanceStatus && <div className="mt-1">{attendanceBadge(s, true)}</div>}
                        </div>
                      </div>
                      <div className="flex-1">{renderSessionDetails(s, false)}</div>
                      <div className="flex flex-wrap items-center gap-2">{renderSessionActions(s)}</div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {visibleSessionGroups.map(([dateKey, items]) => (
                  <div key={dateKey} className="flex gap-3 sm:gap-4">
                    {calendarTile(items[0].startTimestamp, 'lg')}
                    <Card className="min-w-0 flex-1">
                      <CardContent className="p-0 divide-y divide-stone-100 dark:divide-stone-800">
                        {items.map((s) => (
                          <div
                            key={s.id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                          >
                            {renderSessionDetails(s)}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">{renderSessionActions(s)}</div>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  </div>
                ))}
              </div>
            )}
          </section>
          )}

          {/* Attendance */}
          {activeSection === 'v2-attendance' && (
          <section id="v2-attendance" className="space-y-4 animate-tab-enter">
            <div>
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Attendance Summary &amp; History
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Authoritative session attendance recorded by your instructors.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                ['Total Marked', dashboard.attendanceSummary.totalMarked, 'text-stone-900 dark:text-stone-100'],
                ['Present', dashboard.attendanceSummary.present, 'text-emerald-700 dark:text-emerald-300'],
                ['Late', dashboard.attendanceSummary.late, 'text-amber-700 dark:text-amber-300'],
                ['Excused', dashboard.attendanceSummary.excused, 'text-sky-700 dark:text-sky-300'],
                ['Absent', dashboard.attendanceSummary.absent, 'text-rose-700 dark:text-rose-300'],
              ].map(([label, val, color]) => (
                <Card key={label as string}>
                  <CardContent className="p-3 text-center">
                    <p className="text-[11px] font-medium text-stone-500">{label}</p>
                    <p className={`text-xl font-bold mt-0.5 ${color}`}>{val}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <Card>
              <CardContent className="p-0 divide-y divide-stone-100 dark:divide-stone-800">
                {dashboard.attendanceHistory.length === 0 ? (
                  <p className="py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                    No attendance records have been marked yet.
                  </p>
                ) : (
                  dashboard.attendanceHistory.map((row) => (
                    <div
                      key={row.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-stone-900 dark:text-stone-100">
                          {row.sessionTitle}
                        </span>
                        {row.batchName && (
                          <span className="ml-2 text-stone-500">({row.batchName})</span>
                        )}
                        <p className="text-[11px] text-stone-500">
                          {row.sessionDate}
                          {row.notes ? ` · ${row.notes}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            row.status === 'PRESENT'
                              ? 'success'
                              : row.status === 'ABSENT'
                              ? 'destructive'
                              : 'outline'
                          }
                        >
                          {row.status}
                        </Badge>
                        {mode === 'OWNER_DELEGATED' && ownerAttendanceHref && (
                          <a
                            href={ownerAttendanceHref(row.sessionInstanceId)}
                            className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            Edit
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            {attendanceExtrasSlot}
          </section>
          )}

          {/* Practice & Learning Resources */}
          {activeSection === 'v2-resources' && (
          <section id="v2-resources" className="space-y-6 animate-tab-enter">
            <div>
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Practice &amp; Learning Resources
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Published Studio V3 class sequences assigned to your upcoming sessions.
              </p>
            </div>
            <Card>
              <CardContent className="p-4 space-y-2 text-xs">
                {sequenceResources.length === 0 ? (
                  <p className="py-4 text-center text-stone-500 dark:text-stone-400">
                    No student-facing practice resources are published yet. When your studio attaches
                    a practice guide or sequence to your classes, it will appear here.
                  </p>
                ) : (
                  sequenceResources.map((item) => (
                    <div
                      key={`${item.sessionId}-${item.sequenceTitle}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800"
                    >
                      <div>
                        <p className="font-semibold text-stone-900 dark:text-stone-100">
                          {item.sequenceTitle}
                        </p>
                        <p className="text-stone-500">
                          {item.batchName} · {item.title} ({item.date})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">Read-Only Sequence</Badge>
                        {mode === 'SELF' && onOpenSequence && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenSequence(item.sessionId)}
                          >
                            View Sequence
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            {practiceSlot}
          </section>
          )}

          {/* Payments (SELF mode lazy slot) */}
          {activeSection === 'v2-payments' && paymentsSlot !== undefined && (
            <section id="v2-payments" className="space-y-4 animate-tab-enter">
              {paymentsSlot}
            </section>
          )}

          {/* Classes & fees (SELF mode lazy slot) */}
          {activeSection === 'v2-classes' && classesSlot !== undefined && (
            <section id="v2-classes" className="space-y-6 animate-tab-enter">
              {classesSlot}
            </section>
          )}

          {/* Shop (SELF mode lazy slot) */}
          {activeSection === 'v2-shop' && shopSlot !== undefined && (
            <section id="v2-shop" className="space-y-6 animate-tab-enter">
              {shopSlot}
            </section>
          )}

          {/* Admissions (SELF mode lazy slot) */}
          {activeSection === 'v2-admissions' && admissionsSlot !== undefined && (
            <section id="v2-admissions" className="space-y-6 animate-tab-enter">
              {admissionsSlot}
            </section>
          )}

          {/* Student Profile */}
          {activeSection === 'v2-account' && (
          <section
            id="v2-account"
            className="space-y-3 animate-tab-enter"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                  Student Profile
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {mode === 'SELF'
                    ? 'Your personal, contact, and emergency details.'
                    : 'Selected student profile details (Owner authorized view).'}
                </p>
              </div>
              {onUpdateProfile && !editingProfile && (
                <Button size="sm" variant="outline" onClick={openProfileEdit}>
                  Edit Profile
                </Button>
              )}
            </div>

            {profileSuccess && (
              <Toast variant="success" onClose={() => setProfileSuccess(null)}>{profileSuccess}</Toast>
            )}
            {profileError && (
              <Toast variant="error" onClose={() => setProfileError(null)}>{profileError}</Toast>
            )}

            <Card>
              <CardContent className="p-5 space-y-5 text-xs">
                <div className="flex flex-wrap items-center gap-3 pb-4 border-b border-stone-100 dark:border-stone-800">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
                    {studentInitials}
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-stone-900 dark:text-stone-100">
                        {dashboard.student.fullName}
                      </span>
                      {dashboard.student.status && (
                        <Badge
                          variant={dashboard.student.status === 'ACTIVE' ? 'success' : 'outline'}
                          className="text-[10px]"
                        >
                          {dashboard.student.status}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      {dashboard.studio.name} · {dashboard.student.homeBranchName}
                      {dashboard.student.joinedAt
                        ? ` · Joined ${formatDate(dashboard.student.joinedAt, tz)}`
                        : ''}
                    </p>
                    <p className="text-[10px] font-mono text-stone-400">
                      ID: {dashboard.student.id}
                    </p>
                  </div>
                </div>

                {editingProfile ? (
                  <form onSubmit={handleSaveProfile} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={formFullName}
                          onChange={(e) => setFormFullName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Mobile Number
                        </label>
                        <input
                          type="tel"
                          required
                          value={formPhone}
                          onChange={(e) => setFormPhone(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Email
                        </label>
                        <input
                          type="email"
                          value={formEmail}
                          onChange={(e) => setFormEmail(e.target.value)}
                          placeholder="Not provided"
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Date of Birth
                        </label>
                        <input
                          type="date"
                          value={formDob}
                          onChange={(e) => setFormDob(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Gender
                        </label>
                        <input
                          type="text"
                          value={formGender}
                          onChange={(e) => setFormGender(e.target.value)}
                          placeholder="Optional"
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 dark:text-stone-300">
                          Address
                        </label>
                        <input
                          type="text"
                          value={formAddress}
                          onChange={(e) => setFormAddress(e.target.value)}
                          placeholder="Street, city, state"
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-stone-100 dark:border-stone-800 space-y-2">
                      <p className="font-semibold text-stone-700 dark:text-stone-300">
                        Emergency Contact
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={formEmergencyName}
                          onChange={(e) => setFormEmergencyName(e.target.value)}
                          placeholder="Contact name"
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                        <input
                          type="text"
                          value={formEmergencyRelation}
                          onChange={(e) => setFormEmergencyRelation(e.target.value)}
                          placeholder="Relation"
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                        <input
                          type="tel"
                          value={formEmergencyPhone}
                          onChange={(e) => setFormEmergencyPhone(e.target.value)}
                          placeholder="Phone number"
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingProfile}
                        onClick={() => {
                          setEditingProfile(false);
                          setProfileError(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" variant="primary" disabled={savingProfile}>
                        {savingProfile ? 'Saving…' : 'Save Changes'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Email</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {dashboard.student.email || 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Mobile</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {dashboard.student.mobilePhone || 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Date of Birth</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {dashboard.student.dateOfBirth || 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Gender</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {dashboard.student.gender || 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Address</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {formattedAddress || 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-stone-500">Emergency Contact</p>
                      <p className="mt-0.5 text-stone-900 dark:text-stone-100">
                        {dashboard.student.emergencyContactName
                          ? `${dashboard.student.emergencyContactName} (${dashboard.student.emergencyContactRelation || 'Contact'}) · ${dashboard.student.emergencyContactPhone || '—'}`
                          : 'Not provided'}
                      </p>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 pt-2 border-t border-stone-100 dark:border-stone-800 flex flex-wrap gap-4 text-[11px] text-stone-600 dark:text-stone-400">
                      <span>
                        <strong>{activeBatchesCount}</strong> active batch
                        {activeBatchesCount === 1 ? '' : 'es'}
                      </span>
                      <span>
                        <strong>{dashboard.enrollments.length}</strong> total enrollment
                        {dashboard.enrollments.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
          )}
        </>
      ) : null}
    </div>
  );
}
