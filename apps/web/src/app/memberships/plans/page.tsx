'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import { ImageIcon, Plus, Sparkles, Upload, X } from 'lucide-react';
import type {
  MembershipPlanDetails,
  CreateMembershipPlanRequest,
  UpdateMembershipPlanRequest,
  BranchDetails,
  BatchDetails,
} from '@yogaos/contracts';

export default function MembershipPlansPage() {
  const { activeTenantId, activeRole, token } = useAuth();
  const [plans, setPlans] = useState<MembershipPlanDetails[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [batches, setBatches] = useState<BatchDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filter state
  const [filterType, setFilterType] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<MembershipPlanDetails | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [planType, setPlanType] = useState<'TIME_UNLIMITED' | 'CLASS_PACK' | 'SINGLE_DROP_IN' | 'COURSE_PACKAGE'>('COURSE_PACKAGE');
  const [price, setPrice] = useState<number>(2500);
  const [taxRatePercent, setTaxRatePercent] = useState<number>(18);
  const [sacCode, setSacCode] = useState('9992');
  const [validityDays, setValidityDays] = useState<number>(30);
  const [creditCount, setCreditCount] = useState<number>(10);
  const [maxFreezesAllowed, setMaxFreezesAllowed] = useState<number>(1);
  const [maxFreezeDays, setMaxFreezeDays] = useState<number>(14);
  const [isMultiBranchValid, setIsMultiBranchValid] = useState(true);
  const [homeBranchId, setHomeBranchId] = useState<string>('');
  const [batchId, setBatchId] = useState<string>('');
  const [autoEnrollClasses, setAutoEnrollClasses] = useState(true);
  const [yogaStyle, setYogaStyle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [includedYogaTopics, setIncludedYogaTopics] = useState<string[]>([]);
  const [topicDraft, setTopicDraft] = useState('');

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER';

  const loadData = async () => {
    if (!activeTenantId) return;
    try {
      setLoading(true);
      setError(null);
      const [plansData, branchesData, batchesRes] = await Promise.all([
        client.getMembershipPlans({
          planType: filterType !== 'ALL' ? (filterType as any) : undefined,
          isActive: showArchived ? undefined : true,
          search: searchTerm || undefined,
        }),
        client.getBranches().catch(() => []),
        client.getBatches({ status: 'ACTIVE', limit: 100 }).catch(() => ({ batches: [] })),
      ]);
      setPlans(plansData);
      setBranches(branchesData);
      setBatches(batchesRes.batches || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load membership plans');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTenantId, filterType, showArchived]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  const openCreateModal = (presetType: 'COURSE_PACKAGE' | 'CLASS_PACK' = 'COURSE_PACKAGE') => {
    setEditingPlan(null);
    const defaultBatch = batches[0];
    setName(presetType === 'COURSE_PACKAGE' && defaultBatch ? `${defaultBatch.name} (Monthly)` : '');
    setDescription('');
    setPlanType(presetType);
    setPrice(presetType === 'COURSE_PACKAGE' ? 2500 : 3500);
    setTaxRatePercent(18);
    setSacCode('9992');
    setValidityDays(30);
    setCreditCount(10);
    setMaxFreezesAllowed(1);
    setMaxFreezeDays(14);
    setIsMultiBranchValid(true);
    setHomeBranchId(branches[0]?.id || '');
    setBatchId(presetType === 'COURSE_PACKAGE' ? defaultBatch?.id || '' : '');
    setAutoEnrollClasses(presetType === 'COURSE_PACKAGE');
    setYogaStyle(
      presetType === 'COURSE_PACKAGE' && defaultBatch ? defaultBatch.classTypeName || 'Hatha Yoga' : ''
    );
    setImageUrl('');
    setIncludedYogaTopics(
      presetType === 'COURSE_PACKAGE'
        ? ['Surya Namaskar', 'Pranayama', 'Guided Relaxation']
        : []
    );
    setTopicDraft('');
    setShowCreateModal(true);
  };

  const openEditModal = (plan: MembershipPlanDetails) => {
    setEditingPlan(plan);
    setName(plan.name);
    setDescription(plan.description || '');
    setPlanType(plan.planType);
    setPrice(plan.price);
    setTaxRatePercent(plan.taxRatePercent);
    setSacCode(plan.sacCode);
    setValidityDays(plan.validityDays);
    setCreditCount(plan.creditCount || 10);
    setMaxFreezesAllowed(plan.maxFreezesAllowed);
    setMaxFreezeDays(plan.maxFreezeDays);
    setIsMultiBranchValid(plan.isMultiBranchValid);
    setHomeBranchId(plan.homeBranchId || '');
    setBatchId(plan.batchId || '');
    setAutoEnrollClasses(Boolean(plan.autoEnrollClasses || plan.planType === 'COURSE_PACKAGE'));
    setYogaStyle(plan.yogaStyle || '');
    setImageUrl(plan.imageUrl || '');
    setIncludedYogaTopics(plan.includedYogaTopics || []);
    setTopicDraft('');
    setShowCreateModal(true);
  };

  const addYogaTopic = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    setIncludedYogaTopics((prev) =>
      prev.some((t) => t.toLowerCase() === cleaned.toLowerCase()) ? prev : [...prev, cleaned]
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });
      const uploaded = await client.uploadMediaFile({
        fileName: file.name,
        mimeType: file.type || 'image/png',
        mediaType: 'IMAGE',
        contentBase64,
      });
      setImageUrl(uploaded.url);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload package photo');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmitPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const isNoCreditsType = planType === 'TIME_UNLIMITED' || planType === 'COURSE_PACKAGE';
      if (planType === 'COURSE_PACKAGE' && !batchId) {
        setError('Please select a Course / Batch for this Monthly Course Package.');
        return;
      }
      if (editingPlan) {
        await client.updateMembershipPlan(editingPlan.id, {
          name,
          description: description || null,
          price,
          taxRatePercent,
          sacCode,
          validityDays,
          creditCount: isNoCreditsType ? null : creditCount,
          maxFreezesAllowed,
          maxFreezeDays,
          isMultiBranchValid,
          homeBranchId: homeBranchId || null,
          batchId: planType === 'COURSE_PACKAGE' ? batchId : null,
          autoEnrollClasses: planType === 'COURSE_PACKAGE' ? autoEnrollClasses : false,
          yogaStyle: yogaStyle.trim() || null,
          imageUrl: imageUrl.trim() || null,
          includedYogaTopics,
        });
        setSuccessMsg(`Package / plan "${name}" updated successfully`);
      } else {
        await client.createMembershipPlan({
          name,
          description: description || null,
          planType,
          price,
          taxRatePercent,
          sacCode,
          validityDays,
          creditCount: isNoCreditsType ? null : creditCount,
          maxFreezesAllowed,
          maxFreezeDays,
          isMultiBranchValid,
          homeBranchId: homeBranchId || null,
          batchId: planType === 'COURSE_PACKAGE' ? batchId : null,
          autoEnrollClasses: planType === 'COURSE_PACKAGE' ? autoEnrollClasses : false,
          yogaStyle: yogaStyle.trim() || null,
          imageUrl: imageUrl.trim() || null,
          includedYogaTopics,
        });
        setSuccessMsg(`Package / plan "${name}" created successfully`);
      }
      setShowCreateModal(false);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save membership plan');
    }
  };

  const handleArchivePlan = async (plan: MembershipPlanDetails) => {
    if (!confirm(`Are you sure you want to archive "${plan.name}"? Existing active student memberships will be preserved.`)) {
      return;
    }
    try {
      setError(null);
      await client.archiveMembershipPlan(plan.id);
      setSuccessMsg(`Plan "${plan.name}" archived`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to archive plan');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Packages, Plans &amp; Course Pricing
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Create Monthly Course Packages (students pay once &amp; auto-enroll without booking class-by-class), Unlimited passes, or Credit packs.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => openCreateModal('COURSE_PACKAGE')}>
              + New Monthly Course Package
            </Button>
            <Button variant="outline" onClick={() => openCreateModal('CLASS_PACK')}>
              + Credit Pack / Plan
            </Button>
          </div>
        )}
      </div>

      {/* Notifications */}
      {error && (
        <div className="rounded-md bg-rose-50 p-4 text-sm text-rose-800 border border-rose-200">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-md bg-emerald-50 p-4 text-sm text-emerald-800 border border-emerald-200">
          {successMsg}
        </div>
      )}

      {/* Filter and Search Bar */}
      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleSearch} className="flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <input
                type="text"
                placeholder="Search plans by name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="rounded-md border border-stone-300 px-3 py-1.5 text-sm w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <Button type="submit" variant="outline" size="sm">
                Search
              </Button>

              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">All Packages &amp; Plans</option>
                <option value="COURSE_PACKAGE">Monthly Course Packages</option>
                <option value="TIME_UNLIMITED">Unlimited Time-based</option>
                <option value="CLASS_PACK">Class Packs</option>
                <option value="SINGLE_DROP_IN">Single Drop-in</option>
              </select>

              <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                />
                Include archived
              </label>
            </div>
            <div className="text-xs text-stone-500">
              Showing {plans.length} plan{plans.length === 1 ? '' : 's'}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Plans Grid */}
      {loading ? (
        <div className="py-12 text-center text-sm text-stone-500">Loading membership plans...</div>
      ) : plans.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <div className="text-sm font-semibold text-stone-900">No membership plans found</div>
            <p className="mt-1 text-xs text-stone-500">
              Get started by creating unlimited monthly plans, class packs, or drop-in passes.
            </p>
            {canManage && (
              <div className="mt-4">
                <Button size="sm" onClick={() => openCreateModal('COURSE_PACKAGE')}>
                  + Create Monthly Course Package
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {plans.map((plan) => (
            <Card key={plan.id} className={`overflow-hidden ${!plan.isActive ? 'opacity-70 bg-stone-50 dark:bg-stone-900/50' : ''}`}>
              {plan.imageUrl ? (
                <div className="relative h-40 w-full overflow-hidden border-b border-stone-200 dark:border-stone-800">
                  <img
                    src={plan.imageUrl}
                    alt={plan.name}
                    className="h-full w-full object-cover"
                  />
                  {plan.yogaStyle && (
                    <span className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                      <Sparkles className="h-3 w-3 text-emerald-300" />
                      {plan.yogaStyle}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex h-20 items-center justify-between border-b border-stone-200 bg-gradient-to-r from-emerald-50 via-stone-50 to-amber-50 px-5 dark:border-stone-800 dark:from-emerald-950/50 dark:via-stone-900 dark:to-stone-900">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>{plan.yogaStyle || plan.classTypeName || 'Yoga Studio Program'}</span>
                  </div>
                  {plan.courseLevel && (
                    <Badge variant="outline" className="text-[10px]">
                      {plan.courseLevel.replace('_', ' ')}
                    </Badge>
                  )}
                </div>
              )}
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    variant={
                      plan.planType === 'COURSE_PACKAGE'
                        ? 'success'
                        : plan.planType === 'TIME_UNLIMITED'
                        ? 'default'
                        : plan.planType === 'CLASS_PACK'
                        ? 'success'
                        : 'outline'
                    }
                  >
                    {plan.planType === 'COURSE_PACKAGE'
                      ? 'Monthly Course Package'
                      : plan.planType === 'TIME_UNLIMITED'
                      ? 'Unlimited'
                      : plan.planType === 'CLASS_PACK'
                      ? `${plan.creditCount} Classes Pack`
                      : 'Drop-In Pass'}
                  </Badge>
                  {!plan.isActive ? (
                    <span className="text-[11px] font-semibold text-stone-500 uppercase">Archived</span>
                  ) : (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase">Active</span>
                  )}
                </div>
                <CardTitle className="text-lg mt-2">{plan.name}</CardTitle>
                {(plan.instructorName || plan.yogaStyle) && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {plan.yogaStyle ? `Yoga Type: ${plan.yogaStyle}` : ''}
                    {plan.yogaStyle && plan.instructorName ? ' • ' : ''}
                    {plan.instructorName ? `Teacher: ${plan.instructorName}` : ''}
                  </p>
                )}
                {plan.description && (
                  <CardDescription className="line-clamp-2">{plan.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-4 pt-0">
                <div className="rounded-lg bg-stone-50 p-3 border border-stone-100 dark:bg-stone-800/60 dark:border-stone-800">
                  <div className="text-2xl font-bold text-stone-900 dark:text-stone-100">
                    ₹{plan.price.toLocaleString('en-IN')}
                    <span className="text-xs font-normal text-stone-500 ml-1">
                      / {plan.validityDays} days
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    +{plan.taxRatePercent}% GST (SAC {plan.sacCode})
                  </div>
                </div>

                {plan.includedYogaTopics && plan.includedYogaTopics.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Yoga Included in Package:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {plan.includedYogaTopics.map((topic) => (
                        <span
                          key={topic}
                          className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {plan.planType === 'COURSE_PACKAGE' && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs space-y-1 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                    <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                      Course: {plan.batchName || 'Linked Batch'}
                    </div>
                    {plan.batchScheduleLabel && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        {plan.batchScheduleLabel}
                      </div>
                    )}
                    <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                      ✓ Auto-enrolls all classes (no repeated booking needed)
                    </div>
                  </div>
                )}

                <div className="space-y-2 text-xs text-stone-600 dark:text-stone-400">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Validity:</span>
                    <span className="font-medium text-stone-900 dark:text-stone-100">{plan.validityDays} calendar days</span>
                  </div>
                  {plan.creditCount !== null && (
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500">Class Credits:</span>
                      <span className="font-medium text-stone-900 dark:text-stone-100">{plan.creditCount} attendances</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Freeze Policy:</span>
                    <span className="font-medium text-stone-900">
                      {plan.maxFreezesAllowed > 0
                        ? `Up to ${plan.maxFreezesAllowed} freeze (${plan.maxFreezeDays} days max)`
                        : 'No freeze allowed'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Studio Branch:</span>
                    <span className="font-medium text-stone-900">
                      {plan.isMultiBranchValid
                        ? 'All Studio Branches'
                        : plan.homeBranchName || 'Home Branch Only'}
                    </span>
                  </div>
                </div>

                {canManage && plan.isActive && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                    <Button variant="outline" size="sm" onClick={() => openEditModal(plan)}>
                      Edit
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => handleArchivePlan(plan)}>
                      Archive
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      {showCreateModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto dark:border-stone-800 dark:bg-stone-900">
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-1">
              {editingPlan ? `Edit Package: ${editingPlan.name}` : 'Create Monthly Package / Plan'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
              {editingPlan
                ? 'Editing this plan applies to future enrollments.'
                : 'Link a Monthly Course Package to a batch so students pay once and attend automatically without booking every class.'}
            </p>

            <form onSubmit={handleSubmitPlan} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">Package / Plan Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Morning Hatha Course — Monthly"
                  className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Course benefits, schedule highlights, or level prerequisites..."
                  className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Yoga Type & Cover Photo */}
              <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-3 space-y-3 dark:border-stone-800 dark:bg-stone-950/50">
                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">
                    Yoga Type / Style (e.g. Hatha Yoga, Ashtanga, Power Yoga)
                  </label>
                  <input
                    type="text"
                    value={yogaStyle}
                    onChange={(e) => setYogaStyle(e.target.value)}
                    placeholder="e.g. Hatha Yoga, Weight Loss & Core, Pranayama"
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-stone-700 dark:bg-stone-900"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      'Hatha Yoga',
                      'Ashtanga Vinyasa',
                      'Pranayama & Meditation',
                      'Power Yoga & Fat Loss',
                      'Yin & Restorative',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setYogaStyle(preset)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          yogaStyle === preset
                            ? 'bg-emerald-600 text-white'
                            : 'bg-stone-200/80 text-stone-700 hover:bg-stone-300 dark:bg-stone-800 dark:text-stone-300'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">
                    Package Cover Photo (Upload Photo or Paste URL)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer">
                      <Upload className="h-3.5 w-3.5 text-emerald-600" />
                      <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        disabled={uploadingPhoto}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="https://... or upload from device"
                      className="flex-1 min-w-[160px] rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-stone-700 dark:bg-stone-900"
                    />
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="rounded p-1 text-stone-400 hover:bg-stone-200 hover:text-stone-700 dark:hover:bg-stone-800 cursor-pointer"
                        title="Remove Photo"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {imageUrl && (
                    <div className="mt-2 relative h-28 w-full overflow-hidden rounded-lg border border-stone-200 dark:border-stone-700">
                      <img src={imageUrl} alt="Package preview" className="h-full w-full object-cover" />
                    </div>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">
                    Included Yogas &amp; Practices (Students will see these items)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={topicDraft}
                      onChange={(e) => setTopicDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addYogaTopic(topicDraft);
                          setTopicDraft('');
                        }
                      }}
                      placeholder="e.g. Surya Namaskar, Kapalbhati, Backbends..."
                      className="flex-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-stone-700 dark:bg-stone-900"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        addYogaTopic(topicDraft);
                        setTopicDraft('');
                      }}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add
                    </Button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      'Surya Namaskar',
                      'Pranayama',
                      'Standing Asanas',
                      'Core & Weight Loss',
                      'Flexibility & Backbends',
                      'Guided Shavasana',
                    ].map((preset) => {
                      const exists = includedYogaTopics.some(
                        (t) => t.toLowerCase() === preset.toLowerCase()
                      );
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            exists
                              ? setIncludedYogaTopics((prev) =>
                                  prev.filter((t) => t.toLowerCase() !== preset.toLowerCase())
                                )
                              : addYogaTopic(preset)
                          }
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                            exists
                              ? 'bg-emerald-600 text-white'
                              : 'bg-stone-200/80 text-stone-700 hover:bg-stone-300 dark:bg-stone-800 dark:text-stone-300'
                          }`}
                        >
                          {exists ? `✓ ${preset}` : `+ ${preset}`}
                        </button>
                      );
                    })}
                  </div>
                  {includedYogaTopics.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {includedYogaTopics.map((topic) => (
                        <span
                          key={topic}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                        >
                          <span>{topic}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setIncludedYogaTopics((prev) => prev.filter((item) => item !== topic))
                            }
                            className="hover:text-red-600 cursor-pointer"
                            aria-label={`Remove ${topic}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {!editingPlan && (
                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">Package Type *</label>
                  <select
                    value={planType}
                    onChange={(e) => {
                      const next = e.target.value as any;
                      setPlanType(next);
                      if (next === 'COURSE_PACKAGE') {
                        setAutoEnrollClasses(true);
                        if (!batchId && batches[0]) setBatchId(batches[0].id);
                      } else {
                        setAutoEnrollClasses(false);
                      }
                    }}
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="COURSE_PACKAGE">Monthly Course Package (Pay once, auto-enrolled in batch)</option>
                    <option value="TIME_UNLIMITED">Studio Unlimited (All courses, time-based)</option>
                    <option value="CLASS_PACK">Class Pack (Debits 1 credit per class)</option>
                    <option value="SINGLE_DROP_IN">Single Drop-in (1 class attendance)</option>
                  </select>
                </div>
              )}

              {planType === 'COURSE_PACKAGE' && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                  <div>
                    <label className="font-semibold text-emerald-900 dark:text-emerald-200 block mb-1">
                      Select Course / Class Batch *
                    </label>
                    {batches.length === 0 ? (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        No active batches found. Create a batch first in Classes &amp; Batches.
                      </p>
                    ) : (
                      <select
                        required
                        value={batchId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setBatchId(id);
                          const b = batches.find((item) => item.id === id);
                          if (b && !editingPlan) {
                            setName(`${b.name} (Monthly)`);
                            if (!yogaStyle && b.classTypeName) {
                              setYogaStyle(b.classTypeName);
                            }
                          }
                        }}
                        className="w-full rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm dark:border-emerald-700"
                      >
                        <option value="">-- Pick Course Batch --</option>
                        {batches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.startTime} - {b.endTime} • {b.classTypeName})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-emerald-900 dark:text-emerald-200">
                    <input
                      type="checkbox"
                      checked={autoEnrollClasses}
                      onChange={(e) => setAutoEnrollClasses(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                    />
                    Auto-enroll student into all scheduled classes of this course (no manual booking needed)
                  </label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">Price (₹) *</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={price}
                    onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">Validity (Days) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={validityDays}
                    onChange={(e) => setValidityDays(parseInt(e.target.value, 10) || 1)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      { label: '1 Mo (30d)', days: 30 },
                      { label: '3 Mo (90d)', days: 90 },
                      { label: '1 Yr (365d)', days: 365 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => setValidityDays(preset.days)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          validityDays === preset.days
                            ? 'bg-emerald-600 text-white'
                            : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {planType !== 'TIME_UNLIMITED' && planType !== 'COURSE_PACKAGE' && (
                <div>
                  <label className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">
                    Class Credits Count {planType === 'CLASS_PACK' ? '*' : ''}
                  </label>
                  <input
                    type="number"
                    min={1}
                    required={planType === 'CLASS_PACK'}
                    value={creditCount}
                    onChange={(e) => setCreditCount(parseInt(e.target.value, 10) || 1)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-stone-700 block mb-1">GST Rate (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={taxRatePercent}
                    onChange={(e) => setTaxRatePercent(parseFloat(e.target.value) || 0)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-stone-700 block mb-1">SAC Code</label>
                  <input
                    type="text"
                    value={sacCode}
                    onChange={(e) => setSacCode(e.target.value)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-stone-700 block mb-1">Max Freezes Allowed</label>
                  <input
                    type="number"
                    min={0}
                    value={maxFreezesAllowed}
                    onChange={(e) => setMaxFreezesAllowed(parseInt(e.target.value, 10) || 0)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-stone-700 block mb-1">Max Freeze Days</label>
                  <input
                    type="number"
                    min={0}
                    value={maxFreezeDays}
                    onChange={(e) => setMaxFreezeDays(parseInt(e.target.value, 10) || 0)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-stone-100 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-stone-800">
                  <input
                    type="checkbox"
                    checked={isMultiBranchValid}
                    onChange={(e) => setIsMultiBranchValid(e.target.checked)}
                    className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Valid Across All Branches (Multi-branch)
                </label>

                {!isMultiBranchValid && (
                  <div>
                    <label className="font-semibold text-stone-700 block mb-1">Home Branch Restriction</label>
                    <select
                      value={homeBranchId}
                      onChange={(e) => setHomeBranchId(e.target.value)}
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">Select branch</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.city})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-100">
                <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit">
                  {editingPlan ? 'Save Changes' : 'Create Plan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
