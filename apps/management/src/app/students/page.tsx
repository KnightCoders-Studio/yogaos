'use client';

import React, { useState, useEffect } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ExternalLink,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  Mail,
  Phone,
  RefreshCw,
  Rows3,
  User,
} from 'lucide-react';
import type { StudentSummary, BranchDetails } from '@yogaos/contracts';
import { StudentLoginAccessModal } from '../../components/student-login-access-modal';
import { instituteRequest } from '../../lib/institute-api';

type StudentViewMode = 'list' | 'grid' | 'horizontal';

const VIEW_MODE_OPTIONS: Array<{
  id: StudentViewMode;
  label: string;
  title: string;
}> = [
  { id: 'list', label: 'List', title: 'Table / List view' },
  { id: 'grid', label: 'Grid', title: 'Card / Grid view' },
  { id: 'horizontal', label: 'Horizontal', title: 'Horizontal Card view' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function StudentsListPage() {
  const { activeTenantId, activeRole, token } = useAuth();
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [viewMode, setViewMode] = useState<StudentViewMode>('grid');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loginAccessTarget, setLoginAccessTarget] = useState<{ id: string; name: string } | null>(null);

  // New Student Modal state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [homeBranchId, setHomeBranchId] = useState('');
  const [fullName, setFullName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');
  const [waiverAgreed, setWaiverAgreed] = useState(true);

  // Optional initial health disclaimer
  const [hasHealthIssue, setHasHealthIssue] = useState(false);
  const [injurySummary, setInjurySummary] = useState('');
  const [healthNotes, setHealthNotes] = useState('');
  const [pregnancyAlert, setPregnancyAlert] = useState(false);
  // Regular class student, or YTTC (teacher training) trainee.
  const [studentType, setStudentType] = useState<'REGULAR' | 'YTTC'>('REGULAR');
  const [yttcCourses, setYttcCourses] = useState<{ id: string; name: string; feeMinor: number }[]>([]);
  const [yttcCourseId, setYttcCourseId] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!showRegisterModal || !token || !activeTenantId || !['OWNER', 'MANAGER'].includes(activeRole || '')) return;
    instituteRequest<{ id: string; name: string; kind: string; status: string; feeMinor: number }[]>('/institute/courses?page=1', token, activeTenantId)
      .then((rows) => {
        const open = rows.filter((c) => c.kind === 'YTTC' && c.status === 'OPEN');
        setYttcCourses(open);
        setYttcCourseId((cur) => (open.some((c) => c.id === cur) ? cur : ''));
      })
      .catch(() => setYttcCourses([]));
  }, [showRegisterModal, token, activeTenantId, activeRole]);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  // Reload when Leo changes data (a confirmed card), so this screen shows it.
  useLeoRefresh(() => loadStudents());

  const loadStudents = async () => {
    if (!activeTenantId) return;
    try {
      setLoading(true);
      setError(null);
      const res = await client.getStudents({
        search: search || undefined,
        branchId: selectedBranch || undefined,
        status: (selectedStatus as any) || undefined,
        page,
        limit: 15,
      });
      setStudents(res.students);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load students');
    } finally {
      setLoading(false);
    }
  };

  const loadBranches = async () => {
    if (!activeTenantId) return;
    try {
      const branchList = await client.getBranches();
      setBranches(branchList);
      if (branchList.length > 0 && !homeBranchId) {
        setHomeBranchId(branchList[0].id);
      }
    } catch (err: any) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadBranches();
  }, [activeTenantId]);

  useEffect(() => {
    const delay = search ? 280 : 0;
    const timer = window.setTimeout(() => {
      void loadStudents();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeTenantId, page, selectedBranch, selectedStatus, search]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadStudents();
  };

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      const created = await client.createStudent({
        homeBranchId,
        fullName,
        mobilePhone,
        email: email || null,
        gender: gender || null,
        emergencyContactName: emergencyName,
        emergencyContactPhone: emergencyPhone,
        emergencyContactRelation: emergencyRelation,
        status: 'ACTIVE',
        initialConsent: waiverAgreed
          ? {
              consentType: 'LIABILITY_WAIVER',
              version: '1.0',
              isAgreed: true,
            }
          : undefined,
        healthDisclaimer: hasHealthIssue
          ? {
              injurySummary: injurySummary || null,
              healthNotes: healthNotes || 'Health condition flagged during registration',
              hasPregnancyAlert: pregnancyAlert,
              consentSigned: true,
            }
          : undefined,
      });

      if (studentType === 'YTTC') {
        try {
          if (yttcCourseId) {
            const r = await instituteRequest<{ invoiceId: string | null; feeMinor: number }>(`/institute/academics/courses/${yttcCourseId}/trainees`, token, activeTenantId, 'POST', { studentId: created.id });
            setNotice(`${fullName} added as a YTTC trainee.${r.invoiceId ? ' The course fee invoice is created — collect it in Billing.' : ''} Set a login PIN so they can open the YTTC dashboard.`);
          } else {
            await instituteRequest(`/institute/trainees/${created.id}/mark`, token, activeTenantId, 'POST');
            setNotice(`${fullName} added as a YTTC trainee. Set a login PIN — they will see YTTC courses on their dashboard, buy one, and you confirm the payment.`);
          }
        } catch (enrollErr: any) {
          setError(`Student created, but YTTC enrollment failed: ${enrollErr.message}. Open the student and use the YTTC card.`);
        }
      }
      setStudentType('REGULAR');
      setShowRegisterModal(false);
      // Reset form
      setFullName('');
      setMobilePhone('');
      setEmail('');
      setEmergencyName('');
      setEmergencyPhone('');
      setEmergencyRelation('');
      setHasHealthIssue(false);
      setInjurySummary('');
      setHealthNotes('');
      setPregnancyAlert(false);

      loadStudents();
    } catch (err: any) {
      setError(err.message || 'Failed to register student');
    }
  };

  return (
    <div className="w-full py-2 sm:py-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Student Directory</h1>
          <p className="text-sm text-stone-500">
            Registered studio practitioners, emergency contacts, and privacy flags.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setShowRegisterModal(true)}>
          + Register New Student
        </Button>
      </div>

      {notice && (
        <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>
      )}
      {error && (
        <div className="mb-6 rounded-md bg-rose-50 p-4 text-sm text-rose-800 border border-rose-200">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <Card className="mb-6">
        <CardContent className="pt-4">
          <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by student name, phone or email..."
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <select
                value={selectedBranch}
                onChange={(e) => {
                  setSelectedBranch(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <select
                value={selectedStatus}
                onChange={(e) => {
                  setSelectedStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* View Mode Switcher Toolbar */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {loading ? 'Loading students…' : `${total} student${total === 1 ? '' : 's'} found`}
        </p>
        <div
          role="group"
          aria-label="Student list view mode"
          className="inline-flex w-fit items-center rounded-lg border border-stone-200 bg-white p-1 shadow-xs dark:border-stone-800 dark:bg-stone-900"
        >
          {VIEW_MODE_OPTIONS.map((opt) => {
            const active = viewMode === opt.id;
            const Icon = opt.id === 'list' ? List : opt.id === 'grid' ? LayoutGrid : Rows3;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.title}
                aria-label={opt.title}
                aria-pressed={active}
                onClick={() => setViewMode(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Student Listing Views */}
      {loading ? (
        viewMode === 'list' ? (
          <Card className="overflow-hidden">
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="flex animate-pulse items-center gap-4 px-4 py-3.5">
                  <div className="h-9 w-9 shrink-0 rounded-full bg-stone-200 dark:bg-stone-800" />
                  <div className="h-4 w-40 rounded bg-stone-200 dark:bg-stone-800" />
                  <div className="hidden h-3 w-32 rounded bg-stone-100 sm:block dark:bg-stone-800" />
                  <div className="ml-auto h-7 w-24 rounded bg-stone-100 dark:bg-stone-800" />
                </div>
              ))}
            </div>
          </Card>
        ) : viewMode === 'horizontal' ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Card key={idx} className="animate-pulse">
                <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                  <div className="flex items-center gap-3 lg:w-64">
                    <div className="h-10 w-10 shrink-0 rounded-full bg-stone-200 dark:bg-stone-800" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-4 w-32 rounded bg-stone-200 dark:bg-stone-800" />
                      <div className="h-3 w-20 rounded bg-stone-100 dark:bg-stone-800" />
                    </div>
                  </div>
                  <div className="h-3 flex-1 rounded bg-stone-100 dark:bg-stone-800" />
                  <div className="h-8 w-44 rounded bg-stone-100 dark:bg-stone-800" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="animate-pulse">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-full bg-stone-200 dark:bg-stone-800" />
                    <div className="space-y-2 flex-1">
                      <div className="h-4 w-32 rounded bg-stone-200 dark:bg-stone-800" />
                      <div className="h-3 w-20 rounded bg-stone-100 dark:bg-stone-800" />
                    </div>
                  </div>
                  <div className="h-3 w-full rounded bg-stone-100 dark:bg-stone-800" />
                  <div className="h-12 w-full rounded bg-stone-100 dark:bg-stone-800" />
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : error && students.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void loadStudents()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : students.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <User className="h-8 w-8 mx-auto text-stone-300 dark:text-stone-600" />
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              No students found matching your criteria.
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Try adjusting your search or filters, or register a new student.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div key={viewMode} className="space-y-4 animate-tab-enter">
          {viewMode === 'list' ? (
            /* Table / List View */
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                  <thead className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold uppercase tracking-wide text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Branch</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Current Batches</th>
                      <th className="px-4 py-3">Attendance</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 bg-white dark:divide-stone-800 dark:bg-stone-950">
                    {students.map((s) => {
                      const att = s.attendanceSummary;
                      const batches = s.activeBatchNames ?? [];
                      const enrollmentStatus = s.enrollmentStatus ?? 'NONE';
                      return (
                        <tr
                          key={s.id}
                          className="transition-colors hover:bg-emerald-50/30 dark:hover:bg-stone-900/60"
                        >
                          <td className="px-4 py-3 align-middle">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
                                {getInitials(s.fullName)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <Link
                                    href={`/students/${s.id}`}
                                    className="truncate font-semibold text-sm text-stone-900 hover:text-emerald-700 hover:underline dark:text-stone-100 dark:hover:text-emerald-400"
                                  >
                                    {s.fullName}
                                  </Link>
                                  {s.hasHealthAlert && (
                                    <span
                                      title="Physical restriction flagged"
                                      className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      Alert
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                  Joined {new Date(s.createdAt).toLocaleDateString()}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-middle text-stone-600 dark:text-stone-400">
                            <div className="flex items-center gap-1.5">
                              <Phone className="h-3 w-3 shrink-0 text-emerald-600" />
                              <span className="whitespace-nowrap">{s.mobilePhone}</span>
                            </div>
                            {s.email && (
                              <div className="mt-0.5 flex items-center gap-1.5 max-w-[200px]">
                                <Mail className="h-3 w-3 shrink-0 text-emerald-600" />
                                <span className="truncate">{s.email}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-middle text-stone-600 dark:text-stone-400">
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Building2 className="h-3 w-3 shrink-0 text-stone-400" />
                              {s.homeBranchName || 'Unassigned'}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-middle">
                            <div className="flex flex-wrap gap-1 max-w-[210px]">
                              <Badge
                                variant={
                                  s.status === 'ACTIVE'
                                    ? 'success'
                                    : s.status === 'TRIAL'
                                    ? 'default'
                                    : 'destructive'
                                }
                                className="text-[10px]"
                              >
                                {s.status}
                              </Badge>
                              <Badge
                                variant={
                                  enrollmentStatus === 'ACTIVE'
                                    ? 'success'
                                    : enrollmentStatus === 'PAUSED'
                                    ? 'default'
                                    : 'outline'
                                }
                                className="text-[10px]"
                              >
                                {enrollmentStatus === 'NONE'
                                  ? 'Not enrolled'
                                  : `Batch: ${enrollmentStatus}`}
                              </Badge>
                              {s.loginAccessStatus && (
                                <Badge
                                  variant={s.loginAccessStatus === 'ACTIVE' ? 'success' : 'outline'}
                                  className="text-[10px]"
                                >
                                  {s.loginAccessStatus === 'ACTIVE'
                                    ? 'Login: Configured'
                                    : 'Login: Not Configured'}
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 align-middle">
                            {batches.length === 0 ? (
                              <span className="text-[11px] text-stone-400 dark:text-stone-500">None</span>
                            ) : (
                              <div className="flex flex-wrap gap-1 max-w-[200px]">
                                {batches.slice(0, 2).map((name) => (
                                  <Badge key={name} variant="outline" className="text-[10px] bg-white dark:bg-stone-900">
                                    {name}
                                  </Badge>
                                ))}
                                {batches.length > 2 && (
                                  <Badge variant="outline" className="text-[10px]">
                                    +{batches.length - 2} more
                                  </Badge>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-middle">
                            {att && att.totalMarked > 0 ? (
                              <div className="inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold">
                                <span
                                  title="Present"
                                  className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                                >
                                  P:{att.present}
                                </span>
                                <span
                                  title="Late"
                                  className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                                >
                                  L:{att.late}
                                </span>
                                <span
                                  title="Excused"
                                  className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300"
                                >
                                  E:{att.excused}
                                </span>
                                <span
                                  title="Absent"
                                  className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                                >
                                  A:{att.absent}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-stone-400 dark:text-stone-500">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-middle text-right">
                            <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                              <Link href={`/students/${s.id}`}>
                                <Button variant="outline" size="sm" className="h-7 px-2.5 text-[11px]">
                                  View Profile
                                </Button>
                              </Link>
                              {activeRole === 'OWNER' && (
                                <Link
                                  href={`/students/${s.id}/dashboard`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <Button variant="primary" size="sm" className="h-7 px-2.5 text-[11px]">
                                    <ExternalLink className="h-3 w-3 mr-1" />
                                    Open Dashboard
                                  </Button>
                                </Link>
                              )}
                              {activeRole === 'OWNER' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="Manage Login Access"
                                  aria-label={`Manage Login Access for ${s.fullName}`}
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => setLoginAccessTarget({ id: s.id, name: s.fullName })}
                                >
                                  <KeyRound className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : viewMode === 'horizontal' ? (
            /* Horizontal Card View */
            <div className="space-y-3">
              {students.map((s) => {
                const att = s.attendanceSummary;
                const batches = s.activeBatchNames ?? [];
                const enrollmentStatus = s.enrollmentStatus ?? 'NONE';
                return (
                  <Card
                    key={s.id}
                    className="transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300/90 hover:shadow-md dark:hover:border-emerald-800"
                  >
                    <CardContent className="p-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      {/* Identity */}
                      <div className="flex items-start gap-3 min-w-0 lg:w-[270px] lg:shrink-0">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
                          {getInitials(s.fullName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/students/${s.id}`}
                              className="truncate font-semibold text-base text-stone-900 hover:text-emerald-700 hover:underline dark:text-stone-100 dark:hover:text-emerald-400"
                            >
                              {s.fullName}
                            </Link>
                            {s.hasHealthAlert && (
                              <span
                                title="Physical restriction flagged"
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              >
                                <AlertTriangle className="h-3 w-3" />
                                Alert
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                s.status === 'ACTIVE'
                                  ? 'success'
                                  : s.status === 'TRIAL'
                                  ? 'default'
                                  : 'destructive'
                              }
                              className="text-[10px]"
                            >
                              {s.status}
                            </Badge>
                            <Badge
                              variant={
                                enrollmentStatus === 'ACTIVE'
                                  ? 'success'
                                  : enrollmentStatus === 'PAUSED'
                                  ? 'default'
                                  : 'outline'
                              }
                              className="text-[10px]"
                            >
                              {enrollmentStatus === 'NONE'
                                ? 'Not enrolled'
                                : `Batch: ${enrollmentStatus}`}
                            </Badge>
                            {s.loginAccessStatus && (
                              <Badge
                                variant={s.loginAccessStatus === 'ACTIVE' ? 'success' : 'outline'}
                                className="text-[10px]"
                              >
                                {s.loginAccessStatus === 'ACTIVE'
                                  ? 'Login: Configured'
                                  : 'Login: Not Configured'}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Details */}
                      <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3 lg:px-4 lg:border-x lg:border-stone-100 dark:lg:border-stone-800">
                        <div className="space-y-1 text-xs text-stone-600 dark:text-stone-400 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span className="truncate">{s.mobilePhone}</span>
                          </div>
                          {s.email && (
                            <div className="flex items-center gap-1.5">
                              <Mail className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              <span className="truncate">{s.email}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3 w-3" />
                              {s.homeBranchName || 'Unassigned'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {new Date(s.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                            <Layers className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Current Batches</span>
                          </div>
                          {batches.length === 0 ? (
                            <p className="text-[11px] text-stone-400 dark:text-stone-500">
                              No active batch enrollment yet
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {batches.slice(0, 2).map((name) => (
                                <Badge key={name} variant="outline" className="text-[10px] bg-white dark:bg-stone-900">
                                  {name}
                                </Badge>
                              ))}
                              {batches.length > 2 && (
                                <Badge variant="outline" className="text-[10px]">
                                  +{batches.length - 2} more
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <span className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                            Attendance
                          </span>
                          {att && att.totalMarked > 0 ? (
                            <div className="grid grid-cols-4 gap-1 text-center text-[10px]">
                              <div className="rounded border border-emerald-200 bg-emerald-50/70 py-1 dark:border-emerald-900 dark:bg-emerald-950/40">
                                <div className="font-bold text-emerald-800 dark:text-emerald-300">{att.present}</div>
                                <div className="text-[9px] text-emerald-700/80 dark:text-emerald-400">P</div>
                              </div>
                              <div className="rounded border border-amber-200 bg-amber-50/70 py-1 dark:border-amber-900 dark:bg-amber-950/40">
                                <div className="font-bold text-amber-800 dark:text-amber-300">{att.late}</div>
                                <div className="text-[9px] text-amber-700/80 dark:text-amber-400">L</div>
                              </div>
                              <div className="rounded border border-sky-200 bg-sky-50/70 py-1 dark:border-sky-900 dark:bg-sky-950/40">
                                <div className="font-bold text-sky-800 dark:text-sky-300">{att.excused}</div>
                                <div className="text-[9px] text-sky-700/80 dark:text-sky-400">E</div>
                              </div>
                              <div className="rounded border border-rose-200 bg-rose-50/70 py-1 dark:border-rose-900 dark:bg-rose-950/40">
                                <div className="font-bold text-rose-800 dark:text-rose-300">{att.absent}</div>
                                <div className="text-[9px] text-rose-700/80 dark:text-rose-400">A</div>
                              </div>
                            </div>
                          ) : (
                            <p className="text-[11px] text-stone-400 dark:text-stone-500">
                              No attendance marked yet
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 lg:w-[210px] lg:shrink-0 lg:flex-col lg:items-stretch">
                        <div className="flex flex-1 gap-2 lg:flex-none">
                          <Link href={`/students/${s.id}`} className="flex-1">
                            <Button variant="outline" size="sm" className="w-full h-8 text-xs">
                              View Profile
                            </Button>
                          </Link>
                          {activeRole === 'OWNER' && (
                            <Link
                              href={`/students/${s.id}/dashboard`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1"
                            >
                              <Button variant="primary" size="sm" className="w-full h-8 text-xs">
                                <ExternalLink className="h-3.5 w-3.5 mr-1" />
                                Open Dashboard
                              </Button>
                            </Link>
                          )}
                        </div>
                        {activeRole === 'OWNER' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setLoginAccessTarget({ id: s.id, name: s.fullName })}
                          >
                            <KeyRound className="h-3.5 w-3.5 mr-1" />
                            Manage Login Access
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            /* Card / Grid View */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {students.map((s) => {
                const att = s.attendanceSummary;
                const batches = s.activeBatchNames ?? [];
                const enrollmentStatus = s.enrollmentStatus ?? 'NONE';
                return (
                  <Card
                    key={s.id}
                    className="flex flex-col justify-between transition-colors hover:border-emerald-300 dark:hover:border-emerald-800"
                  >
                    <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        {/* Header: Avatar, Name, Status */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
                              {getInitials(s.fullName)}
                            </div>
                            <div className="min-w-0">
                              <Link
                                href={`/students/${s.id}`}
                                className="block truncate font-semibold text-base text-stone-900 hover:text-emerald-700 hover:underline dark:text-stone-100 dark:hover:text-emerald-400"
                              >
                                {s.fullName}
                              </Link>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={
                                    s.status === 'ACTIVE'
                                      ? 'success'
                                      : s.status === 'TRIAL'
                                      ? 'default'
                                      : 'destructive'
                                  }
                                  className="text-[10px]"
                                >
                                  {s.status}
                                </Badge>
                                <Badge
                                  variant={
                                    enrollmentStatus === 'ACTIVE'
                                      ? 'success'
                                      : enrollmentStatus === 'PAUSED'
                                      ? 'default'
                                      : 'outline'
                                  }
                                  className="text-[10px]"
                                >
                                  {enrollmentStatus === 'NONE'
                                    ? 'Not enrolled'
                                    : `Batch: ${enrollmentStatus}`}
                                </Badge>
                                {s.loginAccessStatus && (
                                  <Badge
                                    variant={
                                      s.loginAccessStatus === 'ACTIVE'
                                        ? 'success'
                                        : s.loginAccessStatus === 'ACTIVATION_PENDING'
                                        ? 'default'
                                        : 'outline'
                                    }
                                    className="text-[10px]"
                                  >
                                    {s.loginAccessStatus === 'ACTIVE'
                                      ? 'Login: Configured'
                                      : s.loginAccessStatus === 'ACTIVATION_PENDING'
                                      ? 'Login: Not Configured'
                                      : 'Login: Not Configured'}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </div>
                          {s.hasHealthAlert && (
                            <span
                              title="Physical restriction flagged"
                              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Alert
                            </span>
                          )}
                        </div>

                        {/* Profile Metadata */}
                        <div className="space-y-1 text-xs text-stone-600 dark:text-stone-400">
                          <div className="flex items-center gap-1.5 truncate">
                            <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>{s.mobilePhone}</span>
                          </div>
                          {s.email && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Mail className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{s.email}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3 w-3" />
                              {s.homeBranchName || 'Unassigned'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Joined {new Date(s.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>

                        {/* Current Batches */}
                        <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 space-y-1.5 dark:border-stone-800 dark:bg-stone-950/60">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                            <Layers className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Current Batches</span>
                          </div>
                          {batches.length === 0 ? (
                            <p className="text-[11px] text-stone-400 dark:text-stone-500">
                              No active batch enrollment yet
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {batches.slice(0, 2).map((name) => (
                                <Badge key={name} variant="outline" className="text-[10px] bg-white dark:bg-stone-900">
                                  {name}
                                </Badge>
                              ))}
                              {batches.length > 2 && (
                                <Badge variant="outline" className="text-[10px]">
                                  +{batches.length - 2} more
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Attendance Summary */}
                        <div className="text-[11px] text-stone-600 dark:text-stone-400">
                          {att && att.totalMarked > 0 ? (
                            <div className="grid grid-cols-4 gap-1.5 text-center">
                              <div className="rounded-md border border-emerald-200 bg-emerald-50/70 py-1 dark:border-emerald-900 dark:bg-emerald-950/40">
                                <div className="font-bold text-emerald-800 dark:text-emerald-300">{att.present}</div>
                                <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400">Present</div>
                              </div>
                              <div className="rounded-md border border-amber-200 bg-amber-50/70 py-1 dark:border-amber-900 dark:bg-amber-950/40">
                                <div className="font-bold text-amber-800 dark:text-amber-300">{att.late}</div>
                                <div className="text-[10px] text-amber-700/80 dark:text-amber-400">Late</div>
                              </div>
                              <div className="rounded-md border border-sky-200 bg-sky-50/70 py-1 dark:border-sky-900 dark:bg-sky-950/40">
                                <div className="font-bold text-sky-800 dark:text-sky-300">{att.excused}</div>
                                <div className="text-[10px] text-sky-700/80 dark:text-sky-400">Excused</div>
                              </div>
                              <div className="rounded-md border border-rose-200 bg-rose-50/70 py-1 dark:border-rose-900 dark:bg-rose-950/40">
                                <div className="font-bold text-rose-800 dark:text-rose-300">{att.absent}</div>
                                <div className="text-[10px] text-rose-700/80 dark:text-rose-400">Absent</div>
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-md border border-dashed border-stone-200 py-1.5 text-center text-[11px] text-stone-400 dark:border-stone-800">
                              No session attendance marked yet
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                        <Link href={`/students/${s.id}`} className="flex-1 min-w-[110px]">
                          <Button variant="outline" size="sm" className="w-full h-8 text-xs">
                            View Profile
                          </Button>
                        </Link>
                        {activeRole === 'OWNER' && (
                          <Link
                            href={`/students/${s.id}/dashboard`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-w-[125px]"
                          >
                            <Button variant="primary" size="sm" className="w-full h-8 text-xs">
                              <ExternalLink className="h-3.5 w-3.5 mr-1" />
                              Open Dashboard
                            </Button>
                          </Link>
                        )}
                        {activeRole === 'OWNER' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full h-8 text-xs"
                            onClick={() => setLoginAccessTarget({ id: s.id, name: s.fullName })}
                          >
                            <KeyRound className="h-3.5 w-3.5 mr-1" />
                            Manage Login Access
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-stone-200 pt-4 text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
            <span>
              Showing {students.length} of {total} students
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={students.length < 15 || page * 15 >= total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Login Access Modal */}
      {loginAccessTarget && (
        <StudentLoginAccessModal
          studentId={loginAccessTarget.id}
          studentName={loginAccessTarget.name}
          onClose={() => setLoginAccessTarget(null)}
          onStatusChanged={() => void loadStudents()}
        />
      )}

      {/* Register New Student Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-lg bg-white p-6 shadow-xl my-8">
            <h2 className="text-lg font-bold text-stone-900 mb-4">Register New Student</h2>
            <form onSubmit={handleRegisterStudent} className="space-y-4">
              {['OWNER', 'MANAGER'].includes(activeRole || '') && (
                <div>
                  <label className="block text-xs font-medium text-stone-700">Student type</label>
                  <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Student type">
                    {([['REGULAR', 'Student'], ['YTTC', 'YTTC trainee']] as const).map(([v, label]) => (
                      <button key={v} type="button" role="radio" aria-checked={studentType === v} onClick={() => setStudentType(v)}
                        className={`rounded-lg border px-3 py-2 text-sm font-semibold ${studentType === v ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-stone-300 text-stone-600'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {studentType === 'YTTC' && (
                    <div className="mt-2">
                      <select value={yttcCourseId} onChange={(e) => setYttcCourseId(e.target.value)} className="block w-full rounded border border-stone-300 px-3 py-1.5 text-sm" aria-label="YTTC course">
                        <option value="">Trainee chooses & buys a course on their dashboard</option>
                        {yttcCourses.map((c) => <option key={c.id} value={c.id}>Enroll now: {c.name}{c.feeMinor ? ` · ₹${(c.feeMinor / 100).toLocaleString('en-IN')}` : ' · Free'}</option>)}
                      </select>
                      <p className="mt-1 text-[11px] text-stone-500">{yttcCourseId ? 'Enrolled straight away; the fee invoice is created as due.' : 'They sign in to the YTTC dashboard (no regular batches), buy a course, and you confirm the payment.'}</p>
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-stone-700">Home Branch Location</label>
                <select
                  value={homeBranchId}
                  onChange={(e) => setHomeBranchId(e.target.value)}
                  required
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Student Full Name</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ananya Sen"
                    required
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Gender (Optional)</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  >
                    <option value="">Select gender</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Non-Binary">Non-Binary</option>
                    <option value="Prefer not to say">Prefer not to say</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Mobile Phone</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={mobilePhone}
                    onChange={(e) => setMobilePhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    required
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ananya@example.in"
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              {/* Emergency Contact */}
              <div className="rounded-md border border-stone-200 bg-stone-50 p-3 space-y-2">
                <span className="text-xs font-semibold text-stone-700 uppercase">Emergency Contact (Mandatory)</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-stone-600">Contact Name</label>
                    <input
                      type="text"
                      value={emergencyName}
                      onChange={(e) => setEmergencyName(e.target.value)}
                      placeholder="e.g. Ramesh Sen"
                      required
                      className="mt-1 block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-stone-600">Contact Phone</label>
                    <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                      type="tel"
                      value={emergencyPhone}
                      onChange={(e) => setEmergencyPhone(e.target.value)}
                      placeholder="+91 98765 00000"
                      required
                      className="mt-1 block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-stone-600">Relation</label>
                    <input
                      type="text"
                      value={emergencyRelation}
                      onChange={(e) => setEmergencyRelation(e.target.value)}
                      placeholder="Spouse / Parent"
                      required
                      className="mt-1 block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Health & Injury Disclosure Option */}
              <div className="border border-stone-200 rounded-md p-3">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="healthCheck"
                    checked={hasHealthIssue}
                    onChange={(e) => setHasHealthIssue(e.target.checked)}
                    className="rounded border-stone-300 text-emerald-600"
                  />
                  <label htmlFor="healthCheck" className="text-xs font-medium text-stone-900 cursor-pointer">
                    Student has existing physical injuries, surgeries, or limitations
                  </label>
                </div>

                {hasHealthIssue && (
                  <div className="mt-3 space-y-2 pt-2 border-t border-stone-100">
                    <div>
                      <label className="block text-xs text-stone-600">
                        Short Summary (e.g. Lower back slip disc L4/L5)
                      </label>
                      <input
                        type="text"
                        value={injurySummary}
                        onChange={(e) => setInjurySummary(e.target.value)}
                        placeholder="Lumbar disc herniation, right knee meniscus"
                        className="mt-1 block w-full rounded border border-stone-300 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-600">
                        Detailed Health Narrative (Encrypted with AES-256-GCM at rest; hidden from front-desk)
                      </label>
                      <textarea
                        value={healthNotes}
                        onChange={(e) => setHealthNotes(e.target.value)}
                        placeholder="Avoid deep twists and inversions. Requires yoga blocks under sitting bones."
                        rows={2}
                        className="mt-1 block w-full rounded border border-stone-300 px-2 py-1 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="pregnancyCheck"
                        checked={pregnancyAlert}
                        onChange={(e) => setPregnancyAlert(e.target.checked)}
                        className="rounded border-stone-300 text-emerald-600"
                      />
                      <label htmlFor="pregnancyCheck" className="text-xs text-stone-700 cursor-pointer">
                        Pregnancy alert (requires prenatal modifications)
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Consent check */}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="waiverCheck"
                  checked={waiverAgreed}
                  onChange={(e) => setWaiverAgreed(e.target.checked)}
                  required
                  className="rounded border-stone-300 text-emerald-600"
                />
                <label htmlFor="waiverCheck" className="text-xs text-stone-700 cursor-pointer">
                  Student has signed the studio Liability Waiver and General Terms & Conditions
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-stone-200">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowRegisterModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Register Student
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
