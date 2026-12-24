// Assistant Leo: the public website (what is on it, changes to the draft, publishing) and the studio's other records.
// The website goes through WebsiteService like the Website Builder page: a change is a draft until it is published.
import { z } from 'zod';
import { prisma } from '@yogaos/database';
import { StudioWebsiteConfigSchema, WEBSITE_LANDING_BLOCKS, instituteResources, type StudioWebsiteConfig } from '@yogaos/contracts';
import { applyBranchFilter } from '../../common/utils/branch-scope.util.js';
import { fmtTime, type AssistantCtx } from './context.js';
import { pageAllowed } from './pages.js';
import type { LeoServices } from './services.js';
import type { ToolDef } from './tools.js';

export const canWebsite = (ctx: AssistantCtx) => ctx.isRole('OWNER');

export const SECTIONS = ['hero', ...WEBSITE_LANDING_BLOCKS] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_NAMES: Record<Section, string> = {
  hero: 'Top slider', services: 'Services', classes: 'Classes & plans', about: 'About us', teachers: 'Teachers', courses: 'Courses', shop: 'Shop',
  gallery: 'Photo gallery', reviews: 'Student reviews', steps: 'How to start', faq: 'Questions & answers', cta: 'Free trial banner',
};
const CONTACT = ['phone', 'whatsapp', 'email', 'hours', 'address'] as const;
const SOCIAL = ['instagram', 'facebook', 'youtube'] as const;

const cut = (v: string, max = 300) => (v.length > max ? `${v.slice(0, max)}…` : v);
const filled = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v || 'empty']));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const WEBSITE_CHANGE_FIELDS = {
  section: { type: 'string', enum: [...SECTIONS], description: 'home page section for heading, small_line, text and show' },
  heading: { type: 'string' },
  small_line: { type: 'string', description: 'small line above the heading' },
  text: { type: 'string' },
  show: { type: 'boolean', description: 'false hides the section, true shows it (not for hero)' },
  tagline: { type: 'string' },
  phone: { type: 'string' },
  whatsapp: { type: 'string' },
  email: { type: 'string' },
  hours: { type: 'string', description: 'studio hours' },
  address: { type: 'string' },
  instagram: { type: 'string', description: 'full link' },
  facebook: { type: 'string', description: 'full link' },
  youtube: { type: 'string', description: 'full link' },
  google_title: { type: 'string', description: 'title shown by Google' },
  google_description: { type: 'string', description: 'description shown by Google' },
};
const t = (max: number) => z.string().trim().max(max).optional();
export const WebsiteChange = z.object({
  section: z.enum(SECTIONS).optional(), heading: t(180), small_line: t(80), text: t(3000), show: z.boolean().optional(), tagline: t(240),
  phone: t(200), whatsapp: t(200), email: t(200), hours: t(300), address: t(500), instagram: t(500), facebook: t(500), youtube: t(500), google_title: t(160), google_description: t(320),
});
export type WebsiteChangeInput = z.infer<typeof WebsiteChange>;

/** The draft with the change applied, and what changed in words. A string is a question for the user. */
export function applyWebsiteChange(draft: StudioWebsiteConfig, c: WebsiteChangeInput): { config: StudioWebsiteConfig; lines: { label: string; value: string }[] } | string {
  const next = structuredClone(draft), landing = next.landing!;
  const lines: { label: string; value: string }[] = [];
  const put = (label: string, target: Record<string, any>, key: string, value: string | undefined) => {
    if (value === undefined || target[key] === value) return;
    lines.push({ label, value: `${target[key] ? `"${cut(String(target[key]), 120)}" → ` : ''}${value ? `"${value}"` : 'empty'}` });
    target[key] = value;
  };
  if (c.section) {
    const name = SECTION_NAMES[c.section], block = landing[c.section];
    put(`${name}: heading`, block, 'title', c.heading);
    put(`${name}: small line`, block, 'kicker', c.small_line);
    put(`${name}: text`, block, 'text', c.text);
    if (c.show !== undefined) {
      if (c.section === 'hero') return 'The top slider is always shown. Which other section do you mean?';
      const key = c.section, hidden = landing.hidden.includes(key);
      if (hidden === c.show) {
        landing.hidden = c.show ? landing.hidden.filter((x) => x !== key) : [...landing.hidden, key];
        lines.push({ label: name, value: c.show ? 'shown on the website' : 'hidden from the website' });
      }
    }
  } else if (c.heading !== undefined || c.small_line !== undefined || c.text !== undefined || c.show !== undefined) return 'Which section of the home page is this for?';
  put('Tagline', next.branding, 'tagline', c.tagline);
  for (const k of CONTACT) put(k === 'hours' ? 'Studio hours' : k[0].toUpperCase() + k.slice(1), next.contact, k, c[k]);
  for (const k of SOCIAL) put(k[0].toUpperCase() + k.slice(1), next.social, k, c[k]);
  put('Google title', next.seo, 'title', c.google_title);
  put('Google description', next.seo, 'description', c.google_description);
  if (!lines.length) return 'The website already says that. What should be changed?';
  const ok = StudioWebsiteConfigSchema.safeParse(next);
  if (!ok.success) return `That can't be saved: ${ok.error.issues[0]?.path.join(' ')} ${ok.error.issues[0]?.message ?? 'is not valid'}. What should it be?`;
  return { config: ok.data, lines };
}

