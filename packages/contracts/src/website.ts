import { z } from 'zod';

import { SafeUrlSchema } from './website-url.js';
import { createDefaultWebsiteLanding, WebsiteLandingSchema } from './website-landing.js';

export { SafeUrlSchema };

export const SafeHexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{3,8}$/, 'Color must be a valid hex code (e.g. #065f46)');

export const WEBSITE_FONT_PRESETS = ['inter', 'serif', 'dm-sans', 'lora', 'outfit'] as const;
export const WebsiteFontPresetSchema = z.enum(WEBSITE_FONT_PRESETS);

export const WebsitePageSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain only lowercase letters, numbers, and hyphens');

export const WebsiteBrandingSchema = z.object({
  studioName: z.string().trim().min(1).max(120),
  tagline: z.string().trim().max(240).default(''),
  logoUrl: SafeUrlSchema.default(''),
  faviconUrl: SafeUrlSchema.default(''),
  primaryColor: SafeHexColorSchema.default('#047857'),
  accentColor: SafeHexColorSchema.default('#065f46'),
  backgroundColor: SafeHexColorSchema.default('#fafaf9'),
  textColor: SafeHexColorSchema.default('#1c1917'),
  headingFont: WebsiteFontPresetSchema.default('serif'),
  bodyFont: WebsiteFontPresetSchema.default('inter'),
});

export const WebsiteContactSchema = z.object({
  email: z.string().trim().max(160).default(''),
  phone: z.string().trim().max(40).default(''),
  whatsapp: z.string().trim().max(40).default(''),
  address: z.string().trim().max(400).default(''),
  hours: z.string().trim().max(240).default(''),
  mapUrl: SafeUrlSchema.default(''),
});

export const WebsiteSocialLinksSchema = z.object({
  instagram: SafeUrlSchema.default(''),
  facebook: SafeUrlSchema.default(''),
  youtube: SafeUrlSchema.default(''),
  linkedin: SafeUrlSchema.default(''),
  website: SafeUrlSchema.default(''),
});

export const WebsiteSeoSchema = z.object({
  title: z.string().trim().max(160).default(''),
  description: z.string().trim().max(320).default(''),
  ogImageUrl: SafeUrlSchema.default(''),
});

export const WebsiteNavItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(60),
  href: SafeUrlSchema,
  visible: z.boolean().default(true),
  order: z.number().int().min(0).max(200).default(0),
});

export const WEBSITE_SECTION_TYPES = [
  'HERO',
  'ABOUT',
  'CLASSES',
  'TEACHERS',
  'BENEFITS',
  'GALLERY',
  'TESTIMONIALS',
  'FAQ',
  'CONTACT',
  'CTA',
] as const;

export const WebsiteSectionTypeSchema = z.enum(WEBSITE_SECTION_TYPES);
export type WebsiteSectionType = z.infer<typeof WebsiteSectionTypeSchema>;

export const WebsiteListItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().max(160).default(''),
  description: z.string().trim().max(1200).default(''),
  author: z.string().trim().max(120).default(''),
  role: z.string().trim().max(120).default(''),
  imageUrl: SafeUrlSchema.default(''),
});

export const WebsiteSectionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  type: WebsiteSectionTypeSchema,
  visible: z.boolean().default(true),
  order: z.number().int().min(0).max(200).default(0),
  eyebrow: z.string().trim().max(80).default(''),
  heading: z.string().trim().max(180).default(''),
  subheading: z.string().trim().max(600).default(''),
  body: z.string().trim().max(4000).default(''),
  imageUrl: SafeUrlSchema.default(''),
  ctaLabel: z.string().trim().max(80).default(''),
  ctaHref: SafeUrlSchema.default(''),
  secondaryCtaLabel: z.string().trim().max(80).default(''),
  secondaryCtaHref: SafeUrlSchema.default(''),
  items: z.array(WebsiteListItemSchema).max(24).default([]),
});

export const WebsitePageSchema = z.object({
  id: z.string().trim().min(1).max(64),
  slug: WebsitePageSlugSchema,
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(320).default(''),
  seoTitle: z.string().trim().max(160).default(''),
  seoDescription: z.string().trim().max(320).default(''),
  isSystem: z.boolean().default(false),
  visible: z.boolean().default(true),
  sections: z.array(WebsiteSectionSchema).max(40).default([]),
});

