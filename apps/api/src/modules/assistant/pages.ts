// Assistant Leo: the open_page catalog for the management console (ported from Technova Leo's pages.ts).
// Each page has the words people use for it (English, Hindi, Hinglish). Leo only opens pages the caller may
// open (same rules as the console's menu: apps/management/src/lib/staff-access.ts).
import { randomUUID } from 'node:crypto';
import type { LeoOpenPageAction, LeoQuickReplies } from '@yogaos/contracts';
import type { AssistantCtx } from './context.js';
import type { NeutralTool } from './providers/types.js';

export type LeoPage = { id: string; label: string; route: string; aliases: string[] };

export const PAGES: LeoPage[] = [
  { id: 'dashboard', label: 'Dashboard', route: '/dashboard', aliases: ['dashboard', 'home', 'overview', 'summary', 'aaj ka summary'] },
  { id: 'students', label: 'Students', route: '/students', aliases: ['students', 'student', 'members', 'member list', 'sadhaks', 'student list', 'स्टूडेंट्स'] },
  { id: 'leads', label: 'Enquiries', route: '/leads', aliases: ['leads', 'lead', 'enquiries', 'enquiry', 'inquiries', 'inquiry', 'trials', 'trial bookings', 'follow ups', 'follow up', 'लीड'] },
  { id: 'schedule', label: 'Class schedule', route: '/classes/schedule', aliases: ['schedule', 'class schedule', 'timetable', 'calendar', 'studio calendar', 'classes today', 'classes'] },
  { id: 'class-attendance', label: 'Attendance', route: '/instructor/attendance', aliases: ['attendance', 'class attendance', 'mark attendance', 'session attendance', 'haazri', 'student attendance'] },
  { id: 'new-batch', label: 'Create batch', route: '/classes/new', aliases: ['new batch', 'create batch', 'add batch', 'naya batch'] },
  { id: 'join-requests', label: 'Join requests & payments', route: '/website/registrations', aliases: ['join requests', 'join request', 'registrations', 'web registrations', 'class requests', 'payments to confirm', 'pending payments', 'confirm payments'] },
  { id: 'inventory', label: 'Inventory & Shop', route: '/inventory', aliases: ['inventory', 'shop', 'store', 'products', 'product', 'stock', 'dukaan', 'low stock', 'categories', 'sku', 'yttc kit'] },
  { id: 'shop-orders', label: 'Shop orders', route: '/inventory?tab=orders', aliases: ['orders', 'order', 'shop orders', 'orders and sales', 'refund requests', 'counter sale'] },
  { id: 'reminders', label: 'Reminders', route: '/reminders', aliases: ['reminders', 'reminder', 'alerts', 'notifications', 'yaad'] },
  { id: 'chats', label: 'Chats', route: '/chats', aliases: ['chats', 'chat', 'messages', 'message'] },
  { id: 'classes', label: 'Classes & batches', route: '/classes', aliases: ['batches', 'batch', 'class types', 'classes and batches', 'enrollment', 'batch students', 'plans', 'pricing', 'packages', 'memberships', 'membership plans'] },
  { id: 'kiosk', label: 'Check-in kiosk', route: '/kiosk', aliases: ['kiosk', 'check in kiosk', 'self check in'] },
  { id: 'invoices', label: 'Payments & invoices', route: '/billing/invoices', aliases: ['invoices', 'invoice', 'fees', 'fee', 'payments', 'collect fees', 'dues', 'bill', 'bills'] },
  { id: 'billing', label: 'Refunds & payment setup', route: '/billing', aliases: ['billing', 'gst', 'tax settings', 'refunds', 'refund', 'payment setup', 'payment gateway', 'credit notes', 'reconciliation'] },
  { id: 'finance', label: 'Finance summary', route: '/finance', aliases: ['finance', 'revenue', 'collections', 'profit', 'finance report'] },
  { id: 'reports', label: 'Reports', route: '/reports', aliases: ['reports', 'report', 'analytics'] },
  { id: 'face-attendance', label: 'Face attendance', route: '/face-attendance', aliases: ['face attendance', 'face detection', 'face recognition', 'camera attendance', 'camera', 'register face'] },
  { id: 'website', label: 'Website builder', route: '/website', aliases: ['website', 'website builder', 'site', 'public page', 'logo'] },
  { id: 'payroll', label: 'Teacher payroll', route: '/payroll', aliases: ['payroll', 'payslip', 'payslips', 'salary', 'salaries', 'teacher pay', 'payouts'] },
  { id: 'teacher-attendance', label: 'Teacher attendance', route: '/payroll/attendance', aliases: ['teacher attendance', 'staff attendance', 'teacher report'] },
  { id: 'teachers', label: 'Teachers', route: '/teachers', aliases: ['teachers', 'teacher', 'instructors', 'staff', 'team'] },
  { id: 'admissions', label: 'Admissions & recruitment', route: '/admissions', aliases: ['admissions', 'admission', 'applications', 'course applications', 'recruitment'] },
  { id: 'yttc', label: 'YTTC management', route: '/yttc', aliases: ['yttc', 'teacher training', 'ttc', 'syllabus', 'trainees', 'trainee', 'certificate', 'certificates', 'course purchases'] },
  { id: 'institute', label: 'Institute Management', route: '/institute', aliases: ['institute', 'courses', 'course', 'exams', 'assignments', 'expenses', 'expense', 'kharcha', 'cms', 'feedback'] },
  { id: 'sequences', label: 'Sequences', route: '/sequences-v2', aliases: ['sequences', 'sequence', 'flows', 'class plans'] },
  { id: 'asanas', label: 'Asana library', route: '/asana-library', aliases: ['asana library', 'asanas', 'asana', 'poses', 'pose library'] },
  { id: 'media', label: 'Media library', route: '/media-library', aliases: ['media library', 'media', 'videos', 'music', 'audio'] },
  { id: 'instructor', label: 'My teaching', route: '/instructor', aliases: ['my classes', 'meri classes', 'my teaching', 'my batches', 'mere batch', 'instructor', 'teaching'] },
  { id: 'settings', label: 'Studio Settings', route: '/settings', aliases: ['settings', 'setting', 'studio settings', 'branches', 'roles', 'सेटिंग्स'] },
];