const table = (key: string) => (ctx: AssistantCtx) => ctx.branchScope.allBranches && ctx.can(instituteResources[key].permission);
const office = (ctx: AssistantCtx) => ctx.branchScope.allBranches;
const rupees = (minor: number) => Math.round(minor) / 100;

/** The studio's smaller lists. Each one follows the rule of the page it is on. */
const RECORDS: Record<string, { about: string; allowed: (ctx: AssistantCtx) => boolean; list: (ctx: AssistantCtx, s: LeoServices) => Promise<Record<string, unknown>[]> }> = {
  branches: {
    about: 'studio branches',
    allowed: (ctx) => pageAllowed(ctx, '/settings'),
    list: async (ctx) =>
      (await prisma.branch.findMany({ where: { tenantId: ctx.tenantId, deletedAt: null, AND: [applyBranchFilter('id', null, ctx.branchScope)] }, orderBy: { name: 'asc' }, select: { name: true, streetAddress: true, city: true, phone: true, isActive: true } }))
        .map((b) => ({ name: b.name, address: `${b.streetAddress}, ${b.city}`, phone: b.phone, active: b.isActive })),
  },
  sequences: {
    about: 'class sequences',
    allowed: (ctx) => pageAllowed(ctx, '/sequences-v2'),
    list: async (ctx) =>
      (await prisma.sequence.findMany({ where: { tenantId: ctx.tenantId, deletedAt: null, builderVersion: 2 }, orderBy: { updatedAt: 'desc' }, take: 300, select: { title: true, status: true, estimatedTotalDurationSecs: true, folder: { select: { name: true } } } }))
        .map((q) => ({ name: q.title, status: q.status, minutes: Math.round(q.estimatedTotalDurationSecs / 60), folder: q.folder?.name })),
  },
  asanas: {
    about: 'poses in the asana library',
    allowed: (ctx) => pageAllowed(ctx, '/asana-library'),
    list: async (ctx) =>
      (await prisma.practiceActivity.findMany({ where: { tenantId: ctx.tenantId, isArchived: false }, orderBy: { title: 'asc' }, take: 300, select: { title: true, durationMs: true, folder: { select: { name: true } } } }))
        .map((a) => ({ name: a.title, seconds: Math.round(a.durationMs / 1000), folder: a.folder?.name })),
  },
  media: {
    about: 'photos, videos, audio and PDFs of the media library',
    allowed: (ctx) => pageAllowed(ctx, '/media-library'),
    list: async (ctx) =>
      (await prisma.mediaAsset.findMany({ where: { tenantId: ctx.tenantId, deletedAt: null, isArchived: false }, orderBy: { createdAt: 'desc' }, take: 300, select: { title: true, mediaType: true, purpose: true } }))
        .map((m) => ({ name: m.title, type: m.mediaType, for: m.purpose })),
  },
  expenses: {
    about: 'studio expenses',
    allowed: table('expenses'),
    list: async (ctx, s) => (await s.institute.list(ctx.user, 'expenses', 1)).map((e: any) => ({ name: e.title, category: e.category, amount: rupees(e.amountMinor), date: e.expenseDate })),
  },
  events: {
    about: 'retreats, workshops and events',
    allowed: table('programs'),
    list: async (ctx, s) => (await s.institute.list(ctx.user, 'programs', 1)).map((e: any) => ({ name: e.name, kind: e.kind, place: e.location, from: e.startDate, to: e.endDate, seats: e.capacity, fee: rupees(e.feeMinor), status: e.status })),
  },
  exams: {
    about: 'course exams',
    allowed: table('exams'),
    list: async (ctx) =>
      (await prisma.instituteExam.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { examDate: 'desc' }, take: 100, select: { title: true, kind: true, examDate: true, rel_courseId: { select: { name: true } }, _count: { select: { InstituteResult_examId_back: true } } } }))
        .map((e) => ({ name: e.title, kind: e.kind, course: e.rel_courseId.name, date: e.examDate, results: e._count.InstituteResult_examId_back })),
  },
  assignments: {
    about: 'course assignments',
    allowed: table('assignments'),
    list: async (ctx) =>
      (await prisma.instituteAssignment.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'desc' }, take: 100, select: { title: true, dueDate: true, rel_courseId: { select: { name: true } }, _count: { select: { InstituteSubmission_assignmentId_back: true } } } }))
        .map((a) => ({ name: a.title, course: a.rel_courseId.name, due: a.dueDate, submitted: a._count.InstituteSubmission_assignmentId_back })),
  },
  feedback: {
    about: 'feedback from students',
    allowed: table('feedback'),
    list: async (ctx) =>
      (await prisma.instituteFeedback.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'desc' }, take: 100, select: { subject: true, rating: true, message: true, createdAt: true, rel_studentId: { select: { fullName: true } } } }))
        .map((f) => ({ name: f.subject, from: f.rel_studentId.fullName, rating: f.rating, message: cut(f.message), at: fmtTime(f.createdAt, ctx.org.timezone) })),
  },
  course_applications: {
    about: 'applications for courses',
    allowed: (ctx) => office(ctx) && ctx.can('institute:admissions_manage'),
    list: async (ctx) =>
      (await prisma.courseApplication.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'desc' }, take: 100, select: { fullName: true, phone: true, status: true, feeMinor: true, createdAt: true, offering: { select: { course: { select: { name: true } } } } } }))
        .map((a) => ({ name: a.fullName, phone: a.phone, course: a.offering.course.name, status: a.status, fee: rupees(a.feeMinor), at: fmtTime(a.createdAt, ctx.org.timezone) })),
  },
  teacher_applications: {
    about: 'vacancies and people who applied to teach',
    allowed: (ctx) => office(ctx) && ctx.can('staff:invite'),
    list: async (ctx) =>
      (await prisma.teacherVacancy.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'desc' }, take: 50, select: { title: true, status: true, branch: { select: { name: true } }, applications: { select: { status: true, user: { select: { fullName: true } } } } } }))
        .map((v) => ({ name: v.title, branch: v.branch.name, status: v.status, applicants: v.applications.map((a) => `${a.user.fullName}: ${a.status}`) })),
  },
};
const RECORD_KINDS = Object.keys(RECORDS) as [string, ...string[]];