export const StudioWebsiteConfigSchema = z.object({
  branding: WebsiteBrandingSchema,
  contact: WebsiteContactSchema.default({
    email: '',
    phone: '',
    whatsapp: '',
    address: '',
    hours: '',
    mapUrl: '',
  }),
  social: WebsiteSocialLinksSchema.default({
    instagram: '',
    facebook: '',
    youtube: '',
    linkedin: '',
    website: '',
  }),
  seo: WebsiteSeoSchema.default({
    title: '',
    description: '',
    ogImageUrl: '',
  }),
  navigation: z.array(WebsiteNavItemSchema).max(20).default([]),
  pages: z.array(WebsitePageSchema).min(1).max(30),
  /** The home page. Websites saved before it existed get the default one when they are read. */
  landing: WebsiteLandingSchema.optional(),
});

export type WebsiteBranding = z.infer<typeof WebsiteBrandingSchema>;
export type WebsiteContact = z.infer<typeof WebsiteContactSchema>;
export type WebsiteSocialLinks = z.infer<typeof WebsiteSocialLinksSchema>;
export type WebsiteSeo = z.infer<typeof WebsiteSeoSchema>;
export type WebsiteNavItem = z.infer<typeof WebsiteNavItemSchema>;
export type WebsiteListItem = z.infer<typeof WebsiteListItemSchema>;
export type WebsiteSection = z.infer<typeof WebsiteSectionSchema>;
export type WebsitePage = z.infer<typeof WebsitePageSchema>;
export type StudioWebsiteConfig = z.infer<typeof StudioWebsiteConfigSchema>;

export const PublicWebsiteInquirySchema = z.object({
  fullName: z.string().trim().min(2, 'Please enter your name').max(120),
  phone: z.string().trim().min(7, 'Please enter a valid phone number').max(30),
  email: z.string().trim().email('Please enter a valid email').max(160).optional().or(z.literal('')),
  branchId: z.string().uuid().optional().or(z.literal('')),
  interestedProgram: z.string().trim().max(160).optional().or(z.literal('')),
  notes: z.string().trim().max(1500).optional().or(z.literal('')),
});
export type PublicWebsiteInquiryRequest = z.infer<typeof PublicWebsiteInquirySchema>;

export interface PublicWebsiteBatchPackage {
  id: string;
  name: string;
  intervalType: string;
  durationDays: number;
  price: number;
  effectivePrice: number;
  currency: string;
  discountType: string;
  discountValue: number;
}

export interface PublicWebsiteWeeklySlot {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  title: string | null;
}

export interface PublicWebsiteBatchSummary {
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
  weeklySlots: PublicWebsiteWeeklySlot[];
  pricingPackages: PublicWebsiteBatchPackage[];
}

export interface PublicWebsiteTeacher {
  id: string;
  displayName: string;
  bio: string | null;
  certifications: string[];
  teachingStyles: string[];
}

export interface PublicWebsiteCourse {
  id: string;
  name: string;
  kind: string;
  hours: number;
  durationDays: number;
  feeMinor: number;
  imageUrl: string | null;
}

/** A product customers can buy. Items kept only for YTTC or studio use are never listed. */
export interface PublicWebsiteProduct {
  id: string;
  name: string;
  description: string | null;
  category: string;
  priceMinor: number;
  imageUrl: string | null;
  inStock: boolean;
}

export interface PublicWebsiteBranch {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  streetAddress: string | null;
}

export interface PublicStudioWebsitePayload {
  studio: {
    id: string;
    name: string;
    slug: string;
    currency: string;
    timezone: string;
  };
  version: number;
  publishedAt: string | null;
  isPreview?: boolean;
  config: StudioWebsiteConfig;
  batches: PublicWebsiteBatchSummary[];
  teachers: PublicWebsiteTeacher[];
  courses: PublicWebsiteCourse[];
  products: PublicWebsiteProduct[];
  branches: PublicWebsiteBranch[];
}

export interface OwnerStudioWebsiteState {
  studio: {
    id: string;
    name: string;
    slug: string;
    currency: string;
    timezone: string;
  };
  version: number;
  publishedAt: string | null;
  hasPublishedVersion: boolean;
  publicBasePath: string;
  draftConfig: StudioWebsiteConfig;
  publishedConfig: StudioWebsiteConfig | null;
  updatedAt: string | null;
}

