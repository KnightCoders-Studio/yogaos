import { z } from 'zod';
import { SafeUrlSchema } from './website-url.js';

/** Colour themes of the public home page. */
export const WEBSITE_THEMES = ['green', 'blue', 'purple', 'orange', 'rose'] as const;
export type WebsiteTheme = (typeof WEBSITE_THEMES)[number];

/** Blocks of the public home page the owner can reorder and hide. The hero always comes first. */
export const WEBSITE_LANDING_BLOCKS = ['services', 'classes', 'about', 'teachers', 'courses', 'shop', 'gallery', 'reviews', 'steps', 'faq', 'cta'] as const;
export type WebsiteLandingBlockKey = (typeof WEBSITE_LANDING_BLOCKS)[number];

const text = (max: number) => z.string().trim().max(max).default('');

/**
 * One card: a slide, service, teacher, course, photo, review, question…
 * `refId` links it to a studio record (teacher profile, course, batch): empty fields then show
 * the record's own data. Without `refId` it is a card that only exists on the website.
 */
export const WebsiteLandingItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  refId: text(64),
  title: text(160),
  subtitle: text(160),
  text: text(1500),
  imageUrl: SafeUrlSchema.default(''),
  visible: z.boolean().default(true),
});

export const WebsiteLandingBlockSchema = z.object({
  kicker: text(80),
  title: text(180),
  text: text(3000),
  imageUrl: SafeUrlSchema.default(''),
  items: z.array(WebsiteLandingItemSchema).max(100).default([]),
});

/** Pages saved before the shop existed get this block. */
const defaultShop = () => block('Shop', 'Yoga essentials', 'Mats, props and more, straight from our studio.');

export const WebsiteLandingSchema = z.object({
  theme: z.enum(WEBSITE_THEMES).default('green'),
  order: z.array(z.enum(WEBSITE_LANDING_BLOCKS)).max(20).default([...WEBSITE_LANDING_BLOCKS]),
  hidden: z.array(z.enum(WEBSITE_LANDING_BLOCKS)).max(20).default([]),
  hero: WebsiteLandingBlockSchema,
  services: WebsiteLandingBlockSchema,
  classes: WebsiteLandingBlockSchema,
  about: WebsiteLandingBlockSchema,
  teachers: WebsiteLandingBlockSchema,
  courses: WebsiteLandingBlockSchema,
  shop: WebsiteLandingBlockSchema.default(() => defaultShop()),
  gallery: WebsiteLandingBlockSchema,
  reviews: WebsiteLandingBlockSchema,
  steps: WebsiteLandingBlockSchema,
  faq: WebsiteLandingBlockSchema,
  cta: WebsiteLandingBlockSchema,
});

export type WebsiteLandingItem = z.infer<typeof WebsiteLandingItemSchema>;
export type WebsiteLandingBlock = z.infer<typeof WebsiteLandingBlockSchema>;
export type WebsiteLanding = z.infer<typeof WebsiteLandingSchema>;

/** Every block exactly once, in the owner's order; blocks missing from the saved order go last, the newer shop after courses. */
export function landingOrder(landing: WebsiteLanding): WebsiteLandingBlockKey[] {
  const saved = landing.order.includes('shop') ? landing.order : landing.order.flatMap((key) => (key === 'courses' ? [key, 'shop' as const] : [key]));
  return [...new Set([...saved, ...WEBSITE_LANDING_BLOCKS])];
}

/**
 * Cards of a block together with the studio record they show. Records without a card are added at
 * the end, so a new teacher or course appears by itself; cards of deleted records are dropped.
 */
export function mergeLandingItems<T extends { id: string }>(items: WebsiteLandingItem[], records: T[]): { item: WebsiteLandingItem; record: T | null }[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  const used = new Set(items.map((i) => i.refId).filter(Boolean));
  return [
    ...items.filter((i) => !i.refId || byId.has(i.refId)).map((item) => ({ item, record: byId.get(item.refId) ?? null })),
    ...records.filter((r) => !used.has(r.id)).map((record) => ({ item: landingItem(`ref-${record.id}`, { refId: record.id }), record })),
  ];
}

