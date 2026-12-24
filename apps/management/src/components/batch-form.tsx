'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
} from '@yogaos/ui';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Monitor,
  Building2,
  Sparkles,
  Plus,
  Trash2,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import type {
  BatchCategoryType,
  BatchDetails,
  BatchDiscountTypeValue,
  BatchPricingIntervalType,
  BranchDetails,
  DeliveryModeType,
  InstructorSummary,
} from '@yogaos/contracts';
import {
  CATEGORY_LABELS,
  DEFAULT_PRICING_DURATIONS,
  MODE_LABELS,
  PRICING_INTERVAL_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  computeEffectivePrice,
  formatCurrencyAmount,
  fetchPublishedV2SequenceOptions,
  type PublishedSequenceOption,
} from '../lib/batch-display';

export interface PricingPackageDraft {
  id?: string;
  label: string;
  intervalType: BatchPricingIntervalType;
  durationDays: string;
  price: string;
  discountType: BatchDiscountTypeValue;
  discountValue: string;
  isActive: boolean;
}

interface BatchFormProps {
  mode: 'create' | 'edit';
  initialBatch?: BatchDetails | null;
  branches: BranchDetails[];
  instructors: InstructorSummary[];
  currency: string;
  cancelHref: string;
  onCancel: () => void;
  onSaved: (batch: BatchDetails) => void;
}

interface PackageFieldError {
  durationDays?: string;
  price?: string;
  discountValue?: string;
}

interface FieldErrors {
  name?: string;
  branchId?: string;
  startDate?: string;
  endDate?: string;
  packages?: Record<number, PackageFieldError>;
}

const INPUT_CLASS =
  'w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:disabled:bg-stone-800';

const COMPACT_INPUT_CLASS =
  'w-full h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs text-stone-900 placeholder:text-stone-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:disabled:bg-stone-800';

function defaultPackageLabel(intervalType: BatchPricingIntervalType): string {
  if (intervalType === 'MONTHLY') return 'Monthly Package';
  if (intervalType === 'THREE_MONTH') return '3-Month Package';
  if (intervalType === 'YEARLY') return 'Yearly Package';
  return 'Custom Package';
}

function emptyPackage(intervalType: BatchPricingIntervalType = 'MONTHLY'): PricingPackageDraft {
  return {
    label: defaultPackageLabel(intervalType),
    intervalType,
    durationDays: intervalType === 'CUSTOM' ? '45' : DEFAULT_PRICING_DURATIONS[intervalType],
    price: '',
    discountType: 'NONE',
    discountValue: '0',
    isActive: true,
  };
}

function buildInitialPackages(batch?: BatchDetails | null): PricingPackageDraft[] {
  if (!batch?.pricingPackages) return [];
  return batch.pricingPackages.map((p) => ({
    id: p.id,
    label: p.label ?? defaultPackageLabel(p.intervalType),
    intervalType: p.intervalType,
    durationDays: String(p.durationDays),
    price: String(p.price),
    discountType: p.discountType,
    discountValue: String(p.discountValue ?? 0),
    isActive: p.isActive,
  }));
}