export const WEBSITE_TOOLS: ToolDef<any>[] = [
  {
    name: 'website_info',
    label: 'Checking the website',
    description: "The studio's public website: link, live or not, unpublished changes, every home page section (shown or hidden, heading, text, cards), contact, social links, Google text and extra pages. Use for any question about the website and before change_website.",
    parameters: { type: 'object', properties: { section: { type: 'string', enum: [...SECTIONS], description: 'only this section, with its cards' } }, additionalProperties: false },
    schema: z.object({ section: z.enum(SECTIONS).optional() }),
    allowed: canWebsite,
    denied: 'Only the owner can see and change the website.',
    run: async (ctx, { section }: { section?: Section }, s) => {
      const w = await s.website.getOwnerState(ctx.tenantId), d = w.draftConfig, l = d.landing!;
      const site = (process.env.NEXT_PUBLIC_ACADEMY_URL ?? '').replace(/\/$/, '');
      const describe = (k: Section, full: boolean) => ({
        section: SECTION_NAMES[k], key: k, shown: k === 'hero' || !l.hidden.includes(k), heading: l[k].title || 'empty', smallLine: l[k].kicker || undefined, text: l[k].text ? cut(l[k].text, full ? 3000 : 120) : undefined,
        cards: full ? l[k].items.slice(0, 30).map((i) => ({ title: i.title || (i.refId ? "from the studio's record" : 'empty'), line: i.subtitle || undefined, text: i.text ? cut(i.text) : undefined, photo: !!i.imageUrl, shown: i.visible })) : l[k].items.length,
      });
      const state = {
        live: w.hasPublishedVersion, publishedAt: w.publishedAt ? fmtTime(new Date(w.publishedAt), ctx.org.timezone) : 'never published',
        unpublishedChanges: w.publishedConfig ? !same(w.publishedConfig, w.draftConfig) : true,
        link: site ? site + w.publicBasePath : 'Open Live on the Website Builder page',
      };
      if (section) return { ...state, ...describe(section, true) };
      return {
        ...state, studioName: d.branding.studioName, tagline: d.branding.tagline || 'empty', logo: !!d.branding.logoUrl, colour: l.theme,
        sections: ['hero' as const, ...l.order].map((k) => describe(k, false)),
        contact: filled(d.contact), social: filled(d.social), google: { title: d.seo.title || 'empty', description: d.seo.description || 'empty' },
        extraPages: d.pages.filter((p) => p.slug !== 'home').map((p) => p.title),
        note: 'These are the draft texts. Batches, open courses and shop products appear on the site by themselves.',
      };
    },
  },
  {
    name: 'studio_records',
    label: 'Looking through the studio records',
    description: `Lists that have no lookup of their own: ${RECORD_KINDS.map((k) => `${k} (${RECORDS[k].about})`).join(', ')}.`,
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: RECORD_KINDS }, search: { type: 'string', description: 'a word in the name' } }, required: ['kind'], additionalProperties: false },
    schema: z.object({ kind: z.enum(RECORD_KINDS), search: z.string().trim().max(80).optional() }),
    allowed: (ctx) => RECORD_KINDS.some((k) => RECORDS[k].allowed(ctx)),
    denied: "This role can't see these records.",
    run: async (ctx, { kind, search }: { kind: string; search?: string }, s) => {
      const r = RECORDS[kind];
      if (!r.allowed(ctx)) return { access: 'none', message: `This user's access doesn't include ${r.about}. Say so in one line and tell them to ask the owner or a manager.` };
      const q = search?.toLowerCase();
      const all = (await r.list(ctx, s)).filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q));
      return { currency: ctx.org.currency, kind, count: all.length, list: all.slice(0, 40) };
    },
  },
];