const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
/** Teachers' pages: teachingRoutes in the console's management-boundary.tsx, minus the pages Leo never opens for them. */
const TEACHER_PATHS = ['/instructor', '/teaching', '/face-attendance', '/sequences-v2', '/asana-library', '/media-library', '/classes/schedule', '/classes/sessions', '/chats', '/reminders'];
const LIMITED_ROLE_PATHS: Record<string, readonly string[]> = {
  ACCOUNTANT: ['/billing', '/payroll', '/institute', '/inventory', '/chats', '/reminders'],
  RECEPTIONIST: ['/dashboard', '/students', '/billing/invoices', '/classes', '/admissions', '/bookings', '/leads', '/kiosk', '/face-attendance', '/chats', '/reminders'],
  INSTRUCTOR: TEACHER_PATHS,
  THERAPIST: TEACHER_PATHS,
};

/** Mirrors canOpenStaffPath in the management app. */
export function pageAllowed(ctx: AssistantCtx, fullRoute: string): boolean {
  const route = fullRoute.split('?')[0];
  if (!ctx.isRole('OWNER', 'MANAGER')) {
    if (!LIMITED_ROLE_PATHS[ctx.role]?.some((b) => isUnder(route, b))) return false;
  }
  const instituteWide = ctx.role === 'OWNER' || ctx.branchScope.allBranches;
  const admissions = instituteWide && ctx.can('institute:admissions_manage');
  if (isUnder(route, '/inventory')) return instituteWide && (ctx.can('institute:store_manage') || ctx.can('billing:record_payment'));
  if (isUnder(route, '/yttc')) return admissions && ctx.can('institute:academics_manage');
  if (isUnder(route, '/admissions')) return admissions || (instituteWide && ctx.can('staff:invite'));
  if (isUnder(route, '/billing/invoices')) return ctx.can('billing:record_payment') || ctx.can('billing:view_financials');
  if (isUnder(route, '/billing')) return ctx.can('billing:view_financials');
  return true;
}