export function landingItem(id: string, values: Partial<WebsiteLandingItem> = {}): WebsiteLandingItem {
  return { id, refId: '', title: '', subtitle: '', text: '', imageUrl: '', visible: true, ...values };
}

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1600&q=70`;
const items = (prefix: string, rows: Partial<WebsiteLandingItem>[]) => rows.map((r, i) => landingItem(`${prefix}-${i + 1}`, r));
const block = (kicker: string, title: string, body = '', rows: WebsiteLandingItem[] = [], imageUrl = ''): WebsiteLandingBlock => ({ kicker, title, text: body, imageUrl, items: rows });

/** The home page a studio has before its owner changes anything. */
export function createDefaultWebsiteLanding(studioName: string): WebsiteLanding {
  return {
    theme: 'green',
    order: [...WEBSITE_LANDING_BLOCKS],
    hidden: [],
    hero: block('', '', '', items('slide', [
      { subtitle: 'Studio & online classes', title: 'Find your calm,\none breath at a time', text: 'Guided yoga for every body and every level, from your very first class to a daily practice.', imageUrl: photo('1544367567-0f2fcb009e0b') },
      { subtitle: 'Meditation & pranayama', title: 'A quieter mind\nstarts here', text: 'Short, guided sessions that help you breathe better, sleep better and handle stress.', imageUrl: photo('1506126613408-eca07ce68773') },
      { subtitle: 'Teacher training', title: 'Turn your practice\ninto a calling', text: 'Certified teacher training programs with experienced mentors and hands-on teaching.', imageUrl: photo('1575052814086-f385e2e2ad1b') },
    ])),
    services: block('What we offer', 'Our services', 'Pick what suits you today. You can always switch later.', items('service', [
      { title: 'Group studio classes', text: 'Small batches at our studio with personal attention and alignment help.', imageUrl: photo('1545205597-3d9d02c29597') },
      { title: 'Online live classes', text: 'Join live from home with a real teacher who sees you and corrects you.', imageUrl: photo('1599901860904-17e6ed7083a0') },
      { title: 'Teacher training (YTTC)', text: 'Certified programs that prepare you to teach with confidence.', imageUrl: photo('1552196563-55cd4e45efb3') },
      { title: 'Meditation & breathwork', text: 'Pranayama and meditation for focus, calm and better sleep.', imageUrl: photo('1510894347713-fc3ed6fdf539') },
    ])),
    classes: block('Classes & plans', 'Our offered packages', 'Live batches with current timings and fees.'),
    about: block('About us', `Welcome to ${studioName}`.slice(0, 180), 'We believe yoga should feel welcoming, practical and personal. Our classes blend traditional asana, breathwork and meditation with careful, modern teaching, so you build strength and flexibility safely and actually enjoy coming back.', items('why', [
      { title: 'Experienced teachers', text: 'Trained, certified instructors who adapt every pose to your body.' },
      { title: 'Every level welcome', text: 'Beginners, regulars and advanced students each get the right pace.' },
      { title: 'Flexible timings', text: 'Morning and evening batches, at the studio or online.' },
      { title: 'Health first', text: 'Gentle options for back pain, stress, pregnancy and recovery.' },
    ]), photo('1566501206188-5dd0cf160a0e')),
    teachers: block('Meet the team', 'Our teachers'),
    courses: block('Learn & teach', 'Courses & teaching careers', 'Certified programs and teaching roles that are open right now.'),
    shop: defaultShop(),
    gallery: block('Gallery', 'Moments from our sessions', '', items('photo', [
      { subtitle: 'Studio', imageUrl: photo('1588286840104-8957b019727f') },
      { subtitle: 'Studio', imageUrl: photo('1518611012118-696072aa579a') },
      { subtitle: 'Outdoor', imageUrl: photo('1508672019048-805c876b67e2') },
      { subtitle: 'Meditation', imageUrl: photo('1536623975707-c4b3b2af565d') },
      { subtitle: 'Outdoor', imageUrl: photo('1524863479829-916d8e77f114') },
      { subtitle: 'Home practice', imageUrl: photo('1593811167562-9cef47bfc4d7') },
      { subtitle: 'Meditation', imageUrl: photo('1603988363607-e1e4a66962c6') },
      { subtitle: 'Home practice', imageUrl: photo('1574680096145-d05b474e2155') },
    ])),
    reviews: block('Student stories', 'What our students say'),
    steps: block('Getting started', 'Start in three simple steps', '', items('step', [
      { title: 'Send an enquiry', text: 'Leave your name and number. It takes less than a minute.' },
      { title: 'We call you back', text: 'Our team helps you pick the right class, batch and timing.' },
      { title: 'Try a free class', text: 'Experience a session before you decide. No pressure.' },
    ])),
    faq: block('Questions', 'Frequently asked questions'),
    cta: block('', 'Your first class is on us', 'Book a free trial, meet your teacher and feel the difference after just one session.'),
  };
}