export function BatchForm({
  mode,
  initialBatch,
  branches,
  instructors,
  currency,
  cancelHref,
  onCancel,
  onSaved,
}: BatchFormProps) {
  const client = getApiClient();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [name, setName] = useState(() => (mode === 'edit' && initialBatch ? initialBatch.name : ''));
  const [description, setDescription] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.description ?? '' : ''
  );
  const [category, setCategory] = useState<BatchCategoryType>(() =>
    mode === 'edit' && initialBatch
      ? initialBatch.category
      : typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('category') === 'YTTC'
        ? 'YTTC'
        : 'PRACTICING'
  );
  const [customCategoryLabel, setCustomCategoryLabel] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.customCategoryLabel ?? '' : ''
  );
  const [branchId, setBranchId] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.branchId : branches[0]?.id ?? ''
  );
  const [deliveryMode, setDeliveryMode] = useState<DeliveryModeType>(() =>
    mode === 'edit' && initialBatch ? initialBatch.deliveryMode : 'OFFLINE'
  );
  const [meetingUrl, setMeetingUrl] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.meetingUrl ?? '' : ''
  );
  const [startDate, setStartDate] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.startDate.slice(0, 10) : todayIso
  );
  const [endDate, setEndDate] = useState(() =>
    mode === 'edit' && initialBatch && initialBatch.endDate ? initialBatch.endDate.slice(0, 10) : ''
  );
  /** Regular = ongoing class, students pay every month (no end date). Fixed = runs for a set period. */
  const [runType, setRunType] = useState<'REGULAR' | 'FIXED'>(() =>
    mode === 'edit' && initialBatch?.endDate ? 'FIXED' : 'REGULAR'
  );
  const [instructorId, setInstructorId] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.instructorId ?? '' : ''
  );
  const [defaultSequenceVersionId, setDefaultSequenceVersionId] = useState(() =>
    mode === 'edit' && initialBatch ? initialBatch.defaultSequenceVersion?.id ?? '' : ''
  );
  const [packages, setPackages] = useState<PricingPackageDraft[]>(() =>
    mode === 'edit' ? buildInitialPackages(initialBatch) : []
  );

  const [sequenceOptions, setSequenceOptions] = useState<PublishedSequenceOption[]>([]);
  const [sequencesLoading, setSequencesLoading] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  // Sync default branchId if branches finish loading after mount in create mode
  useEffect(() => {
    if (mode === 'create' && !branchId && branches.length > 0) {
      setBranchId(branches[0].id);
    }
  }, [mode, branchId, branches]);

  // Baseline snapshot for reliable unsaved-changes detection
  const initialSnapshot = useMemo(() => {
    if (mode === 'edit' && initialBatch) {
      return JSON.stringify({
        name: initialBatch.name,
        description: initialBatch.description ?? '',
        category: initialBatch.category,
        customCategoryLabel: initialBatch.customCategoryLabel ?? '',
        branchId: initialBatch.branchId,
        deliveryMode: initialBatch.deliveryMode,
        meetingUrl: initialBatch.meetingUrl ?? '',
        startDate: initialBatch.startDate.slice(0, 10),
        endDate: initialBatch.endDate ? initialBatch.endDate.slice(0, 10) : '',
        instructorId: initialBatch.instructorId ?? '',
        defaultSequenceVersionId: initialBatch.defaultSequenceVersion?.id ?? '',
        packages: buildInitialPackages(initialBatch),
      });
    }
    return JSON.stringify({
      name: '',
      description: '',
      category: 'PRACTICING',
      customCategoryLabel: '',
      branchId: branches[0]?.id ?? '',
      deliveryMode: 'OFFLINE',
      meetingUrl: '',
      startDate: todayIso,
      endDate: '',
      instructorId: '',
      defaultSequenceVersionId: '',
      packages: [],
    });
  }, [mode, initialBatch, branches, todayIso]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        description,
        category,
        customCategoryLabel: category === 'OTHER' ? customCategoryLabel : '',
        branchId,
        deliveryMode,
        meetingUrl: deliveryMode !== 'OFFLINE' ? meetingUrl : '',
        startDate,
        endDate,
        instructorId,
        defaultSequenceVersionId,
        packages,
      }),
    [
      name,
      description,
      category,
      customCategoryLabel,
      branchId,
      deliveryMode,
      meetingUrl,
      startDate,
      endDate,
      instructorId,
      defaultSequenceVersionId,
      packages,
    ]
  );

  const isDirty = currentSnapshot !== initialSnapshot;

  useEffect(() => {
    if (!isDirty || submitting) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, submitting]);

  useEffect(() => {
    let cancelled = false;
    setSequencesLoading(true);
    fetchPublishedV2SequenceOptions(client)
      .then((opts) => {
        if (!cancelled) setSequenceOptions(opts);
      })
      .finally(() => {
        if (!cancelled) setSequencesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isYttc = category === 'YTTC';
  /** A YTTC batch follows its course: no dates, prices or schedule. Older ones that already have them stay editable. */
  const hideDates = isYttc && !(mode === 'edit' && initialBatch?.endDate);
  const hideExtras = isYttc && !packages.some((p) => p.id);
  const createLabel = submitting ? (isYttc ? 'Publishing…' : 'Saving Draft…') : isYttc ? 'Create & Publish' : 'Save Draft';

  const updatePkg = (index: number, patch: Partial<PricingPackageDraft>) => {
    setPackages((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, ...patch };
        if (patch.intervalType && patch.intervalType !== 'CUSTOM') {
          next.durationDays = DEFAULT_PRICING_DURATIONS[patch.intervalType];
        }
        if (patch.discountType === 'NONE') {
          next.discountValue = '0';
        }
        return next;
      })
    );
    if (fieldErrors.packages?.[index]) {
      setFieldErrors((prev) => {
        const nextPkgs = { ...(prev.packages ?? {}) };
        delete nextPkgs[index];
        return { ...prev, packages: nextPkgs };
      });
    }
  };

  const removeOrDeactivatePkg = (index: number) => {
    setPackages((prev) => {
      const target = prev[index];
      if (!target) return prev;
      if (target.id) {
        return prev.map((item, idx) => (idx === index ? { ...item, isActive: !item.isActive } : item));
      }
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const validateForm = () => {
    const errors: FieldErrors = {};
    const pkgErrors: Record<number, PackageFieldError> = {};

    if (name.trim().length < 2) {
      errors.name = 'Batch name must be at least 2 characters.';
    }
    if (!branchId) {
      errors.branchId = 'Please select a branch.';
    }
    if (!hideDates && !startDate) {
      errors.startDate = 'Start date is required.';
    }
    if (!hideDates && runType === 'FIXED' && !endDate) {
      errors.endDate = 'Fixed-duration classes need an end date.';
    }
    if (!hideDates && startDate && endDate && endDate < startDate) {
      errors.endDate = 'End date cannot be earlier than start date.';
    }

    const builtPackages = [];
    for (let i = 0; i < (hideExtras ? 0 : packages.length); i++) {
      const pkg = packages[i];
      const rowError: PackageFieldError = {};
      const price = Number(pkg.price);
      const durationDays = Number(pkg.durationDays);
      const discountValue = pkg.discountType === 'NONE' ? 0 : Number(pkg.discountValue || 0);

      if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
        rowError.durationDays = 'Must be 1–3650 days.';
      }
      if (pkg.price === '' || !Number.isFinite(price) || price < 0) {
        rowError.price = 'Enter a non-negative price.';
      }
      if (!Number.isFinite(discountValue) || discountValue < 0) {
        rowError.discountValue = 'Discount must be 0 or greater.';
      } else if (pkg.discountType === 'PERCENT' && discountValue > 100) {
        rowError.discountValue = 'Cannot exceed 100%.';
      } else if (pkg.discountType === 'FIXED' && Number.isFinite(price) && discountValue > price) {
        rowError.discountValue = 'Cannot exceed package price.';
      }

      if (rowError.durationDays || rowError.price || rowError.discountValue) {
        pkgErrors[i] = rowError;
      }

      builtPackages.push({
        ...(pkg.id ? { id: pkg.id } : {}),
        label: pkg.label.trim() || null,
        intervalType: pkg.intervalType,
        durationDays,
        price,
        discountType: pkg.discountType,
        discountValue,
        currency,
        isActive: pkg.isActive,
      });
    }

    if (Object.keys(pkgErrors).length > 0) {
      errors.packages = pkgErrors;
    }

    return { errors, builtPackages };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const { errors, builtPackages } = validateForm();
    setFieldErrors(errors);
    if (errors.name || errors.branchId || errors.startDate || errors.endDate || errors.packages) {
      setSubmitError('Please fix the highlighted fields before saving.');
      return;
    }

    try {
      setSubmitting(true);
      if (mode === 'create') {
        const created = await client.createBatch({
          name: name.trim(),
          description: description.trim() || null,
          branchId,
          category,
          customCategoryLabel: category === 'OTHER' ? customCategoryLabel.trim() || null : null,
          deliveryMode,
          meetingUrl: deliveryMode !== 'OFFLINE' ? meetingUrl.trim() || null : null,
          startDate: hideDates ? undefined : new Date(`${startDate}T00:00:00.000Z`).toISOString(),
          endDate: !hideDates && endDate ? new Date(`${endDate}T23:59:59.000Z`).toISOString() : null,
          instructorId: instructorId || null,
          defaultSequenceVersionId: (!hideExtras && defaultSequenceVersionId) || null,
          status: isYttc ? 'PUBLISHED' : 'DRAFT',
          pricingPackages: builtPackages,
        });
        onSaved(created);
      } else if (initialBatch) {
        const updated = await client.updateBatch(initialBatch.id, {
          name: name.trim(),
          description: description.trim() || null,
          branchId,
          category,
          customCategoryLabel: category === 'OTHER' ? customCategoryLabel.trim() || null : null,
          deliveryMode,
          meetingUrl: deliveryMode !== 'OFFLINE' ? meetingUrl.trim() || null : null,
          startDate: hideDates ? undefined : new Date(`${startDate}T00:00:00.000Z`).toISOString(),
          endDate: !hideDates && endDate ? new Date(`${endDate}T23:59:59.000Z`).toISOString() : null,
          instructorId: instructorId || null,
          defaultSequenceVersionId: defaultSequenceVersionId || null,
          pricingPackages: builtPackages,
        });
        onSaved(updated);
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Could not save batch. Please review your details and retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestCancel = (e?: React.MouseEvent) => {
    if (isDirty) {
      e?.preventDefault();
      setDiscardDialogOpen(true);
      return;
    }
    if (e) {
      e.preventDefault();
    }
    onCancel();
  };

  const selectedBranchName = branches.find((b) => b.id === branchId)?.name || 'Not selected';
  const selectedTeacherName =
    instructors.find((i) => i.id === instructorId)?.fullName || 'Unassigned';
  const selectedSequenceLabel =
    sequenceOptions.find((s) => s.versionId === defaultSequenceVersionId)?.label ||
    (initialBatch?.defaultSequenceVersion
      ? `${initialBatch.defaultSequenceVersion.sequence.title} · v${initialBatch.defaultSequenceVersion.versionNumber}`
      : 'None');
  const activePackagesCount = packages.filter((p) => p.isActive).length;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {/* Top Form Header */}
      <div className="flex flex-col gap-4 border-b border-stone-200 pb-5 dark:border-stone-800 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Link
            href={cancelHref}
            onClick={handleRequestCancel}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 transition-colors hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {mode === 'create' ? 'Back to All Batches' : 'Back to Batch Workspace'}
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
              {mode === 'create' ? 'Create Batch' : `Edit Batch · ${initialBatch?.name ?? ''}`}
            </h1>
            {mode === 'edit' && initialBatch ? (
              <Badge variant={STATUS_BADGE_VARIANT[initialBatch.status] ?? 'default'}>
                {STATUS_LABELS[initialBatch.status] ?? initialBatch.status}
              </Badge>
            ) : (
              <Badge variant={isYttc ? 'success' : 'warning'}>{isYttc ? 'Publishes on create' : 'Draft'}</Badge>
            )}
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {isYttc
              ? 'A YTTC batch needs no dates or weekly schedule. Create it, then assign it to a YTTC course.'
              : 'Configure batch identity, delivery schedule dates, optional defaults, and batch-owned pricing packages.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button type="button" variant="outline" onClick={() => handleRequestCancel()} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting || branches.length === 0}>
            {mode === 'create' ? createLabel : submitting ? 'Saving Changes…' : 'Save Changes'}
          </Button>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Two-Column Responsive Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Section 1: Basic Details */}
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Basic Details</CardTitle>
              <CardDescription>
                Core identity, branch placement, and category classification for this cohort.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label
                  htmlFor="batch-name"
                  className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                >
                  <span>
                    Batch Name <span className="text-red-500">*</span>
                  </span>
                  <span className="text-xs font-normal text-stone-400">Required</span>
                </label>
                <input
                  id="batch-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
                  }}
                  placeholder="e.g., Morning Vinyasa Foundation · Autumn Cohort"
                  aria-invalid={Boolean(fieldErrors.name)}
                  className={`${INPUT_CLASS} ${
                    fieldErrors.name ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                  }`}
                />
                {fieldErrors.name && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="batch-description"
                  className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                >
                  <span>Description</span>
                  <span className="text-xs font-normal text-stone-400">Optional</span>
                </label>
                <textarea
                  id="batch-description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Program goals, focus areas, or participant prerequisites"
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="batch-branch"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>
                      Branch <span className="text-red-500">*</span>
                    </span>
                    <span className="text-xs font-normal text-stone-400">Required</span>
                  </label>
                  <select
                    id="batch-branch"
                    required
                    value={branchId}
                    onChange={(e) => {
                      setBranchId(e.target.value);
                      if (fieldErrors.branchId) setFieldErrors((p) => ({ ...p, branchId: undefined }));
                    }}
                    className={`${INPUT_CLASS} ${
                      fieldErrors.branchId ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                    }`}
                  >
                    {branches.length === 0 ? (
                      <option value="">No branches available</option>
                    ) : (
                      branches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.name}
                        </option>
                      ))
                    )}
                  </select>
                  {fieldErrors.branchId && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.branchId}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="batch-category"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>
                      Category <span className="text-red-500">*</span>
                    </span>
                    <span className="text-xs font-normal text-stone-400">Required</span>
                  </label>
                  <select
                    id="batch-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as BatchCategoryType)}
                    className={INPUT_CLASS}
                  >
                    <option value="PRACTICING">Practicing</option>
                    <option value="YTTC">YTTC</option>
                    <option value="THERAPY">Therapy</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </div>

              {category === 'OTHER' && (
                <div>
                  <label
                    htmlFor="batch-custom-category"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>Custom Category Label</span>
                    <span className="text-xs font-normal text-stone-400">Optional</span>
                  </label>
                  <input
                    id="batch-custom-category"
                    type="text"
                    value={customCategoryLabel}
                    onChange={(e) => setCustomCategoryLabel(e.target.value)}
                    placeholder="e.g., Kids Mindfulness, Corporate Ergonomics"
                    className={INPUT_CLASS}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Section 2: Delivery & Dates */}
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-base">{hideDates ? 'Delivery' : <>Delivery &amp; Dates</>}</CardTitle>
              <CardDescription>
                {hideDates ? 'Choose how trainees attend. The course sets the days and timings.' : 'Choose how students attend and define the active cohort date window.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <span className="mb-2 block text-sm font-medium text-stone-800 dark:text-stone-200">
                  Delivery Mode
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        value: 'OFFLINE',
                        title: 'In-Studio (Offline)',
                        desc: 'In-person classes at branch',
                        Icon: Building2,
                      },
                      {
                        value: 'ONLINE',
                        title: 'Online',
                        desc: 'Live virtual sessions',
                        Icon: Monitor,
                      },
                      {
                        value: 'HYBRID',
                        title: 'Hybrid',
                        desc: 'Studio + online access',
                        Icon: Sparkles,
                      },
                    ] as const
                  ).map(({ value, title, desc, Icon }) => {
                    const selected = deliveryMode === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setDeliveryMode(value)}
                        aria-pressed={selected}
                        className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-all ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/30 dark:ring-emerald-500'
                            : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-800 dark:bg-stone-900 dark:hover:border-stone-700'
                        }`}
                      >
                        <Icon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            selected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-stone-400 dark:text-stone-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-stone-900 dark:text-stone-100">
                            {title}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400">{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {deliveryMode !== 'OFFLINE' && !isYttc && (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  The video class runs inside YogaOS. At class time the teacher presses Enter Classroom and students press Join Class. No Zoom link is needed.
                </p>
              )}
              {deliveryMode !== 'OFFLINE' && initialBatch?.meetingUrl && (
                <div>
                  <label
                    htmlFor="batch-meeting-url"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>Old meeting link (staff only)</span>
                    <span className="text-xs font-normal text-stone-400">Optional</span>
                  </label>
                  <input
                    id="batch-meeting-url"
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.example.com/session"
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              {!hideDates && <>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-stone-800 dark:text-stone-200">How does this class run?</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {([
                    ['REGULAR', 'Regular class', 'Runs every week with no end date. Students pay monthly (or per plan) and renew.'],
                    ['FIXED', 'Fixed duration', 'Runs for a set period, e.g. a 21-day program or a 3-month course.'],
                  ] as const).map(([value, title, hint]) => (
                    <label
                      key={value}
                      className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition ${
                        runType === value
                          ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20 dark:bg-emerald-950/30'
                          : 'border-stone-200 hover:border-stone-300 dark:border-stone-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="batch-run-type"
                        value={value}
                        checked={runType === value}
                        onChange={() => {
                          setRunType(value);
                          if (value === 'REGULAR') setEndDate('');
                          if (fieldErrors.endDate) setFieldErrors((p) => ({ ...p, endDate: undefined }));
                        }}
                        className="mt-1 accent-emerald-600"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</span>
                        <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">{hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="batch-start-date"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>
                      Start Date <span className="text-red-500">*</span>
                    </span>
                    <span className="text-xs font-normal text-stone-400">Required</span>
                  </label>
                  <input
                    id="batch-start-date"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (fieldErrors.startDate || fieldErrors.endDate) {
                        setFieldErrors((p) => ({ ...p, startDate: undefined, endDate: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.startDate)}
                    className={`${INPUT_CLASS} ${
                      fieldErrors.startDate ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                    }`}
                  />
                  {fieldErrors.startDate && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.startDate}</p>
                  )}
                </div>

                {runType === 'FIXED' ? (
                <div>
                  <label
                    htmlFor="batch-end-date"
                    className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span>
                      End Date <span className="text-red-500">*</span>
                    </span>
                    <span className="text-xs font-normal text-stone-400">Required</span>
                  </label>
                  <input
                    id="batch-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      if (fieldErrors.endDate) setFieldErrors((p) => ({ ...p, endDate: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.endDate)}
                    className={`${INPUT_CLASS} ${
                      fieldErrors.endDate ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                    }`}
                  />
                  {fieldErrors.endDate && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.endDate}</p>
                  )}
                </div>
                ) : (
                  <div className="flex items-center rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300">
                    Regular class: no end date. Each student&apos;s fee is tracked month by month under the batch&apos;s Fees tab.
                  </div>
                )}
              </div>
              </>}
            </CardContent>
          </Card>

          {/* Section 3: Default Assignments */}
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Default Assignments</CardTitle>
              <CardDescription>
                {hideExtras ? 'Choose the teacher who takes attendance for this batch, or add one later.' : 'Assign a default teacher or published Studio V3 Sequence now, or configure them later.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="batch-teacher"
                  className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                >
                  <span>Default Teacher</span>
                  <span className="text-xs font-normal text-stone-400">Optional</span>
                </label>
                <select
                  id="batch-teacher"
                  value={instructorId}
                  onChange={(e) => setInstructorId(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">Unassigned (assign later)</option>
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
              </div>

              {!hideExtras && <div>
                <label
                  htmlFor="batch-sequence"
                  className="mb-1.5 flex items-center justify-between text-sm font-medium text-stone-800 dark:text-stone-200"
                >
                  <span>Default Studio V3 Sequence</span>
                  <span className="text-xs font-normal text-stone-400">Optional</span>
                </label>
                <select
                  id="batch-sequence"
                  value={defaultSequenceVersionId}
                  onChange={(e) => setDefaultSequenceVersionId(e.target.value)}
                  disabled={sequencesLoading}
                  className={INPUT_CLASS}
                >
                  <option value="">
                    {sequencesLoading ? 'Loading published sequences…' : 'None selected'}
                  </option>
                  {sequenceOptions.map((opt) => (
                    <option key={opt.versionId} value={opt.versionId}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>}
            </CardContent>
          </Card>

          {/* Section 4: Pricing Packages (a YTTC fee is set on the course) */}
          {!hideExtras && <Card>
            <CardHeader className="pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">Pricing Packages ({currency})</CardTitle>
                  <CardDescription>
                    Batch-owned pricing options and owner-controlled discounts. Saved packages are deactivated rather than deleted to preserve history.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  {(
                    [
                      ['MONTHLY', 'Monthly'],
                      ['THREE_MONTH', '3 Months'],
                      ['YEARLY', 'Yearly'],
                      ['CUSTOM', 'Custom'],
                    ] as const
                  ).map(([interval, label]) => (
                    <Button
                      key={interval}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setPackages((prev) => [...prev, emptyPackage(interval)])}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {packages.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-300 bg-stone-50/60 px-4 py-8 text-center dark:border-stone-700 dark:bg-stone-900/30">
                  <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                    No pricing packages added yet
                  </p>
                  <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                    You can save this batch as a Draft without pricing or add packages above.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {packages.map((pkg, idx) => {
                    const rowErrors = fieldErrors.packages?.[idx] ?? {};
                    const effective = computeEffectivePrice(pkg.price, pkg.discountType, pkg.discountValue);
                    return (
                      <div
                        key={pkg.id ?? `draft-pkg-${idx}`}
                        className={`rounded-lg border p-4 space-y-3 transition-colors ${
                          pkg.isActive
                            ? 'border-stone-200 bg-stone-50/50 dark:border-stone-800 dark:bg-stone-900/40'
                            : 'border-stone-200/80 bg-stone-100/60 opacity-75 dark:border-stone-800 dark:bg-stone-900/20'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5 dark:border-stone-800">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                              {PRICING_INTERVAL_LABELS[pkg.intervalType]}
                            </span>
                            <Badge variant={pkg.isActive ? 'success' : 'outline'}>
                              {pkg.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-4">
                            <div className="text-xs">
                              <span className="text-stone-500 dark:text-stone-400">Effective: </span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {formatCurrencyAmount(effective, currency)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeOrDeactivatePkg(idx)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                            >
                              {pkg.id ? (
                                pkg.isActive ? (
                                  <>Deactivate</>
                                ) : (
                                  <>
                                    <RotateCcw className="h-3 w-3" />
                                    Reactivate
                                  </>
                                )
                              ) : (
                                <>
                                  <Trash2 className="h-3 w-3" />
                                  Remove
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                          <div className="lg:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                              Package Label
                            </label>
                            <input
                              type="text"
                              value={pkg.label}
                              onChange={(e) => updatePkg(idx, { label: e.target.value })}
                              placeholder="Package label"
                              className={COMPACT_INPUT_CLASS}
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                              Interval
                            </label>
                            <select
                              value={pkg.intervalType}
                              onChange={(e) =>
                                updatePkg(idx, { intervalType: e.target.value as BatchPricingIntervalType })
                              }
                              className={COMPACT_INPUT_CLASS}
                            >
                              <option value="MONTHLY">Monthly</option>
                              <option value="THREE_MONTH">3 Months</option>
                              <option value="YEARLY">Yearly</option>
                              <option value="CUSTOM">Custom</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                              Duration (Days)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              value={pkg.durationDays}
                              disabled={pkg.intervalType !== 'CUSTOM'}
                              onChange={(e) => updatePkg(idx, { durationDays: e.target.value })}
                              className={`${COMPACT_INPUT_CLASS} ${
                                rowErrors.durationDays ? 'border-red-500' : ''
                              }`}
                            />
                            {rowErrors.durationDays && (
                              <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                {rowErrors.durationDays}
                              </p>
                            )}
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                              Price ({currency}) *
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              required
                              value={pkg.price}
                              onChange={(e) => updatePkg(idx, { price: e.target.value })}
                              placeholder="0.00"
                              className={`${COMPACT_INPUT_CLASS} ${rowErrors.price ? 'border-red-500' : ''}`}
                            />
                            {rowErrors.price && (
                              <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                {rowErrors.price}
                              </p>
                            )}
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                              Discount
                            </label>
                            <select
                              value={pkg.discountType}
                              onChange={(e) =>
                                updatePkg(idx, { discountType: e.target.value as BatchDiscountTypeValue })
                              }
                              className={COMPACT_INPUT_CLASS}
                            >
                              <option value="NONE">None</option>
                              <option value="PERCENT">Percent (%)</option>
                              <option value="FIXED">Fixed ({currency})</option>
                            </select>
                          </div>

                          {pkg.discountType !== 'NONE' && (
                            <div className="sm:col-span-2 lg:col-span-2">
                              <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                                Discount Value ({pkg.discountType === 'PERCENT' ? '%' : currency})
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={pkg.discountType === 'PERCENT' ? 100 : undefined}
                                step="0.01"
                                value={pkg.discountValue}
                                onChange={(e) => updatePkg(idx, { discountValue: e.target.value })}
                                className={`${COMPACT_INPUT_CLASS} ${
                                  rowErrors.discountValue ? 'border-red-500' : ''
                                }`}
                              />
                              {rowErrors.discountValue && (
                                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                  {rowErrors.discountValue}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>}
        </div>

        {/* Sticky Summary & Actions Sidebar */}
        <div className="lg:col-span-4 lg:sticky lg:top-6 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Batch Summary</CardTitle>
              <CardDescription>Live configuration overview before saving.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <dl className="space-y-2.5 divide-y divide-stone-100 dark:divide-stone-800/80">
                <div className="flex items-center justify-between gap-2 pt-1">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Status</dt>
                  <dd>
                    {mode === 'edit' && initialBatch ? (
                      <Badge variant={STATUS_BADGE_VARIANT[initialBatch.status] ?? 'default'}>
                        {STATUS_LABELS[initialBatch.status] ?? initialBatch.status}
                      </Badge>
                    ) : (
                      <Badge variant={isYttc ? 'success' : 'warning'}>{isYttc ? 'Publishes on create' : 'Draft'}</Badge>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <MapPin className="h-3.5 w-3.5" />
                    Branch
                  </dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100 truncate max-w-[190px]">
                    {selectedBranchName}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Category</dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100">
                    {category === 'OTHER' && customCategoryLabel.trim()
                      ? `Other · ${customCategoryLabel.trim()}`
                      : CATEGORY_LABELS[category]}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Delivery</dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100">
                    {MODE_LABELS[deliveryMode]}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <Calendar className="h-3.5 w-3.5" />
                    Schedule Window
                  </dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100">
                    {hideDates ? 'Follows the course' : `${startDate || '—'} → ${endDate || 'Ongoing'}`}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Default Teacher</dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100 truncate max-w-[190px]">
                    {selectedTeacherName}
                  </dd>
                </div>
                {!hideExtras && <><div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Default Sequence</dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100 truncate max-w-[190px]">
                    {selectedSequenceLabel}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <dt className="text-xs text-stone-500 dark:text-stone-400">Active Pricing</dt>
                  <dd className="text-right font-medium text-stone-900 dark:text-stone-100">
                    {activePackagesCount} {activePackagesCount === 1 ? 'package' : 'packages'}
                  </dd>
                </div></>}
              </dl>

              <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-400 space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-stone-800 dark:text-stone-200">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  {isYttc ? 'Ready for a YTTC course' : 'Draft-safe configuration'}
                </div>
                <p>
                  {isYttc
                    ? 'No dates or weekly schedule needed. Only YTTC courses can use this batch, and regular students never see it.'
                    : 'No rooms, class types, or weekly slots are required yet. Add the weekly schedule after saving, then publish.'}
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Button type="submit" disabled={submitting || branches.length === 0} className="w-full">
                  {mode === 'create' ? createLabel : submitting ? 'Saving Changes…' : 'Save Changes'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleRequestCancel()}
                  disabled={submitting}
                  className="w-full"
                >
                  Cancel
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      {discardDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved changes"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Discard unsaved changes?
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              You have unsaved changes in this batch form. Leaving now will discard them.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setDiscardDialogOpen(false)}>
                Keep Editing
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  setDiscardDialogOpen(false);
                  onCancel();
                }}
              >
                Discard Changes
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
