import type {
  BatchCategoryType,
  BatchDetails,
  BatchPricingIntervalType,
  BatchStatusType,
  DeliveryModeType,
} from '@yogaos/contracts';

export const CATEGORY_LABELS: Record<BatchCategoryType, string> = {
  YTTC: 'YTTC',
  PRACTICING: 'Practicing',
  THERAPY: 'Therapy',
  OTHER: 'Other',
};

export const CATEGORY_BADGE_CLASSES: Record<BatchCategoryType, string> = {
  YTTC: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  PRACTICING: 'border-stone-200 bg-stone-100 text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200',
  THERAPY: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300',
  OTHER: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300',
};

export const STATUS_LABELS: Record<BatchStatusType, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Active (Legacy)',
  PUBLISHED: 'Published',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
};

export const STATUS_BADGE_VARIANT: Record<
  BatchStatusType,
  'default' | 'success' | 'warning' | 'destructive' | 'outline'
> = {
  DRAFT: 'warning',
  ACTIVE: 'success',
  PUBLISHED: 'success',
  PAUSED: 'outline',
  COMPLETED: 'default',
  ARCHIVED: 'destructive',
};

export const MODE_LABELS: Record<DeliveryModeType, string> = {
  OFFLINE: 'In-Studio',
  ONLINE: 'Online',
  HYBRID: 'Hybrid',
};

export const MODE_BADGE_CLASSES: Record<DeliveryModeType, string> = {
  OFFLINE: 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300',
  ONLINE: 'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-300',
  HYBRID: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300',
};

export const PRICING_INTERVAL_LABELS: Record<BatchPricingIntervalType, string> = {
  MONTHLY: 'Monthly',
  THREE_MONTH: '3 Months',
  YEARLY: 'Yearly',
  CUSTOM: 'Custom',
};

export const DEFAULT_PRICING_DURATIONS: Record<Exclude<BatchPricingIntervalType, 'CUSTOM'>, string> = {
  MONTHLY: '30',
  THREE_MONTH: '90',
  YEARLY: '365',
};

export function computeEffectivePrice(
  priceInput: number | string,
  discountType: 'NONE' | 'PERCENT' | 'FIXED',
  discountValInput: number | string = 0
): number {
  const price = Number(priceInput);
  const discountVal = Number(discountValInput || 0);
  if (!Number.isFinite(price) || price < 0) return 0;
  if (!Number.isFinite(discountVal) || discountVal < 0 || discountType === 'NONE') {
    return Number(price.toFixed(2));
  }
  if (discountType === 'PERCENT') {
    return Math.max(0, Number((price * (1 - discountVal / 100)).toFixed(2)));
  }
  return Math.max(0, Number((price - discountVal).toFixed(2)));
}

export function formatBatchCategory(batch: Pick<BatchDetails, 'category' | 'customCategoryLabel'>): string {
  const base = CATEGORY_LABELS[batch.category] ?? batch.category;
  if (batch.category === 'OTHER' && batch.customCategoryLabel) {
    return `${base} · ${batch.customCategoryLabel}`;
  }
  return base;
}

/** A YTTC batch without an end date follows its course, so it shows no dates. */
export function formatBatchDates(batch: Pick<BatchDetails, 'category' | 'startDate' | 'endDate'>): string {
  if (batch.category === 'YTTC' && !batch.endDate) return 'Follows the course';
  return `${formatDateShort(batch.startDate)} – ${formatDateShort(batch.endDate)}`;
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Ongoing';
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const MONDAY_TO_SUNDAY: Array<{ dayOfWeek: number; label: string; short: string }> = [
  { dayOfWeek: 1, label: 'Monday', short: 'Mon' },
  { dayOfWeek: 2, label: 'Tuesday', short: 'Tue' },
  { dayOfWeek: 3, label: 'Wednesday', short: 'Wed' },
  { dayOfWeek: 4, label: 'Thursday', short: 'Thu' },
  { dayOfWeek: 5, label: 'Friday', short: 'Fri' },
  { dayOfWeek: 6, label: 'Saturday', short: 'Sat' },
  { dayOfWeek: 0, label: 'Sunday', short: 'Sun' },
];

export interface PublishedSequenceOption {
  versionId: string;
  label: string;
}

export async function fetchPublishedV2SequenceOptions(client: {
  getSequencesV2: (q: string) => Promise<any>;
  getSequenceV2: (id: string) => Promise<any>;
}): Promise<PublishedSequenceOption[]> {
  try {
    const res = await client.getSequencesV2('');
    const items = res?.data ?? [];
    const details = await Promise.all(
      items.map((item: any) => client.getSequenceV2(item.id).catch(() => null))
    );
    const options: PublishedSequenceOption[] = [];
    for (const seqRes of details) {
      const seq = seqRes?.data;
      if (!seq) continue;
      const publishedVersions = (seq.versions ?? [])
        .filter((v: any) => v.status === 'PUBLISHED' && v.publishedAt)
        .sort((a: any, b: any) => b.versionNumber - a.versionNumber);
      for (const v of publishedVersions) {
        options.push({
          versionId: v.id,
          label: `${seq.title} · v${v.versionNumber} (${Math.round((v.totalEstimatedDurationSecs || 0) / 60)} min)`,
        });
      }
    }
    return options;
  } catch {
    return [];
  }
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
