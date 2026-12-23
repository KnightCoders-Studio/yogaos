import { z } from 'zod';

/** Push services of Chrome/Android, Firefox, Edge and Apple. The server sends to no other address. */
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
const key = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);

export const PushDeviceSchema = z.object({
  endpoint: z.string().max(1000).refine((s) => {
    try { const u = new URL(s); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname); } catch { return false; }
  }, 'This browser cannot receive alerts'),
  keys: z.object({ p256dh: key, auth: key }),
});
export type PushDeviceInput = z.infer<typeof PushDeviceSchema>;

export type NotificationKind = 'class' | 'money' | 'shop' | 'person' | 'certificate' | 'task';

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Page of the recipient's app that the alert is about. */
  href: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationFeed {
  unread: number;
  items: NotificationItem[];
  /** Public key a browser needs to receive alerts from this server. */
  pushKey: string;
}