export function createDefaultStudioWebsiteConfig(
  studioName: string,
  slug: string
): StudioWebsiteConfig {
  const safeName = studioName.trim() || 'Yoga Studio';
  const base = `/site/${slug}`;
  return {
    landing: createDefaultWebsiteLanding(safeName),
    branding: {
      studioName: safeName,
      tagline: 'Mindful movement, authentic practice, and welcoming community.',
      logoUrl: '',
      faviconUrl: '',
      primaryColor: '#047857',
      accentColor: '#065f46',
      backgroundColor: '#fafaf9',
      textColor: '#1c1917',
      headingFont: 'serif',
      bodyFont: 'inter',
    },
    contact: {
      email: '',
      phone: '',
      whatsapp: '',
      address: '',
      hours: '',
      mapUrl: '',
    },
    social: {
      instagram: '',
      facebook: '',
      youtube: '',
      linkedin: '',
      website: '',
    },
    seo: {
      title: `${safeName} — Yoga Studio & Classes`,
      description: `Explore live and in-studio yoga batches, experienced teachers, and flexible pricing at ${safeName}.`,
      ogImageUrl: '',
    },
    navigation: [
      { id: 'nav-home', label: 'Home', href: base, visible: true, order: 0 },
      { id: 'nav-about', label: 'About', href: `${base}/about`, visible: true, order: 1 },
      { id: 'nav-classes', label: 'Classes', href: `${base}/classes`, visible: true, order: 2 },
      { id: 'nav-teachers', label: 'Teachers', href: `${base}/teachers`, visible: true, order: 3 },
      { id: 'nav-contact', label: 'Contact', href: `${base}/contact`, visible: true, order: 4 },
    ],
    pages: [
      {
        id: 'page-home',
        slug: 'home',
        title: 'Home',
        description: `${safeName} studio homepage`,
        seoTitle: `${safeName} — Yoga Studio & Classes`,
        seoDescription: `Join daily yoga classes and guided batches at ${safeName}.`,
        isSystem: true,
        visible: true,
        sections: [
          {
            id: 'sec-home-hero',
            type: 'HERO',
            visible: true,
            order: 0,
            eyebrow: 'Welcome to our studio',
            heading: safeName,
            subheading:
              'Build strength, stillness, and clarity with structured yoga batches led by experienced teachers — online, offline, or hybrid.',
            body: '',
            imageUrl: '',
            ctaLabel: 'Explore Classes',
            ctaHref: `${base}/classes`,
            secondaryCtaLabel: 'Contact Studio',
            secondaryCtaHref: `${base}/contact`,
            items: [],
          },
          {
            id: 'sec-home-classes',
            type: 'CLASSES',
            visible: true,
            order: 1,
            eyebrow: 'Our Schedule',
            heading: 'Active Batches & Classes',
            subheading: 'Live schedules and pricing pulled directly from our studio.',
            body: '',
            imageUrl: '',
            ctaLabel: 'View All Classes',
            ctaHref: `${base}/classes`,
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
          {
            id: 'sec-home-benefits',
            type: 'BENEFITS',
            visible: true,
            order: 2,
            eyebrow: 'Why Practice With Us',
            heading: 'Designed for Consistent Practice',
            subheading: '',
            body: '',
            imageUrl: '',
            ctaLabel: '',
            ctaHref: '',
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [
              {
                id: 'ben-1',
                title: 'Small, Guided Batches',
                description: 'Personal attention and safe alignment cues in every class.',
                author: '',
                role: '',
                imageUrl: '',
              },
              {
                id: 'ben-2',
                title: 'Flexible Modes',
                description: 'Join in-studio, live online, or switch with hybrid access.',
                author: '',
                role: '',
                imageUrl: '',
              },
              {
                id: 'ben-3',
                title: 'Experienced Faculty',
                description: 'Learn from certified teachers dedicated to authentic yoga.',
                author: '',
                role: '',
                imageUrl: '',
              },
            ],
          },
          {
            id: 'sec-home-teachers',
            type: 'TEACHERS',
            visible: true,
            order: 3,
            eyebrow: 'Our Faculty',
            heading: 'Meet Our Teachers',
            subheading: 'Guiding you safely through every stage of your practice.',
            body: '',
            imageUrl: '',
            ctaLabel: 'View All Teachers',
            ctaHref: `${base}/teachers`,
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
          {
            id: 'sec-home-cta',
            type: 'CTA',
            visible: true,
            order: 4,
            eyebrow: 'Ready to begin?',
            heading: 'Start Your Yoga Journey Today',
            subheading: 'Reach out with questions or reserve a spot in an upcoming batch.',
            body: '',
            imageUrl: '',
            ctaLabel: 'Send an Inquiry',
            ctaHref: `${base}/contact`,
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
        ],
      },
      {
        id: 'page-about',
        slug: 'about',
        title: 'About',
        description: `About ${safeName}`,
        seoTitle: `About — ${safeName}`,
        seoDescription: `Learn about the philosophy and teaching approach at ${safeName}.`,
        isSystem: true,
        visible: true,
        sections: [
          {
            id: 'sec-about-main',
            type: 'ABOUT',
            visible: true,
            order: 0,
            eyebrow: 'Our Story',
            heading: `About ${safeName}`,
            subheading: 'Rooted in tradition, built for modern daily life.',
            body: 'We believe yoga is more than a workout — it is a steady, compassionate practice for body, breath, and mind. Our studio brings together structured batches, supportive teachers, and a calm space to grow.',
            imageUrl: '',
            ctaLabel: 'Meet Our Teachers',
            ctaHref: `${base}/teachers`,
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
        ],
      },
      {
        id: 'page-classes',
        slug: 'classes',
        title: 'Classes',
        description: 'Active batches, weekly schedules, and pricing packages.',
        seoTitle: `Classes & Batches — ${safeName}`,
        seoDescription: `Browse active yoga batches, schedules, and fees at ${safeName}.`,
        isSystem: true,
        visible: true,
        sections: [
          {
            id: 'sec-classes-list',
            type: 'CLASSES',
            visible: true,
            order: 0,
            eyebrow: 'Batch Schedule',
            heading: 'Classes & Pricing',
            subheading: 'Choose an active batch that fits your schedule and practice level.',
            body: '',
            imageUrl: '',
            ctaLabel: '',
            ctaHref: '',
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
        ],
      },
      {
        id: 'page-teachers',
        slug: 'teachers',
        title: 'Teachers',
        description: 'Experienced instructors guiding our studio.',
        seoTitle: `Teachers — ${safeName}`,
        seoDescription: `Meet the certified yoga instructors at ${safeName}.`,
        isSystem: true,
        visible: true,
        sections: [
          {
            id: 'sec-teachers-list',
            type: 'TEACHERS',
            visible: true,
            order: 0,
            eyebrow: 'Our Team',
            heading: 'Instructors & Mentors',
            subheading: 'Certified teachers dedicated to safe, mindful progression.',
            body: '',
            imageUrl: '',
            ctaLabel: '',
            ctaHref: '',
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
        ],
      },
      {
        id: 'page-contact',
        slug: 'contact',
        title: 'Contact',
        description: 'Get in touch with our studio team.',
        seoTitle: `Contact — ${safeName}`,
        seoDescription: `Send an inquiry, view timings, or visit ${safeName}.`,
        isSystem: true,
        visible: true,
        sections: [
          {
            id: 'sec-contact-main',
            type: 'CONTACT',
            visible: true,
            order: 0,
            eyebrow: 'Get in Touch',
            heading: 'Contact Our Studio',
            subheading: 'Have a question about batches, fees, or trial sessions? Send us a message.',
            body: '',
            imageUrl: '',
            ctaLabel: '',
            ctaHref: '',
            secondaryCtaLabel: '',
            secondaryCtaHref: '',
            items: [],
          },
        ],
      },
    ],
  };
}

/**
 * What a signed-in student sees under "Classes & fees": every class the studio runs
 * (regular monthly and fixed-duration) with its fee plans, plus their own fee status.
 */
export interface StudentClassesView {
  studioName: string;
  studioSlug: string;
  currency: string;
  today: string;
  batches: Array<PublicWebsiteBatchSummary & { enrolled: boolean }>;
  myFees: import('./class.js').EnrollmentFeeRow[];
  myPayments: Array<import('./class.js').EnrollmentPaymentRow & { batchName: string }>;
}
