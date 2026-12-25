import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { NotificationFeed, NotificationKind, PushDeviceInput } from '@yogaos/contracts';
import { prisma } from '@yogaos/database';
import { getLogger } from '@yogaos/logger';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { CourseSyllabusService } from '../institute/course-syllabus.service.js';
import { classNotes, dailyNotes, ownersOf, taskNotes, updateNotes, type Note } from './notification-events.js';
import { PushService } from './push.service.js';

/** What an alert is about, by the first part of its key. Everything else is about a class. */
const KINDS: Record<string, NotificationKind> = {
  paid: 'money', confirm: 'money', salary: 'money', fee: 'money', fees: 'money', order: 'shop', refund: 'shop', stock: 'shop',
  joined: 'person', request: 'person', refused: 'person', lead: 'person', absent: 'person', application: 'person', certificate: 'certificate', task: 'task',
};

type Person = { tenantId: string; actorType: 'STAFF' | 'STUDENT'; actorId: string };
const KEEP_DAYS = 60, PUSH_AT_ONCE = 20;

/**
 * Looks at the studio's data every half minute and tells people about their classes and about changes that concern
 * them. Every alert has a key, so running again, or after a restart, never tells anybody twice.
 */
@Injectable()
export class NotificationsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = getLogger('Notifications');
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly push: PushService, private readonly syllabus: CourseSyllabusService, private readonly fees: BatchFeesService) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.every(30_000, () => this.run());
    this.every(30 * 60_000, () => this.daily());
  }

  onApplicationShutdown() { this.timers.forEach(clearInterval); }

  private every(ms: number, job: () => Promise<unknown>) {
    let running = false;
    const timer = setInterval(() => {
      if (running) return;
      running = true;
      job().catch((err) => this.logger.error({ err }, 'Sending alerts failed')).finally(() => { running = false; });
    }, ms);
    timer.unref();
    this.timers.push(timer);
  }

  /** One group that fails must not stop the others: a class reminder cannot wait. */
  private async collect(jobs: Promise<Note[]>[]) {
    const results = await Promise.allSettled(jobs);
    for (const r of results) if (r.status === 'rejected') this.logger.error({ err: r.reason }, 'Some alerts could not be prepared');
    return this.deliver(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
  }

  async run(now = new Date()) {
    const owners = await ownersOf();
    return this.collect([classNotes(now, owners, this.syllabus), updateNotes(now, owners), taskNotes(now)]);
  }

  async daily(now = new Date()) {
    await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) } } });
    return this.collect([dailyNotes(now, await ownersOf(), this.fees)]);
  }

  /** Saves the alerts that are new and sends only those to the phones. */
  private async deliver(notes: Note[]) {
    if (!notes.length) return 0;
    const created = await prisma.notification.createManyAndReturn({
      data: notes.map(({ tenantId, to, id, key, title, body, href }) => ({ tenantId, recipientType: to, recipientId: id, key, title, body, href })), skipDuplicates: true,
    });
    for (let i = 0; i < created.length; i += PUSH_AT_ONCE) {
      // A class reminder that arrives after the class is of no use.
      await Promise.all(created.slice(i, i + PUSH_AT_ONCE).map((n) => this.push.send(n, n, n.key.startsWith('class:') ? 15 * 60 : 86_400)));
    }
    return created.length;
  }

  async feed({ tenantId, actorType, actorId }: Person): Promise<NotificationFeed> {
    const where = { tenantId, recipientType: actorType, recipientId: actorId };
    const [items, unread] = await Promise.all([prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 30 }), prisma.notification.count({ where: { ...where, readAt: null } })]);
    return { unread, pushKey: this.push.publicKey, items: items.map((n) => ({ id: n.id, kind: KINDS[n.key.split(':')[0]!] ?? 'class', title: n.title, body: n.body, href: n.href, read: !!n.readAt, createdAt: n.createdAt.toISOString() })) };
  }

  markRead({ tenantId, actorType, actorId }: Person) {
    return prisma.notification.updateMany({ where: { tenantId, recipientType: actorType, recipientId: actorId, readAt: null }, data: { readAt: new Date() } });
  }

  /** A trial alert, so that people can see whether their phone or computer really shows alerts. */
  async testDevice({ tenantId, actorType, actorId }: Person, endpoint: string) {
    const message = { title: 'Test alert', body: 'Alerts work on this device.', href: '/', key: `test:${Date.now()}` };
    return (await this.push.send({ tenantId, recipientType: actorType, recipientId: actorId }, message, 60, endpoint)) > 0;
  }

  /** A device belongs to whoever signed in on it last. */
  addDevice({ tenantId, actorType, actorId }: Person, { endpoint, keys }: PushDeviceInput) {
    const data = { tenantId, recipientType: actorType, recipientId: actorId, p256dh: keys.p256dh, auth: keys.auth };
    return prisma.pushDevice.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
  }
}
