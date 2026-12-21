'use client';

import React, { useState } from 'react';

export interface StudioWebsiteRenderBranding {
  studioName: string;
  tagline: string;
  logoUrl: string;
  faviconUrl: string;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  headingFont: 'inter' | 'serif' | 'dm-sans' | 'lora' | 'outfit';
  bodyFont: 'inter' | 'serif' | 'dm-sans' | 'lora' | 'outfit';
}

export interface StudioWebsiteRenderContact {
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  hours: string;
  mapUrl: string;
}

export interface StudioWebsiteRenderSocial {
  instagram: string;
  facebook: string;
  youtube: string;
  linkedin: string;
  website: string;
}

export interface StudioWebsiteRenderNavItem {
  id: string;
  label: string;
  href: string;
  visible: boolean;
  order: number;
}

export interface StudioWebsiteRenderListItem {
  id: string;
  title: string;
  description: string;
  author: string;
  role: string;
  imageUrl: string;
}

export interface StudioWebsiteRenderSection {
  id: string;
  type:
    | 'HERO'
    | 'ABOUT'
    | 'CLASSES'
    | 'TEACHERS'
    | 'BENEFITS'
    | 'GALLERY'
    | 'TESTIMONIALS'
    | 'FAQ'
    | 'CONTACT'
    | 'CTA';
  visible: boolean;
  order: number;
  eyebrow: string;
  heading: string;
  subheading: string;
  body: string;
  imageUrl: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  items: StudioWebsiteRenderListItem[];
}

export interface StudioWebsiteRenderPage {
  id: string;
  slug: string;
  title: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  isSystem: boolean;
  visible: boolean;
  sections: StudioWebsiteRenderSection[];
}

export interface StudioWebsiteRenderConfig {
  branding: StudioWebsiteRenderBranding;
  contact: StudioWebsiteRenderContact;
  social: StudioWebsiteRenderSocial;
  navigation: StudioWebsiteRenderNavItem[];
  pages: StudioWebsiteRenderPage[];
}

export interface StudioWebsiteRenderBatch {
  id: string;
  name: string;
  description: string | null;
  category: string;
  customCategoryLabel: string | null;
  deliveryMode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  branchName: string;
  branchCity: string | null;
  branchAddress: string | null;
  instructorName: string | null;
  instructorBio: string | null;
  startDate: string;
  endDate: string | null;
  capacity: number | null;
  sessionDurationMins: number;
  dropInPrice: number | null;
  currency: string;
  weeklySlots: Array<{
    id: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    title: string | null;
  }>;
  pricingPackages: Array<{
    id: string;
    name: string;
    intervalType: string;
    durationDays: number;
    price: number;
    effectivePrice: number;
    currency: string;
    discountType: string;
    discountValue: number;
  }>;
}

export interface StudioWebsiteRenderTeacher {
  id: string;
  displayName: string;
  bio: string | null;
  certifications: string[];
  teachingStyles: string[];
}

export interface StudioWebsiteRenderBranch {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  streetAddress: string | null;
}

export interface StudioWebsiteInquirySubmitPayload {
  fullName: string;
  phone: string;
  email?: string;
  branchId?: string;
  interestedProgram?: string;
  notes?: string;
}

export interface StudioWebsiteRendererProps {
  slug: string;
  config: StudioWebsiteRenderConfig;
  page: StudioWebsiteRenderPage;
  batches: StudioWebsiteRenderBatch[];
  teachers: StudioWebsiteRenderTeacher[];
  branches: StudioWebsiteRenderBranch[];
  isPreview?: boolean;
  previewMode?: 'desktop' | 'mobile';
  onNavigate?: (href: string) => void;
  onSubmitInquiry?: (
    payload: StudioWebsiteInquirySubmitPayload
  ) => Promise<{ message: string }>;
}

