'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { BatchDetails, InstructorSummary } from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  SkeletonCard,
} from '@yogaos/ui';
import {
  Award,
  BookOpen,
  Calendar,
  Edit3,
  Mail,
  Phone,
  Plus,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';

export default function TeachersDirectoryPage() {
  const { activeTenantId, activeRole, token } = useAuth();
  const [teachers, setTeachers] = useState<InstructorSummary[]>([]);
  const [batches, setBatches] = useState<BatchDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Add Teacher (Account + Profile + Optional Pay Rate & Batch)
  const [showAddModal, setShowAddModal] = useState(false);
  const [addFullName, setAddFullName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addDisplayName, setAddDisplayName] = useState('');
  const [addBio, setAddBio] = useState('');
  const [addCertifications, setAddCertifications] = useState('');
  const [addStyles, setAddStyles] = useState('');
  const [addPayModel, setAddPayModel] = useState<'PER_SESSION' | 'HOURLY' | 'FIXED_MONTHLY'>('PER_SESSION');
  const [addPayRate, setAddPayRate] = useState('');
  const [addBatchId, setAddBatchId] = useState('');
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Edit Teacher Profile Modal
  const [editTarget, setEditTarget] = useState<InstructorSummary | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editCertifications, setEditCertifications] = useState('');
  const [editStyles, setEditStyles] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Assign Teacher to Batch Modal
  const [assignTarget, setAssignTarget] = useState<InstructorSummary | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [assigningBatch, setAssigningBatch] = useState(false);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeTenantId || !token) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [instList, batchRes] = await Promise.all([
        client.getInstructors(),
        client.getBatches({ limit: 100 }),
      ]);
      setTeachers(instList || []);
      setBatches(batchRes.batches || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load teachers directory');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !token) return;
    setSubmittingAdd(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);

      // 1. Provision user + INSTRUCTOR membership
      const member = await client.provisionMember({
        fullName: addFullName.trim(),
        email: addEmail.trim(),
        phone: addPhone.trim() || undefined,
        password: addPassword,
        role: 'INSTRUCTOR',
      });

      const userId = member.userId;

      // 2. Save Instructor Profile
      await client.updateTeacherProfile(userId, {
        displayName: (addDisplayName || addFullName).trim(),
        bio: addBio.trim() || null,
        certifications: addCertifications
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        teachingStyles: addStyles
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: true,
      });

      // 3. Optional Pay Rate
      if (addPayRate.trim() && Number(addPayRate) >= 0) {
        const rateNum = Number(addPayRate);
        await client.updateTeacherCompensation(userId, {
          payModel: addPayModel,
          perSessionRate: addPayModel === 'PER_SESSION' ? rateNum : undefined,
          hourlyRate: addPayModel === 'HOURLY' ? rateNum : undefined,
          monthlySalary: addPayModel === 'FIXED_MONTHLY' ? rateNum : undefined,
        });
      }

      // 4. Optional Batch Assignment
      if (addBatchId) {
        await client.updateBatch(addBatchId, { instructorId: userId });
      }

      setMessage(
        `Teacher "${addFullName.trim()}" created with full profile${
          addBatchId ? ' and assigned to batch' : ''
        }. They can sign in now at /login.`
      );
      setShowAddModal(false);
      setAddFullName('');
      setAddEmail('');
      setAddPhone('');
      setAddPassword('');
      setAddDisplayName('');
      setAddBio('');
      setAddCertifications('');
      setAddStyles('');
      setAddPayRate('');
      setAddBatchId('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to add teacher profile');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const openEditProfile = (t: InstructorSummary) => {
    setEditTarget(t);
    setEditDisplayName(t.displayName || t.fullName);
    setEditBio(t.bio || '');
    setEditCertifications((t.certifications || []).join(', '));
    setEditStyles((t.teachingStyles || []).join(', '));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !token || !editTarget) return;
    setSavingProfile(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.updateTeacherProfile(editTarget.id, {
        displayName: editDisplayName.trim(),
        bio: editBio.trim() || null,
        certifications: editCertifications
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        teachingStyles: editStyles
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: true,
      });
      setMessage(`Updated teacher profile for "${editDisplayName.trim()}".`);
      setEditTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update teacher profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const openAssignBatch = (t: InstructorSummary) => {
    setAssignTarget(t);
    const firstUnassigned = batches.find((b) => b.instructorId !== t.id);
    setSelectedBatchId(firstUnassigned?.id || batches[0]?.id || '');
  };

  const handleAssignBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !token || !assignTarget || !selectedBatchId) return;
    setAssigningBatch(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const updated = await client.updateBatch(selectedBatchId, {
        instructorId: assignTarget.id,
      });
      setMessage(
        `Assigned ${assignTarget.displayName || assignTarget.fullName} to batch "${updated.name}" (and synced upcoming scheduled sessions).`
      );
      setAssignTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign teacher to batch');
    } finally {
      setAssigningBatch(false);
    }
  };

  if (!activeTenantId) {
    return (
      <div className="py-12 text-center text-sm text-stone-500">
        Sign in and select a studio to manage Teachers &amp; Profiles.
      </div>
    );
  }

  const formatRate = (t: InstructorSummary) => {
    if (t.payModel === 'HOURLY' && t.hourlyRate != null) return `₹${t.hourlyRate}/hr`;
    if (t.payModel === 'FIXED_MONTHLY' && t.monthlySalary != null) return `₹${t.monthlySalary}/mo`;
    if (t.perSessionRate != null) return `₹${t.perSessionRate}/class`;
    return 'Rate not set';
  };

  const totalBatchesAssigned = teachers.reduce((sum, t) => sum + (t.assignedBatchesCount ?? 0), 0);
  const totalUpcomingSessions = teachers.reduce((sum, t) => sum + (t.upcomingSessionsCount ?? 0), 0);
  const completedProfilesCount = teachers.filter((t) => Boolean(t.bio)).length;

  return (
    <div className="w-full py-2 sm:py-4 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4 dark:border-stone-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Teachers &amp; Instructor Profiles
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Add teacher login accounts &amp; yoga bios, manage certifications/styles, and assign teachers directly to batches.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/classes">
            <Button variant="outline" size="sm">Batches &amp; Classes</Button>
          </Link>
          <Link href="/payroll">
            <Button variant="outline" size="sm">Payroll &amp; Rates</Button>
          </Link>
          {canManage && (
            <Button variant="primary" size="sm" onClick={() => setShowAddModal(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Teacher Profile
            </Button>
          )}
        </div>
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-800 flex items-center justify-between dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} className="font-bold cursor-pointer">×</button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Total Teachers</p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">{teachers.length}</p>
            </div>
            <Users className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Completed Profiles</p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">{completedProfilesCount}</p>
            </div>
            <UserCheck className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Assigned Batches</p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">{totalBatchesAssigned}</p>
            </div>
            <BookOpen className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-stone-500 font-medium">Upcoming Sessions</p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">{totalUpcomingSessions}</p>
            </div>
            <Calendar className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>
      </div>

      {/* Teachers Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => <SkeletonCard key={k} lines={3} />)}
        </div>
      ) : teachers.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="text-sm text-stone-600">No teachers added yet in this studio.</p>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setShowAddModal(true)}>
                <Plus className="h-4 w-4 mr-1" /> Add Your First Teacher
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {teachers.map((t) => {
            const teacherBatches = batches.filter((b) => b.instructorId === t.id);
            return (
              <Card key={t.id} className="flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300/80 hover:shadow-md dark:hover:border-emerald-800">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 font-bold text-sm dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                        {(t.displayName || t.fullName).charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <CardTitle className="text-base">{t.displayName || t.fullName}</CardTitle>
                        {t.displayName && t.displayName !== t.fullName && (
                          <div className="text-[11px] text-stone-400">{t.fullName}</div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant={t.role === 'INSTRUCTOR' ? 'success' : 'outline'}>
                            {t.role}
                          </Badge>
                          <Badge variant="outline">
                            <Wallet className="h-3 w-3 mr-1" />
                            {formatRate(t)}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 flex-1 flex flex-col justify-between text-xs">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-stone-500">
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-emerald-600" />
                        {t.email}
                      </span>
                      {t.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-emerald-600" />
                          {t.phone}
                        </span>
                      )}
                    </div>

                    <p className="text-stone-600 dark:text-stone-300 line-clamp-3">
                      {t.bio || 'No instructor bio added yet. Click Edit Profile to add bio, certifications & styles.'}
                    </p>

                    {(t.certifications?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {t.certifications!.map((cert) => (
                          <span
                            key={cert}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-300"
                          >
                            <Award className="h-3 w-3" /> {cert}
                          </span>
                        ))}
                      </div>
                    )}

                    {(t.teachingStyles?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {t.teachingStyles!.map((st) => (
                          <Badge key={st} variant="outline" className="text-[10px]">
                            {st}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {/* Assigned Batches */}
                    <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 space-y-1.5 dark:border-stone-800 dark:bg-stone-950/60">
                      <div className="flex items-center justify-between font-semibold text-stone-700 dark:text-stone-300">
                        <span>Assigned Batches ({teacherBatches.length})</span>
                        <span className="text-stone-500">{t.upcomingSessionsCount ?? 0} upcoming</span>
                      </div>
                      {teacherBatches.length === 0 ? (
                        <div className="text-[11px] text-stone-400">No batches assigned yet</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {teacherBatches.map((b) => (
                            <Link
                              key={b.id}
                              href={`/classes/batches/${b.id}`}
                              className="rounded bg-white border border-stone-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:border-emerald-400 dark:bg-stone-900 dark:border-stone-700 dark:text-emerald-400"
                            >
                              {b.name}{b.startTime ? ` (${b.startTime})` : ''}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => openEditProfile(t)}
                      >
                        <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Profile
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        disabled={batches.length === 0}
                        onClick={() => openAssignBatch(t)}
                      >
                        Assign to Batch
                      </Button>
                      {activeRole === 'OWNER' && (
                        <Link
                          href={`/instructor?instructorId=${encodeURIComponent(t.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full"
                        >
                          <Button size="sm" variant="primary" className="w-full">
                            Open Dashboard
                          </Button>
                        </Link>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ADD TEACHER PROFILE + ACCOUNT MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  Add Teacher Account &amp; Profile
                </h2>
                <p className="text-xs text-stone-500">
                  Creates active login credentials, instructor profile, compensation rate, and optional batch assignment.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddTeacher} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={addFullName}
                    onChange={(e) => setAddFullName(e.target.value)}
                    placeholder="e.g. Acharya Vikram"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Public Display Name</label>
                  <input
                    type="text"
                    value={addDisplayName}
                    onChange={(e) => setAddDisplayName(e.target.value)}
                    placeholder="Shown on student portal"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Login Email *</label>
                  <input
                    type="email"
                    required
                    value={addEmail}
                    onChange={(e) => setAddEmail(e.target.value)}
                    placeholder="teacher@studio.in"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Mobile Phone</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={addPhone}
                    onChange={(e) => setAddPhone(e.target.value)}
                    placeholder="+91 98..."
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Login Password *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    placeholder="Min 8 chars"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-stone-700 dark:text-stone-300">Instructor Bio</label>
                <textarea
                  rows={2}
                  value={addBio}
                  onChange={(e) => setAddBio(e.target.value)}
                  placeholder="Experience, yoga lineage, specialization..."
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">
                    Certifications (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={addCertifications}
                    onChange={(e) => setAddCertifications(e.target.value)}
                    placeholder="RYT 500, Pranayama Lead"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">
                    Teaching Styles (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={addStyles}
                    onChange={(e) => setAddStyles(e.target.value)}
                    placeholder="Hatha, Ashtanga, Vinyasa"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Pay Model</label>
                  <select
                    value={addPayModel}
                    onChange={(e) => setAddPayModel(e.target.value as any)}
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  >
                    <option value="PER_SESSION">Per Session</option>
                    <option value="HOURLY">Hourly</option>
                    <option value="FIXED_MONTHLY">Fixed Monthly</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">Rate (₹ Optional)</label>
                  <input
                    type="number"
                    min={0}
                    value={addPayRate}
                    onChange={(e) => setAddPayRate(e.target.value)}
                    placeholder="e.g. 800"
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 dark:text-stone-300">
                    Assign to Batch (Optional)
                  </label>
                  <select
                    value={addBatchId}
                    onChange={(e) => setAddBatchId(e.target.value)}
                    className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  >
                    <option value="">None (Assign later)</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}{b.startTime ? ` (${b.startTime})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowAddModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={submittingAdd}>
                  {submittingAdd ? 'Creating...' : 'Create Teacher Profile'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT TEACHER PROFILE MODAL */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-1">
              Edit Profile: {editTarget.fullName}
            </h2>
            <p className="text-xs text-stone-500 mb-4">
              Update display name, studio bio, certifications, and teaching styles.
            </p>
            <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-stone-300">Display Name *</label>
                <input
                  type="text"
                  required
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-stone-300">Bio</label>
                <textarea
                  rows={3}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-stone-300">
                  Certifications (comma-separated)
                </label>
                <input
                  type="text"
                  value={editCertifications}
                  onChange={(e) => setEditCertifications(e.target.value)}
                  placeholder="RYT 500, Iyengar Certified"
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 dark:text-stone-300">
                  Teaching Styles (comma-separated)
                </label>
                <input
                  type="text"
                  value={editStyles}
                  onChange={(e) => setEditStyles(e.target.value)}
                  placeholder="Hatha, Ashtanga, Yin"
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN TEACHER TO BATCH MODAL */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-1">
              Assign {assignTarget.displayName || assignTarget.fullName} to Batch
            </h2>
            <p className="text-xs text-stone-500 mb-4">
              Select the batch to assign this teacher to. All future scheduled sessions of that batch will automatically update to this teacher.
            </p>
            <form onSubmit={handleAssignBatch} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Select Batch *
                </label>
                <select
                  required
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.branchName}{b.startTime ? ` (${b.startTime})` : ''} [Current: {b.instructorName || 'Unassigned'}]
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAssignTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={assigningBatch || !selectedBatchId}>
                  {assigningBatch ? 'Assigning...' : 'Assign Teacher'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