/* ───────────── text normalisation (from Technova) ───────────── */

export function norm(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const OPEN_VERBS = [
  'open karo', 'open kar do', 'open kardo', 'open kr do', 'open kro', 'open kijiye', 'open', 'go to', 'goto', 'take me to', 'navigate to', 'switch to',
  'kholo', 'khol do', 'kholdo', 'khol de', 'khol dijiye', 'kholiye', 'khol', 'pe le chalo', 'par le chalo', 'le chalo', 'le chaliye', 'le jao', 'pe chalo', 'par chalo', 'pe jao', 'chalo',
  'खोलो', 'खोल दो', 'खोलिए', 'पर ले चलो', 'पे ले चलो', 'ले चलो',
];
const SOFT_VERBS = ['show me', 'show', 'dikhao', 'dikha do', 'दिखाओ'];
const FILLERS = [
  'the', 'a', 'an', 'page', 'pages', 'screen', 'section', 'tab', 'please', 'pls', 'plz', 'zara', 'ji', 'mujhe', 'ka', 'ki', 'ke', 'wala', 'wali', 'pe', 'par', 'on', 'in', 'to', 'now', 'abhi', 'leo', 'hey', 'hi', 'bhai',
  'पेज', 'पर', 'पे', 'का', 'की', 'के',
];
const POSSESSIVES = ['my', 'mera', 'meri', 'mere', 'apna', 'apni', 'apne'];
const HINDI_HINT = /[ऀ-ॿ]|(?<![a-z])(?:kholo|khol|kholiye|chalo|chaliye|jao|karo|kardo|kro|kijiye|dikhao|mujhe|zara|wala|mera|mere|meri)(?![a-z])/i;

const escape = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phraseRe = (list: string[]) =>
  new RegExp(`(?<=^| )(?:${[...list].map(norm).sort((a, b) => b.length - a.length).map(escape).join('|')})(?= |$)`, 'gu');
const VERB_RE = phraseRe(OPEN_VERBS);
const SOFT_RE = phraseRe(SOFT_VERBS);
const FILLER_RE = phraseRe(FILLERS);
const POSS_RE = phraseRe(POSSESSIVES);
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

const KEYS = PAGES.map((page) => ({
  page,
  keys: [...new Set([page.label, ...page.aliases].map((s) => squash(norm(s).replace(FILLER_RE, ' '))).filter(Boolean))],
}));

export type PageResolution =
  | { status: 'ok'; page: LeoPage }
  | { status: 'ambiguous'; candidates: LeoPage[] }
  | { status: 'not_allowed'; page: LeoPage }
  | { status: 'not_found'; suggestions: LeoPage[] };

function pick(ctx: AssistantCtx, hits: LeoPage[]): PageResolution | null {
  if (!hits.length) return null;
  const ok = [...new Set(hits)].filter((p) => pageAllowed(ctx, p.route));
  if (ok.length === 1) return { status: 'ok', page: ok[0] };
  if (ok.length > 1) return { status: 'ambiguous', candidates: ok.slice(0, 3) };
  return { status: 'not_allowed', page: hits[0] };
}

const exactHits = (q: string) => (q ? KEYS.filter((k) => k.keys.includes(q)).map((k) => k.page) : []);

export function resolvePage(ctx: AssistantCtx, query: string): PageResolution {
  const base = norm(query);
  const q = squash(base.replace(VERB_RE, ' ').replace(SOFT_RE, ' ').replace(FILLER_RE, ' '));
  const bare = squash(q.replace(POSS_RE, ' '));
  const exact = pick(ctx, exactHits(q)) ?? pick(ctx, exactHits(bare)) ?? (q ? null : pick(ctx, exactHits(base)));
  if (exact) return exact;
  let best = 0;
  let hits: LeoPage[] = [];
  const padded = ` ${q} `;
  for (const { page, keys } of KEYS) {
    let score = 0;
    for (const k of keys) {
      if (padded.includes(` ${k} `)) score = Math.max(score, k.length);
      else if (bare.length >= 4 && ` ${k} `.includes(` ${bare} `)) score = Math.max(score, bare.length - 0.5);
    }
    if (!score) continue;
    if (score > best) {
      best = score;
      hits = [page];
    } else if (score === best) hits.push(page);
  }
  const contained = pick(ctx, hits);
  if (contained) return contained;
  const words = new Set(q.split(' ').filter((w) => w.length >= 3));
  const suggestions = KEYS.filter(({ page, keys }) => pageAllowed(ctx, page.route) && keys.some((k) => k.split(' ').some((w) => words.has(w))))
    .map((k) => k.page)
    .slice(0, 3);
  return { status: 'not_found', suggestions };
}

export const OPEN_PAGE_TOOL_NAME = 'open_page';
export const OPEN_PAGE_LABEL = 'Opening a page';
export const OPEN_PAGE_TOOL: NeutralTool = {
  name: OPEN_PAGE_TOOL_NAME,
  description:
    'Open a page of the management console for the user (the app navigates there). Use when the user asks to open, go to or show a page or screen. Pass the page name in the user\'s words.',
  parameters: {
    type: 'object',
    properties: { page: { type: 'string', description: 'Page name as the user said it, e.g. "enquiries", "fees", "class schedule".' } },
    required: ['page'],
    additionalProperties: false,
  },
};

export const openPageAction = (page: LeoPage): LeoOpenPageAction => ({ kind: 'open_page', id: randomUUID(), label: page.label, route: page.route });
export const openingLine = (label: string, hindi: boolean) => (hindi ? `${label} khol raha hoon.` : `Opening ${label}.`);

/** Run the open_page tool. */
export function runOpenPage(ctx: AssistantCtx, args: unknown): { content: string; action?: LeoOpenPageAction; quickReplies?: LeoQuickReplies } {
  const page = typeof (args as { page?: unknown })?.page === 'string' ? String((args as { page: string }).page) : '';
  const r = resolvePage(ctx, page);
  if (r.status === 'ok') return { content: JSON.stringify({ status: 'opened', page: r.page.label }), action: openPageAction(r.page) };
  if (r.status === 'not_allowed') return { content: JSON.stringify({ status: 'not_allowed', page: r.page.label, message: "The user's role can't open this page." }) };
  const options = r.status === 'ambiguous' ? r.candidates : r.suggestions;
  return {
    content: JSON.stringify({ status: r.status, options: options.map((p) => p.label), message: 'Ask the user which page they mean.' }),
    ...(options.length ? { quickReplies: { kind: 'quick_replies', id: randomUUID(), chips: options.map((p) => ({ label: p.label, value: `open ${p.label}` })) } } : {}),
  };
}

/** A bare "X kholo" / "open X" message naming one allowed page: answered without a model call. */
export function openPageCommand(ctx: AssistantCtx, text: string): { page: LeoPage; hindi: boolean } | null {
  const base = norm(text);
  if (!base || base.split(' ').length > 8) return null;
  VERB_RE.lastIndex = 0;
  if (!VERB_RE.test(base)) return null;
  VERB_RE.lastIndex = 0;
  const r = resolvePage(ctx, text);
  return r.status === 'ok' ? { page: r.page, hindi: HINDI_HINT.test(text) } : null;
}