const FONT_FAMILIES: Record<string, string> = {
  inter: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  'dm-sans': '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  lora: '"Lora", ui-serif, Georgia, serif',
  outfit: '"Outfit", ui-sans-serif, system-ui, sans-serif',
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatMoney(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

function safeHref(url: string | undefined | null): string {
  if (!url) return '#';
  const trimmed = url.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return '#';
  }
  return '#';
}

function categoryLabel(category: string, custom: string | null): string {
  if (category === 'OTHER' && custom) return custom;
  if (category === 'YTTC') return 'YTTC';
  if (category === 'THERAPY') return 'Therapy';
  if (category === 'PRACTICING') return 'Practicing';
  return category;
}

function WebsiteInquiryForm({
  branches,
  batches,
  primaryColor,
  isPreview,
  onSubmitInquiry,
}: {
  branches: StudioWebsiteRenderBranch[];
  batches: StudioWebsiteRenderBatch[];
  primaryColor: string;
  isPreview?: boolean;
  onSubmitInquiry?: (
    payload: StudioWebsiteInquirySubmitPayload
  ) => Promise<{ message: string }>;
}) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchId, setBranchId] = useState('');
  const [interestedProgram, setInterestedProgram] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (isPreview) {
      setSuccess('Preview mode: inquiries are submitted on the published public website.');
      return;
    }
    if (!onSubmitInquiry) return;
    setSubmitting(true);
    try {
      const res = await onSubmitInquiry({
        fullName,
        phone,
        email: email || undefined,
        branchId: branchId || undefined,
        interestedProgram: interestedProgram || undefined,
        notes: notes || undefined,
      });
      setSuccess(res.message);
      setFullName('');
      setPhone('');
      setEmail('');
      setBranchId('');
      setInterestedProgram('');
      setNotes('');
    } catch (err: any) {
      setError(err?.message || 'Unable to submit your inquiry right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 shadow-sm space-y-4"
    >
      <h3 className="text-lg font-semibold text-stone-900">Send an Inquiry</h3>
      {error && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {success}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-stone-700">Full Name *</label>
          <input
            type="text"
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Your name"
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-700">Phone / WhatsApp *</label>
          <input
            type="tel"
            required
            minLength={7}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-stone-700">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
          />
        </div>
        {branches.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-stone-700">Preferred Branch</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
            >
              <option value="">Any branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.city ? ` (${b.city})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div>
        <label className="block text-xs font-medium text-stone-700">Interested Batch / Program</label>
        <input
          type="text"
          list="yogaos-batch-suggestions"
          value={interestedProgram}
          onChange={(e) => setInterestedProgram(e.target.value)}
          placeholder="e.g. Morning Hatha Yoga"
          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
        />
        <datalist id="yogaos-batch-suggestions">
          {batches.map((b) => (
            <option key={b.id} value={b.name} />
          ))}
        </datalist>
      </div>
      <div>
        <label className="block text-xs font-medium text-stone-700">Message</label>
        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Tell us your goals, experience level, or preferred timing..."
          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
        />
      </div>
      <button
        type="submit"
        disabled={submitting}
        style={{ backgroundColor: primaryColor }}
        className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? 'Sending...' : isPreview ? 'Test Inquiry (Preview)' : 'Send Inquiry'}
      </button>
    </form>
  );
}

export function StudioWebsiteRenderer({
  slug,
  config,
  page,
  batches,
  teachers,
  branches,
  isPreview = false,
  previewMode = 'desktop',
  onNavigate,
  onSubmitInquiry,
}: StudioWebsiteRendererProps) {
  const isMobile = previewMode === 'mobile';
  const { branding, contact, social } = config;
  const headingFont = FONT_FAMILIES[branding.headingFont] || FONT_FAMILIES.serif;
  const bodyFont = FONT_FAMILIES[branding.bodyFont] || FONT_FAMILIES.inter;
  const navItems = [...config.navigation]
    .filter((n) => n.visible)
    .sort((a, b) => a.order - b.order);
  const sections = [...page.sections]
    .filter((s) => s.visible)
    .sort((a, b) => a.order - b.order);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!onNavigate) return;
    if (href.startsWith('#') || href.startsWith('http://') || href.startsWith('https://')) return;
    e.preventDefault();
    onNavigate(href);
  };

  return (
    <div
      style={{
        backgroundColor: branding.backgroundColor,
        color: branding.textColor,
        fontFamily: bodyFont,
      }}
      className="min-h-screen w-full"
    >
      {/* Top Preview Banner */}
      {isPreview && (
        <div className="bg-amber-500 px-4 py-1.5 text-center text-xs font-semibold text-stone-950">
          Draft Preview — Changes are not live until you publish.
        </div>
      )}

      {/* Header Navigation */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-4 px-4 py-3.5 sm:px-8">
          <a
            href={`/site/${slug}`}
            onClick={(e) => handleLinkClick(e, `/site/${slug}`)}
            className="flex items-center gap-2.5 min-w-0"
          >
            {branding.logoUrl ? (
              <img
                src={safeHref(branding.logoUrl)}
                alt={branding.studioName}
                className="h-9 w-9 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span
                style={{ backgroundColor: branding.primaryColor }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white shrink-0"
              >
                {branding.studioName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span
              style={{ fontFamily: headingFont }}
              className="truncate text-lg font-bold text-stone-900"
            >
              {branding.studioName}
            </span>
          </a>

          <nav aria-label="Studio navigation" className="flex items-center gap-1 overflow-x-auto text-sm">
            {navItems.map((item) => (
              <a
                key={item.id}
                href={safeHref(item.href)}
                onClick={(e) => handleLinkClick(e, item.href)}
                className="shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      {/* Sections */}
      <main className="mx-auto max-w-screen-2xl space-y-12 px-4 py-8 sm:space-y-16 sm:px-8 sm:py-10">
        {sections.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-12 text-center text-sm text-stone-500">
            No visible sections configured for this page yet.
          </div>
        ) : (
          sections.map((section) => {
            if (section.type === 'HERO') {
              return (
                <section
                  key={section.id}
                  style={{ backgroundColor: branding.accentColor }}
                  className="overflow-hidden rounded-3xl p-7 text-white sm:p-12 md:p-14"
                >
                  <div className={isMobile ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 gap-8 md:grid-cols-12 md:items-center'}>
                    <div className={isMobile ? 'space-y-4' : section.imageUrl ? 'md:col-span-7 space-y-4' : 'md:col-span-10 space-y-4'}>
                      {section.eyebrow && (
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/80">
                          {section.eyebrow}
                        </p>
                      )}
                      <h1
                        style={{ fontFamily: headingFont }}
                        className="text-3xl font-bold leading-tight sm:text-5xl"
                      >
                        {section.heading || branding.studioName}
                      </h1>
                      {(section.subheading || branding.tagline) && (
                        <p className="max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">
                          {section.subheading || branding.tagline}
                        </p>
                      )}
                      {section.body && (
                        <p className="max-w-2xl whitespace-pre-line text-sm text-white/80">
                          {section.body}
                        </p>
                      )}
                      {(section.ctaLabel || section.secondaryCtaLabel) && (
                        <div className="flex flex-wrap gap-3 pt-2">
                          {section.ctaLabel && (
                            <a
                              href={safeHref(section.ctaHref)}
                              onClick={(e) => handleLinkClick(e, section.ctaHref || `/site/${slug}/classes`)}
                              className="inline-flex items-center rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-stone-900 shadow-sm hover:bg-stone-100"
                            >
                              {section.ctaLabel}
                            </a>
                          )}
                          {section.secondaryCtaLabel && (
                            <a
                              href={safeHref(section.secondaryCtaHref)}
                              onClick={(e) => handleLinkClick(e, section.secondaryCtaHref || `/site/${slug}/contact`)}
                              className="inline-flex items-center rounded-xl border border-white/40 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                            >
                              {section.secondaryCtaLabel}
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                    {section.imageUrl && (
                      <div className="md:col-span-5">
                        <img
                          src={safeHref(section.imageUrl)}
                          alt={section.heading || branding.studioName}
                          className="h-64 w-full rounded-2xl object-cover shadow-lg sm:h-80"
                        />
                      </div>
                    )}
                  </div>
                </section>
              );
            }

            if (section.type === 'ABOUT') {
              return (
                <section key={section.id} className={isMobile ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 gap-8 md:grid-cols-12 md:items-center'}>
                  <div className={isMobile ? 'space-y-3' : section.imageUrl ? 'md:col-span-7 space-y-3' : 'md:col-span-10 space-y-3'}>
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'About Our Studio'}
                    </h2>
                    {section.subheading && (
                      <p className="text-base font-medium text-stone-700">{section.subheading}</p>
                    )}
                    {section.body && (
                      <p className="whitespace-pre-line text-sm leading-relaxed text-stone-600 sm:text-base">
                        {section.body}
                      </p>
                    )}
                    {section.ctaLabel && (
                      <div className="pt-2">
                        <a
                          href={safeHref(section.ctaHref)}
                          onClick={(e) => handleLinkClick(e, section.ctaHref || `/site/${slug}/teachers`)}
                          style={{ backgroundColor: branding.primaryColor }}
                          className="inline-flex items-center rounded-xl px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
                        >
                          {section.ctaLabel}
                        </a>
                      </div>
                    )}
                  </div>
                  {section.imageUrl && (
                    <div className="md:col-span-5">
                      <img
                        src={safeHref(section.imageUrl)}
                        alt={section.heading || 'Studio'}
                        className="h-72 w-full rounded-2xl object-cover shadow-md"
                      />
                    </div>
                  )}
                </section>
              );
            }

            if (section.type === 'CLASSES') {
              return (
                <section key={section.id} className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      {section.eyebrow && (
                        <p
                          style={{ color: branding.primaryColor }}
                          className="text-xs font-semibold uppercase tracking-widest"
                        >
                          {section.eyebrow}
                        </p>
                      )}
                      <h2
                        style={{ fontFamily: headingFont }}
                        className="text-2xl font-bold text-stone-900 sm:text-4xl"
                      >
                        {section.heading || 'Classes & Batches'}
                      </h2>
                      {section.subheading && (
                        <p className="text-sm text-stone-600">{section.subheading}</p>
                      )}
                    </div>
                    {section.ctaLabel && (
                      <a
                        href={safeHref(section.ctaHref)}
                        onClick={(e) => handleLinkClick(e, section.ctaHref || `/site/${slug}/classes`)}
                        style={{ color: branding.primaryColor }}
                        className="text-sm font-semibold hover:underline"
                      >
                        {section.ctaLabel} →
                      </a>
                    )}
                  </div>

                  {batches.length === 0 ? (
                    <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                      No active batches are currently listed. Check back soon or send us an inquiry.
                    </div>
                  ) : (
                    <div className={isMobile ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3'}>
                      {batches.map((b) => {
                        const lowestPkg = b.pricingPackages.length
                          ? b.pricingPackages.reduce((min, p) =>
                              p.effectivePrice < min.effectivePrice ? p : min
                            )
                          : null;
                        return (
                          <article
                            key={b.id}
                            className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-md"
                          >
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                                <span
                                  style={{ backgroundColor: `${branding.primaryColor}18`, color: branding.primaryColor }}
                                  className="rounded-full px-2.5 py-0.5"
                                >
                                  {categoryLabel(b.category, b.customCategoryLabel)}
                                </span>
                                <span className="rounded-full border border-stone-200 px-2.5 py-0.5 text-stone-700">
                                  {b.deliveryMode}
                                </span>
                              </div>
                              <h3
                                style={{ fontFamily: headingFont }}
                                className="text-xl font-semibold text-stone-900"
                              >
                                {b.name}
                              </h3>
                              {b.description && (
                                <p className="line-clamp-2 text-xs text-stone-600">{b.description}</p>
                              )}
                              <div className="space-y-1 pt-1 text-xs text-stone-600">
                                <p>
                                  <strong className="text-stone-800">Branch:</strong> {b.branchName}
                                  {b.branchCity ? `, ${b.branchCity}` : ''}
                                </p>
                                {b.instructorName && (
                                  <p>
                                    <strong className="text-stone-800">Teacher:</strong> {b.instructorName}
                                  </p>
                                )}
                                {b.weeklySlots.length > 0 && (
                                  <p>
                                    <strong className="text-stone-800">Schedule:</strong>{' '}
                                    {b.weeklySlots
                                      .slice(0, 3)
                                      .map((slot) => `${DAY_NAMES[slot.dayOfWeek] ?? ''} ${slot.startTime}`)
                                      .join(' · ')}
                                    {b.weeklySlots.length > 3 ? ` +${b.weeklySlots.length - 3} more` : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                              <div className="text-sm">
                                {lowestPkg ? (
                                  <>
                                    <span className="text-[11px] text-stone-500">From </span>
                                    <strong className="text-stone-900">
                                      {formatMoney(lowestPkg.effectivePrice, lowestPkg.currency)}
                                    </strong>
                                  </>
                                ) : b.dropInPrice !== null ? (
                                  <strong className="text-stone-900">
                                    {formatMoney(b.dropInPrice, b.currency)}
                                  </strong>
                                ) : (
                                  <span className="text-xs text-stone-500">Contact for fees</span>
                                )}
                              </div>
                              <a
                                href={`/site/${slug}/classes/${b.id}`}
                                onClick={(e) => handleLinkClick(e, `/site/${slug}/classes/${b.id}`)}
                                style={{ backgroundColor: branding.primaryColor }}
                                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                              >
                                View Details
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            }

            if (section.type === 'TEACHERS') {
              return (
                <section key={section.id} className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      {section.eyebrow && (
                        <p
                          style={{ color: branding.primaryColor }}
                          className="text-xs font-semibold uppercase tracking-widest"
                        >
                          {section.eyebrow}
                        </p>
                      )}
                      <h2
                        style={{ fontFamily: headingFont }}
                        className="text-2xl font-bold text-stone-900 sm:text-4xl"
                      >
                        {section.heading || 'Our Teachers'}
                      </h2>
                      {section.subheading && (
                        <p className="text-sm text-stone-600">{section.subheading}</p>
                      )}
                    </div>
                    {section.ctaLabel && (
                      <a
                        href={safeHref(section.ctaHref)}
                        onClick={(e) => handleLinkClick(e, section.ctaHref || `/site/${slug}/teachers`)}
                        style={{ color: branding.primaryColor }}
                        className="text-sm font-semibold hover:underline"
                      >
                        {section.ctaLabel} →
                      </a>
                    )}
                  </div>
                  {teachers.length === 0 ? (
                    <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                      Instructor profiles will appear here once added in studio management.
                    </div>
                  ) : (
                    <div className={isMobile ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3'}>
                      {teachers.map((t) => (
                        <article
                          key={t.id}
                          className="space-y-3 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-md min-w-0"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              style={{ backgroundColor: `${branding.primaryColor}20`, color: branding.primaryColor }}
                              className="inline-flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold shrink-0"
                            >
                              {t.displayName
                                .split(/\s+/)
                                .map((p) => p[0])
                                .slice(0, 2)
                                .join('')
                                .toUpperCase()}
                            </span>
                            <h3 className="text-lg font-semibold text-stone-900">{t.displayName}</h3>
                          </div>
                          {t.bio && <p className="text-xs leading-relaxed text-stone-600">{t.bio}</p>}
                          {(t.teachingStyles.length > 0 || t.certifications.length > 0) && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {t.teachingStyles.map((style) => (
                                <span
                                  key={style}
                                  className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
                                >
                                  {style}
                                </span>
                              ))}
                              {t.certifications.map((cert) => (
                                <span
                                  key={cert}
                                  style={{ backgroundColor: `${branding.primaryColor}14`, color: branding.primaryColor }}
                                  className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                                >
                                  {cert}
                                </span>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              );
            }

            if (section.type === 'BENEFITS') {
              return (
                <section key={section.id} className="space-y-6">
                  <div className="space-y-1 text-center">
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'Benefits'}
                    </h2>
                    {section.subheading && (
                      <p className="mx-auto max-w-2xl text-sm text-stone-600">{section.subheading}</p>
                    )}
                  </div>
                  <div className={isMobile ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 gap-5 md:grid-cols-3'}>
                    {section.items.map((item) => (
                      <article
                        key={item.id}
                        className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-2 min-w-0"
                      >
                        {item.imageUrl && (
                          <img
                            src={safeHref(item.imageUrl)}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="mb-3 h-36 w-full rounded-xl object-cover"
                          />
                        )}
                        <h3 className="text-base font-semibold text-stone-900">{item.title}</h3>
                        <p className="text-sm text-stone-600">{item.description}</p>
                      </article>
                    ))}
                  </div>
                </section>
              );
            }

            if (section.type === 'GALLERY') {
              return (
                <section key={section.id} className="space-y-5">
                  <div className="space-y-1">
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'Gallery'}
                    </h2>
                    {section.subheading && (
                      <p className="text-sm text-stone-600">{section.subheading}</p>
                    )}
                  </div>
                  <div className={isMobile ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'}>
                    {section.items.map((item) => (
                      <figure
                        key={item.id}
                        className="group overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-xs transition-all duration-200 hover:shadow-md"
                      >
                        {item.imageUrl ? (
                          <div className="overflow-hidden">
                            <img
                              src={safeHref(item.imageUrl)}
                              alt={item.title || 'Studio gallery'}
                              loading="lazy"
                              decoding="async"
                              className="h-56 w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                            />
                          </div>
                        ) : (
                          <div className="flex h-56 items-center justify-center bg-stone-100 text-xs text-stone-400">
                            No image selected
                          </div>
                        )}
                        {(item.title || item.description) && (
                          <figcaption className="p-3 text-xs text-stone-600">
                            {item.title && <strong className="block text-stone-900">{item.title}</strong>}
                            {item.description}
                          </figcaption>
                        )}
                      </figure>
                    ))}
                  </div>
                </section>
              );
            }

            if (section.type === 'TESTIMONIALS') {
              return (
                <section key={section.id} className="space-y-6">
                  <div className="space-y-1 text-center">
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'What Students Say'}
                    </h2>
                  </div>
                  <div className={isMobile ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-5 md:grid-cols-3'}>
                    {section.items.map((item) => (
                      <blockquote
                        key={item.id}
                        className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm min-w-0"
                      >
                        <p className="text-sm italic leading-relaxed text-stone-700">
                          &ldquo;{item.description || item.title}&rdquo;
                        </p>
                        <footer>
                          <p className="text-sm font-semibold text-stone-900">{item.author || item.title}</p>
                          {item.role && <p className="text-xs text-stone-500">{item.role}</p>}
                        </footer>
                      </blockquote>
                    ))}
                  </div>
                </section>
              );
            }

            if (section.type === 'FAQ') {
              return (
                <section key={section.id} className="mx-auto max-w-3xl space-y-5">
                  <div className="space-y-1 text-center">
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'Frequently Asked Questions'}
                    </h2>
                  </div>
                  <div className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
                    {section.items.map((item) => (
                      <details key={item.id} className="group p-5">
                        <summary className="cursor-pointer list-none font-semibold text-stone-900 flex items-center justify-between gap-3">
                          <span>{item.title}</span>
                          <span className="text-stone-400 group-open:rotate-45 transition-transform">+</span>
                        </summary>
                        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-stone-600">
                          {item.description}
                        </p>
                      </details>
                    ))}
                  </div>
                </section>
              );
            }

            if (section.type === 'CONTACT') {
              return (
                <section key={section.id} className={isMobile ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 gap-8 lg:grid-cols-12'}>
                  <div className={isMobile ? 'space-y-4' : 'lg:col-span-5 space-y-4'}>
                    {section.eyebrow && (
                      <p
                        style={{ color: branding.primaryColor }}
                        className="text-xs font-semibold uppercase tracking-widest"
                      >
                        {section.eyebrow}
                      </p>
                    )}
                    <h2
                      style={{ fontFamily: headingFont }}
                      className="text-2xl font-bold text-stone-900 sm:text-4xl"
                    >
                      {section.heading || 'Contact Us'}
                    </h2>
                    {section.subheading && (
                      <p className="text-sm text-stone-600">{section.subheading}</p>
                    )}
                    <div className="space-y-2 rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-700">
                      {contact.phone && <p><strong>Phone:</strong> {contact.phone}</p>}
                      {contact.whatsapp && <p><strong>WhatsApp:</strong> {contact.whatsapp}</p>}
                      {contact.email && <p><strong>Email:</strong> {contact.email}</p>}
                      {contact.address && <p><strong>Address:</strong> {contact.address}</p>}
                      {contact.hours && <p><strong>Hours:</strong> {contact.hours}</p>}
                      {contact.mapUrl && (
                        <a
                          href={safeHref(contact.mapUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: branding.primaryColor }}
                          className="inline-block font-semibold hover:underline"
                        >
                          Open Map ↗
                        </a>
                      )}
                    </div>
                    {branches.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                          Studio Branches
                        </h3>
                        {branches.map((b) => (
                          <div
                            key={b.id}
                            className="rounded-xl border border-stone-200 bg-white p-3.5 text-xs text-stone-700"
                          >
                            <p className="font-semibold text-stone-900">{b.name}</p>
                            <p>{[b.streetAddress, b.city, b.state].filter(Boolean).join(', ')}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className={isMobile ? '' : 'lg:col-span-7'}>
                    <WebsiteInquiryForm
                      branches={branches}
                      batches={batches}
                      primaryColor={branding.primaryColor}
                      isPreview={isPreview}
                      onSubmitInquiry={onSubmitInquiry}
                    />
                  </div>
                </section>
              );
            }

            // CTA
            return (
              <section
                key={section.id}
                style={{ backgroundColor: branding.primaryColor }}
                className="rounded-3xl p-8 text-center text-white sm:p-12 space-y-4"
              >
                {section.eyebrow && (
                  <p className="text-xs font-semibold uppercase tracking-widest text-white/80">
                    {section.eyebrow}
                  </p>
                )}
                <h2
                  style={{ fontFamily: headingFont }}
                  className="text-2xl font-bold sm:text-4xl"
                >
                  {section.heading || 'Ready to Begin?'}
                </h2>
                {section.subheading && (
                  <p className="mx-auto max-w-2xl text-sm text-white/90 sm:text-base">
                    {section.subheading}
                  </p>
                )}
                {(section.ctaLabel || section.secondaryCtaLabel) && (
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    {section.ctaLabel && (
                      <a
                        href={safeHref(section.ctaHref)}
                        onClick={(e) => handleLinkClick(e, section.ctaHref || `/site/${slug}/contact`)}
                        className="rounded-xl bg-white px-6 py-2.5 text-sm font-semibold text-stone-900 hover:bg-stone-100"
                      >
                        {section.ctaLabel}
                      </a>
                    )}
                    {section.secondaryCtaLabel && (
                      <a
                        href={safeHref(section.secondaryCtaHref)}
                        onClick={(e) => handleLinkClick(e, section.secondaryCtaHref || `/site/${slug}/classes`)}
                        className="rounded-xl border border-white/40 px-6 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                      >
                        {section.secondaryCtaLabel}
                      </a>
                    )}
                  </div>
                )}
              </section>
            );
          })
        )}
      </main>

      {/* Footer */}
      <footer className="mt-16 border-t border-stone-200 bg-white">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 px-4 py-8 text-xs text-stone-600 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-stone-900">{branding.studioName}</p>
            {branding.tagline && <p>{branding.tagline}</p>}
          </div>
          <div className="flex flex-wrap gap-4">
            {social.instagram && (
              <a href={safeHref(social.instagram)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                Instagram
              </a>
            )}
            {social.facebook && (
              <a href={safeHref(social.facebook)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                Facebook
              </a>
            )}
            {social.youtube && (
              <a href={safeHref(social.youtube)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                YouTube
              </a>
            )}
            {social.linkedin && (
              <a href={safeHref(social.linkedin)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                LinkedIn
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
