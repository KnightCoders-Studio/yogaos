import { prisma, type Prisma } from '@yogaos/database';
import { studioLocalDate, studioLocalTime } from '@yogaos/contracts';
import { addDays, type BatchFeesService } from '../classes/batch-fees.service.js';
import type { CourseSyllabusService } from '../institute/course-syllabus.service.js';
import { absentStudents } from '../follow-ups/absent-students.js';
import { stockFigures } from '../institute/shop-stock.js';

/** One alert for one person. The same key is never told twice to the same person. */
export type Note = { tenantId: string; to: 'STAFF' | 'STUDENT'; id: string; key: string; title: string; body: string; href: string };
export type Owners = Map<string, string[]>;

const MINUTE = 60_000, DAY = 86_400_000;
/** Reminder this long before a class, and again this long after its start when attendance is missing. */
export const CLASS_REMINDER_MINUTES = 15;
/** Changes are looked up this far back, so a restart of the server loses none of them. */
const LOOK_BACK = 6 * 60 * MINUTE;
const usableStudent = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.StudentWhereInput;

const clock = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(d);
const dayAndTime = (d: Date, timeZone: string) => `${new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(d)}, ${clock(d, timeZone)}`;
const dayText = (day: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`));
const amount = (n: number, currency = 'INR') => n.toLocaleString('en-IN', { style: 'currency', currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function ownersOf(): Promise<Owners> {
  const rows = await prisma.organizationMember.findMany({ where: { role: 'OWNER', status: 'ACTIVE', organization: { deletedAt: null }, user: { deletedAt: null } }, select: { tenantId: true, userId: true } });
  const owners: Owners = new Map();
  for (const r of rows) owners.set(r.tenantId, [...(owners.get(r.tenantId) ?? []), r.userId]);
  return owners;
}

const toStudent = (tenantId: string, id: string, note: Omit<Note, 'tenantId' | 'to' | 'id'>): Note => ({ tenantId, to: 'STUDENT', id, ...note });
const toStaff = (tenantId: string, ids: (string | null | undefined)[], note: Omit<Note, 'tenantId' | 'to' | 'id'>): Note[] => [...new Set(ids)].flatMap((id) => (id ? [{ tenantId, to: 'STAFF' as const, id, ...note }] : []));

/** Everybody who is expected in a class: the batch's students, its YTTC trainees and single bookings. */
const expectedSelect = {
  batch: {
    select: {
      name: true,
      enrollments: { where: { status: 'ACTIVE', student: usableStudent }, select: { studentId: true, startDate: true, endDate: true } },
      InstituteEnrollment_batchId_back: { where: { status: 'ACTIVE', rel_studentId: usableStudent }, select: { studentId: true } },
    },
  },
  bookings: { where: { status: { in: ['BOOKED', 'ATTENDED'] }, student: usableStudent }, select: { studentId: true, status: true } },
} satisfies Prisma.ClassSessionInstanceSelect;
type Expected = Prisma.ClassSessionInstanceGetPayload<{ select: typeof expectedSelect }>;

function expectedStudents({ batch, bookings }: Expected, day: string) {
  const people = new Map<string, '/student' | '/training'>();
  const stored = (d: Date | null) => d?.toISOString().slice(0, 10);
  for (const e of batch?.enrollments ?? []) if ((stored(e.startDate) ?? day) <= day && (stored(e.endDate) ?? day) >= day) people.set(e.studentId, '/student');
  for (const b of bookings) people.set(b.studentId, '/student');
  for (const e of batch?.InstituteEnrollment_batchId_back ?? []) people.set(e.studentId, '/training');
  return people;
}

type ClassNow = {
  tenantId: string; timezone: string; key: string; title: string; startsAt: Date; endsAt: Date; finished: boolean; teacherId: string | null; teacherName: string | null;
  /** Staff marked the teacher, or the camera saw them. */
  teacherSeen: boolean; students: { id: string; marked: boolean; home: '/student' | '/training' }[];
};

/** "Starts in 15 minutes", and what is still missing once the class has started. */
export async function classNotes(now: Date, owners: Owners, syllabus: Pick<CourseSyllabusService, 'lessonsToday'>): Promise<Note[]> {
  const [sessions, lessons] = await Promise.all([
    prisma.classSessionInstance.findMany({
      where: { status: { not: 'CANCELLED' }, organization: { deletedAt: null }, startTimestamp: { gte: new Date(now.getTime() - 12 * 60 * MINUTE), lte: new Date(now.getTime() + CLASS_REMINDER_MINUTES * MINUTE) }, endTimestamp: { gte: new Date(now.getTime() - 60 * MINUTE) } },
      select: {
        id: true, tenantId: true, title: true, status: true, startTimestamp: true, endTimestamp: true, instructorId: true, instructor: { select: { fullName: true } }, organization: { select: { timezone: true } },
        sessionAttendances: { select: { studentId: true } }, teacherAttendance: { select: { teacherId: true } }, ...expectedSelect,
      },
    }),
    syllabus.lessonsToday(now),
  ]);
  const classes: ClassNow[] = [
    ...sessions.map((s): ClassNow => {
      const timezone = s.organization.timezone, marked = new Set([...s.sessionAttendances.map((a) => a.studentId), ...s.bookings.flatMap((b) => (b.status === 'ATTENDED' ? [b.studentId] : []))]);
      return {
        tenantId: s.tenantId, timezone, key: `${s.id}:${s.startTimestamp.getTime()}`, title: s.title || s.batch?.name || 'Yoga class', startsAt: s.startTimestamp, endsAt: s.endTimestamp, finished: s.status === 'COMPLETED',
        teacherId: s.instructorId, teacherName: s.instructor.fullName, teacherSeen: s.teacherAttendance.some((a) => a.teacherId === s.instructorId),
        students: [...expectedStudents(s, studioLocalDate(s.startTimestamp, timezone))].map(([id, home]) => ({ id, home, marked: marked.has(id) })),
      };
    }),
    ...lessons.map((l): ClassNow => ({
      tenantId: l.tenantId, timezone: l.timezone, key: `${l.lessonId}:${l.batchId}:${l.day}`, title: l.title, startsAt: l.startsAt, endsAt: l.endsAt, finished: false, teacherId: l.teacherId, teacherName: null, teacherSeen: false,
      students: l.trainees.map((t) => ({ id: t.studentId, marked: t.marked, home: '/training' as const })),
    })),
  ];
  return classes.flatMap((c) => {
    const time = clock(c.startsAt, c.timezone), minutes = (c.startsAt.getTime() - now.getTime()) / MINUTE, over = c.finished || c.endsAt <= now, waiting = c.students.filter((s) => !s.marked);
    if (minutes > 0) {
      if (minutes > CLASS_REMINDER_MINUTES || c.finished) return [];
      const title = `Class in ${plural(Math.ceil(minutes), 'minute')}`, key = `class:soon:${c.key}`;
      return [
        ...waiting.map((s) => toStudent(c.tenantId, s.id, { key, title, body: `${c.title} starts at ${time}.`, href: s.home })),
        ...toStaff(c.tenantId, [c.teacherId], { key, title, body: `You teach ${c.title} at ${time}. ${plural(c.students.length, 'student')} expected.`, href: '/instructor/attendance' }),
      ];
    }
    if (minutes > -CLASS_REMINDER_MINUTES || !waiting.length) return [];
    if (over) {
      // The camera marks absent students a few minutes after the class, so wait for it.
      const since = now.getTime() - c.endsAt.getTime();
      if (since < 10 * MINUTE || since > 60 * MINUTE) return [];
      return toStaff(c.tenantId, [c.teacherId], { key: `class:unmarked:${c.key}`, title: 'Attendance is missing', body: `${c.title} is over, but ${plural(waiting.length, 'student')} ${waiting.length === 1 ? 'is' : 'are'} not marked.`, href: '/instructor/attendance' });
    }
    const nobody = waiting.length === c.students.length && !c.teacherSeen;
    return [
      ...waiting.map((s) => toStudent(c.tenantId, s.id, { key: `class:started:${c.key}`, title: 'Your class has started', body: `${c.title} started at ${time} and your attendance is not marked yet.`, href: s.home })),
      ...toStaff(c.tenantId, [c.teacherId], { key: `class:mark:${c.key}`, title: 'Take attendance', body: `${c.title} started at ${time}. ${plural(waiting.length, 'student')} not marked yet.`, href: '/instructor/attendance' }),
      ...(nobody ? toStaff(c.tenantId, (owners.get(c.tenantId) ?? []).filter((id) => id !== c.teacherId), { key: `class:quiet:${c.key}`, title: 'Has this class started?', body: `${c.title}${c.teacherName ? ` with ${c.teacherName}` : ''} was due at ${time}, but nobody is marked yet.`, href: '/instructor/attendance' }) : []),
    ];
  });
}

/** Changes since the last look: classes moved or cancelled, new students, payments, orders, enquiries and so on. */
export async function updateNotes(now: Date, owners: Owners): Promise<Note[]> {
  const since = { gte: new Date(now.getTime() - LOOK_BACK) }, live = { organization: { deletedAt: null } };
  const name = { select: { fullName: true } } as const, zone = { select: { timezone: true } } as const;
  const own = (tenantId: string) => owners.get(tenantId) ?? [];
  const [cancelled, audits, enrollments, trainees, batches, absent, absentYttc, certificates, prizes] = await Promise.all([
    prisma.classSessionInstance.findMany({
      // Classes removed by a new timetable are covered by the timetable alert.
      where: { ...live, status: 'CANCELLED', updatedAt: since, startTimestamp: { gt: now, lt: new Date(now.getTime() + 7 * DAY) }, NOT: { cancellationReason: { startsWith: 'Weekly schedule' } } },
      select: { id: true, tenantId: true, title: true, startTimestamp: true, instructorId: true, cancellationReason: true, organization: zone, ...expectedSelect },
    }),
    prisma.auditLog.findMany({ where: { createdAt: since, action: { in: ['CLASS_SESSION_RESCHEDULED', 'BATCH_WEEKLY_SLOT_UPDATED', 'BATCH_WEEKLY_SCHEDULE_SAVED'] } }, select: { id: true, tenantId: true, action: true, resourceId: true, details: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    prisma.batchEnrollment.findMany({ where: { ...live, status: 'ACTIVE', createdAt: since, student: usableStudent }, select: { id: true, tenantId: true, studentId: true, student: name, batch: { select: { name: true, instructorId: true } } } }),
    prisma.instituteEnrollment.findMany({ where: { ...live, status: 'ACTIVE', createdAt: since, rel_courseId: { kind: 'YTTC' }, rel_studentId: usableStudent }, select: { id: true, tenantId: true, studentId: true, rel_studentId: name, rel_batchId: { select: { instructorId: true } }, rel_courseId: { select: { name: true, rel_instructorId: { select: { userId: true } } } } } }),
    prisma.classBatch.findMany({ where: { ...live, deletedAt: null, status: { in: ['ACTIVE', 'PUBLISHED'] }, instructorId: { not: null }, updatedAt: since }, select: { id: true, tenantId: true, name: true, instructorId: true } }),
    prisma.sessionAttendance.findMany({ where: { ...live, status: 'ABSENT', updatedAt: since, session: { startTimestamp: { gte: new Date(now.getTime() - 2 * DAY) } }, student: usableStudent }, select: { tenantId: true, studentId: true, session: { select: { id: true, title: true, startTimestamp: true, batch: { select: { name: true } } } }, organization: zone } }),
    prisma.courseLessonProgress.findMany({ where: { ...live, attendance: 'ABSENT', updatedAt: since, enrollment: { rel_studentId: usableStudent } }, select: { id: true, tenantId: true, attendedOn: true, lesson: { select: { title: true } }, enrollment: { select: { studentId: true } } } }),
    prisma.instituteCertificate.findMany({ where: { ...live, createdAt: since }, select: { id: true, tenantId: true, courseName: true, rel_enrollmentId: { select: { studentId: true } } } }),
    prisma.leaderboardPrize.findMany({ where: { ...live, createdAt: since, enrollment: { student: usableStudent } }, select: { id: true, tenantId: true, rank: true, percent: true, enrollment: { select: { studentId: true, batch: { select: { name: true } } } } } }),
  ]);
  const [payments, unconfirmed, requests, payouts, orders, refunds, leads, applications, jobs] = await Promise.all([
    prisma.paymentTransaction.findMany({ where: { ...live, status: 'COMPLETED', updatedAt: since, createdAt: { gte: new Date(now.getTime() - 30 * DAY) } }, select: { id: true, tenantId: true, studentId: true, amount: true, currency: true, recordedByUserId: true, student: name } }),
    prisma.paymentTransaction.findMany({ where: { ...live, status: 'PENDING', updatedAt: since, gatewayResponse: { path: ['coursePurchase'], equals: true } }, select: { id: true, tenantId: true, amount: true, currency: true, student: name } }),
    prisma.publicBatchRegistration.findMany({ where: { registrationStatus: { in: ['PENDING_APPROVAL', 'REJECTED'] }, updatedAt: since }, select: { id: true, tenantId: true, studentId: true, batchId: true, registrationStatus: true } }),
    prisma.teacherPayout.findMany({ where: { ...live, status: 'PAID', paidAt: since }, select: { id: true, tenantId: true, instructorId: true, netAmount: true, organization: { select: { currency: true } } } }),
    prisma.instituteStoreOrder.findMany({ where: { ...live, source: 'STUDENT', studentId: { not: null }, updatedAt: since }, select: { tenantId: true, checkoutId: true, studentId: true, status: true, cancelReason: true, totalMinor: true, rel_studentId: name, rel_productId: { select: { name: true } } } }),
    prisma.instituteRefundRequest.findMany({ where: { ...live, updatedAt: since }, select: { id: true, tenantId: true, studentId: true, status: true, amountMinor: true, staffNote: true } }),
    prisma.lead.findMany({ where: { ...live, createdAt: since, convertedStudentId: null }, select: { id: true, tenantId: true, fullName: true, phone: true, interestedProgram: true } }),
    prisma.courseApplication.findMany({ where: { createdAt: since, status: 'SUBMITTED' }, select: { id: true, tenantId: true, fullName: true } }),
    prisma.teacherApplication.findMany({ where: { createdAt: since, status: 'SUBMITTED' }, select: { id: true, tenantId: true, user: name } }),
  ]);
  const notes: Note[] = [];

  for (const s of cancelled) {
    const when = dayAndTime(s.startTimestamp, s.organization.timezone), title = s.title || s.batch?.name || 'Yoga class';
    const note = { key: `cancelled:${s.id}:${s.startTimestamp.getTime()}`, title: 'Class cancelled', body: `${title} on ${when} will not take place.${s.cancellationReason ? ` Reason: ${s.cancellationReason}` : ''}` };
    for (const [id, home] of expectedStudents(s, studioLocalDate(s.startTimestamp, s.organization.timezone))) notes.push(toStudent(s.tenantId, id, { ...note, href: home }));
    notes.push(...toStaff(s.tenantId, [s.instructorId], { ...note, href: '/instructor' }));
  }

  const moved = audits.filter((a) => a.action === 'CLASS_SESSION_RESCHEDULED'), timetables = audits.filter((a) => a.action !== 'CLASS_SESSION_RESCHEDULED');
  const batchOf = (a: (typeof audits)[number]) => (a.action === 'BATCH_WEEKLY_SLOT_UPDATED' ? (a.details as { batchId?: string } | null)?.batchId : a.resourceId) ?? '';
  const [movedClasses, changedBatches] = await Promise.all([
    moved.length ? prisma.classSessionInstance.findMany({ where: { id: { in: moved.map((a) => a.resourceId ?? '') }, status: 'SCHEDULED', startTimestamp: { gt: now } }, select: { id: true, tenantId: true, title: true, startTimestamp: true, instructorId: true, organization: zone, ...expectedSelect } }) : [],
    timetables.length ? prisma.classBatch.findMany({ where: { id: { in: timetables.map(batchOf) }, deletedAt: null, status: { in: ['ACTIVE', 'PUBLISHED'] } }, select: { id: true, tenantId: true, instructorId: true, organization: zone, ...expectedSelect.batch.select } }) : [],
  ]);
  for (const s of movedClasses) {
    const note = { key: `moved:${s.id}:${s.startTimestamp.getTime()}`, title: 'Class time changed', body: `${s.title || s.batch?.name || 'Your class'} is now on ${dayAndTime(s.startTimestamp, s.organization.timezone)}.` };
    for (const [id, home] of expectedStudents(s, studioLocalDate(s.startTimestamp, s.organization.timezone))) notes.push(toStudent(s.tenantId, id, { ...note, href: home }));
    notes.push(...toStaff(s.tenantId, [s.instructorId], { ...note, href: '/instructor' }));
  }
  for (const b of changedBatches) {
    // Several edits within the hour are one change for everybody else.
    for (const at of timetables.filter((a) => batchOf(a) === b.id).map((a) => a.createdAt)) {
      const day = studioLocalDate(at, b.organization.timezone), note = { key: `timetable:${b.id}:${day}:${studioLocalTime(at, b.organization.timezone).slice(0, 2)}`, title: 'Timetable changed', body: `The class days or times of ${b.name} have changed. Please check your schedule.` };
      for (const [id, home] of expectedStudents({ batch: b, bookings: [] }, day)) notes.push(toStudent(b.tenantId, id, { ...note, href: home }));
      notes.push(...toStaff(b.tenantId, [b.instructorId], { ...note, href: '/instructor' }));
    }
  }

  for (const e of enrollments) {
    notes.push(toStudent(e.tenantId, e.studentId, { key: `joined:${e.id}`, title: `Welcome to ${e.batch.name}`, body: 'You are now in this class. See your class days on your dashboard.', href: '/student' }));
    notes.push(...toStaff(e.tenantId, [e.batch.instructorId], { key: `joined:${e.id}`, title: 'New student in your class', body: `${e.student.fullName} joined ${e.batch.name}.`, href: '/instructor' }));
  }
  for (const e of trainees) {
    notes.push(toStudent(e.tenantId, e.studentId, { key: `joined:${e.id}`, title: `Welcome to ${e.rel_courseId.name}`, body: 'Your training is open. See the day plan on your dashboard.', href: '/training' }));
    notes.push(...toStaff(e.tenantId, [e.rel_batchId?.instructorId ?? e.rel_courseId.rel_instructorId?.userId], { key: `joined:${e.id}`, title: 'New YTTC trainee', body: `${e.rel_studentId.fullName} joined ${e.rel_courseId.name}.`, href: '/instructor' }));
  }
  for (const b of batches) notes.push(...toStaff(b.tenantId, [b.instructorId], { key: `teaches:${b.id}`, title: 'You have a class to teach', body: `You are the teacher of ${b.name}.`, href: '/instructor' }));
  for (const a of absent) notes.push(toStudent(a.tenantId, a.studentId, { key: `absent:${a.session.id}`, title: 'You were marked absent', body: `${a.session.title || a.session.batch?.name || 'Yoga class'}, ${dayAndTime(a.session.startTimestamp, a.organization.timezone)}. Tell your teacher if this is wrong.`, href: '/student' }));
  for (const a of absentYttc) notes.push(toStudent(a.tenantId, a.enrollment.studentId, { key: `absent:${a.id}:${a.attendedOn}`, title: 'You were marked absent', body: `${a.lesson.title}${a.attendedOn ? `, ${dayText(a.attendedOn)}` : ''}. Tell your teacher if this is wrong.`, href: '/training' }));
  for (const c of certificates) notes.push(toStudent(c.tenantId, c.rel_enrollmentId.studentId, { key: `certificate:${c.id}`, title: 'Your certificate is ready', body: `Congratulations on completing ${c.courseName}.`, href: '/training' }));

  for (const p of prizes) notes.push(toStudent(p.tenantId, p.enrollment.studentId, { key: `prize:${p.id}`, title: `You finished ${['1st', '2nd', '3rd'][p.rank - 1]} in your batch`, body: `${p.percent}% off your next fee for ${p.enrollment.batch.name}. Well done!`, href: '/leaderboard' }));

  for (const p of payments) {
    const sum = amount(Number(p.amount), p.currency);
    notes.push(toStudent(p.tenantId, p.studentId, { key: `paid:${p.id}`, title: 'Payment received', body: `The studio received your payment of ${sum}. Thank you.`, href: '/student' }));
    // Nobody needs an alert about a payment they typed in themselves.
    notes.push(...toStaff(p.tenantId, own(p.tenantId).filter((id) => id !== p.recordedByUserId), { key: `paid:${p.id}`, title: `Payment of ${sum}`, body: `Received from ${p.student.fullName}.`, href: '/billing/invoices' }));
  }
  for (const p of unconfirmed) notes.push(...toStaff(p.tenantId, own(p.tenantId), { key: `confirm:${p.id}`, title: 'Payment to confirm', body: `${p.student.fullName} chose a course for ${amount(Number(p.amount), p.currency)}.`, href: '/dashboard' }));
  if (requests.length) {
    const [students, asked] = await Promise.all([prisma.student.findMany({ where: { id: { in: requests.map((r) => r.studentId) } }, select: { id: true, fullName: true } }), prisma.classBatch.findMany({ where: { id: { in: requests.map((r) => r.batchId) } }, select: { id: true, name: true } })]);
    for (const r of requests) {
      const batch = asked.find((b) => b.id === r.batchId)?.name ?? 'a class', student = students.find((s) => s.id === r.studentId)?.fullName ?? 'A student';
      if (r.registrationStatus === 'REJECTED') notes.push(toStudent(r.tenantId, r.studentId, { key: `refused:${r.id}`, title: 'Your join request was not accepted', body: `Please contact the studio about ${batch}.`, href: '/student' }));
      else notes.push(...toStaff(r.tenantId, own(r.tenantId), { key: `request:${r.id}`, title: 'New join request', body: `${student} wants to join ${batch}.`, href: '/website/registrations' }));
    }
  }
  for (const p of payouts) notes.push(...toStaff(p.tenantId, [p.instructorId], { key: `salary:${p.id}`, title: 'Your salary was paid', body: `${amount(Number(p.netAmount), p.organization.currency)} was marked as paid.`, href: '/instructor#earnings' }));

  const checkouts = new Map<string, typeof orders>();
  for (const o of orders) checkouts.set(`${o.checkoutId}/${o.status}`, [...(checkouts.get(`${o.checkoutId}/${o.status}`) ?? []), o]);
  for (const [key, lines] of checkouts) {
    const o = lines[0]!, items = lines.map((l) => l.rel_productId.name).join(', ');
    const tell = (title: string, body: string) => notes.push(toStudent(o.tenantId, o.studentId!, { key: `order:${key}`, title, body, href: '/shop' }));
    if (o.status === 'PENDING') notes.push(...toStaff(o.tenantId, own(o.tenantId), { key: `order:${key}`, title: 'New shop order', body: `${o.rel_studentId?.fullName ?? 'A student'}: ${items}, ${amount(lines.reduce((n, l) => n + l.totalMinor, 0) / 100)}.`, href: '/inventory?tab=orders' }));
    else if (o.status === 'CONFIRMED') tell('Your order is confirmed', `${items}. Show your order code when you collect it.`);
    else if (o.status === 'HANDED_OVER') tell('You received your order', `${items}. Tell us if something is wrong.`);
    else if (o.status === 'CANCELLED' && !['Cancelled by student', 'Refunded'].includes(o.cancelReason ?? '')) tell('Your order was cancelled', `${items}.${o.cancelReason ? ` Reason: ${o.cancelReason}` : ''}`);
  }
  const students = refunds.length ? await prisma.student.findMany({ where: { id: { in: refunds.map((r) => r.studentId) } }, select: { id: true, fullName: true } }) : [];
  for (const r of refunds) {
    const sum = amount(r.amountMinor / 100), key = `refund:${r.id}:${r.status}`;
    if (r.status === 'PENDING') notes.push(...toStaff(r.tenantId, own(r.tenantId), { key, title: 'Refund request', body: `${students.find((s) => s.id === r.studentId)?.fullName ?? 'A student'} asks for ${sum} back.`, href: '/inventory?tab=orders' }));
    else notes.push(toStudent(r.tenantId, r.studentId, { key, title: r.status === 'APPROVED' ? 'Your refund is approved' : 'Your refund was not approved', body: `${sum}.${r.staffNote ? ` ${r.staffNote}` : ''}`, href: '/shop' }));
  }

  for (const l of leads) notes.push(...toStaff(l.tenantId, own(l.tenantId), { key: `lead:${l.id}`, title: 'New enquiry', body: `${l.fullName}, ${l.phone}${l.interestedProgram ? `: ${l.interestedProgram}` : ''}`, href: '/leads' }));
  for (const a of applications) notes.push(...toStaff(a.tenantId, own(a.tenantId), { key: `application:${a.id}`, title: 'New course application', body: `${a.fullName} applied.`, href: '/admissions' }));
  for (const a of jobs) notes.push(...toStaff(a.tenantId, own(a.tenantId), { key: `application:${a.id}`, title: 'New teacher application', body: `${a.user.fullName} applied.`, href: '/admissions' }));
  return notes;
}

/** Reminders that staff wrote themselves on the Reminders page: at the time, and before it as chosen. */
export async function taskNotes(now: Date): Promise<Note[]> {
  const rows = await prisma.reminder.findMany({
    where: {
      status: { in: ['SCHEDULED', 'DUE', 'SNOOZED'] }, dueAt: { lte: new Date(now.getTime() + 7 * DAY) }, updatedAt: { gte: new Date(now.getTime() - 400 * DAY) },
      // Those made by "Sync Studio Triggers" are about things that have their own alert here.
      OR: [{ sourceModule: null }, { sourceModule: { notIn: ['CLASS_SESSION', 'LEAD', 'FINANCE', 'REGISTRATION'] } }],
    },
    select: { id: true, tenantId: true, title: true, description: true, recipientActorType: true, recipientActorId: true, dueAt: true, snoozedUntil: true, advanceMinutes: true },
  });
  return rows.flatMap((r) => {
    const due = r.snoozedUntil ?? r.dueAt, left = due.getTime() - now.getTime();
    if (left < -LOOK_BACK) return [];
    // Only the latest step that has been reached: a reminder made 5 minutes ahead is not told for 15 minutes as well.
    const step = [0, ...(r.snoozedUntil ? [] : r.advanceMinutes)].sort((a, b) => a - b).find((m) => left <= m * MINUTE);
    if (step === undefined) return [];
    const minutes = Math.ceil(left / MINUTE), soon = minutes >= 1440 ? `in ${plural(Math.round(minutes / 1440), 'day')}` : minutes >= 60 ? `in ${plural(Math.round(minutes / 60), 'hour')}` : `in ${plural(minutes, 'minute')}`;
    return [{ tenantId: r.tenantId, to: r.recipientActorType === 'STUDENT' ? 'STUDENT' as const : 'STAFF' as const, id: r.recipientActorId, key: `task:${r.id}:${due.getTime()}:${step}`, title: `Reminder: ${r.title}`, body: [step ? `Due ${soon}.` : 'It is time.', r.description].filter(Boolean).join(' '), href: r.recipientActorType === 'STUDENT' ? '/student' : '/reminders' }];
  });
}

/** Once a day, from 9 in the morning studio time: fees that run out, products that run low, and students who stopped coming. */
export async function dailyNotes(now: Date, owners: Owners, fees: Pick<BatchFeesService, 'feesDue'>): Promise<Note[]> {
  const studios = await prisma.organization.findMany({ where: { id: { in: [...owners.keys()] } }, select: { id: true, timezone: true } }), notes: Note[] = [];
  for (const { id: tenantId, timezone } of studios) {
    const hour = Number(studioLocalTime(now, timezone).slice(0, 2)), today = studioLocalDate(now, timezone);
    if (hour < 9 || hour >= 21) continue;
    const [absent, { rows }, products, stock] = await Promise.all([absentStudents(tenantId, timezone, now), fees.feesDue(tenantId), prisma.instituteProduct.findMany({ where: { tenantId, status: 'ACTIVE', reorderLevel: { gt: 0 } }, select: { id: true, name: true, reorderLevel: true } }), stockFigures(prisma, tenantId)]);
    const overdue = rows.filter((r) => r.feeStatus === 'OVERDUE'), low = products.filter((p) => (stock.get(p.id)?.onHand ?? 0) <= p.reorderLevel);
    for (const r of rows) {
      if (!r.paidUntil || (r.feeStatus !== 'OVERDUE' && !(r.feeStatus === 'DUE_SOON' && r.daysLeft! <= 3))) continue;
      const late = r.feeStatus === 'OVERDUE', fee = r.packagePrice ? ` Fee: ${amount(r.packagePrice, r.currency)}.` : '';
      notes.push(toStudent(tenantId, r.studentId, { key: `fee:${r.enrollmentId}:${r.paidUntil}:${late ? 'late' : 'soon'}`, title: late ? 'Your class fee is due' : 'Your class fee is due soon', body: `${r.batchName} is paid until ${dayText(r.paidUntil)}. ${late ? 'Please pay the next fee.' : `The next fee is due on ${dayText(addDays(r.paidUntil, 1))}.`}${fee}`, href: '/student' }));
    }
    const names = (list: string[]) => list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    if (overdue.length) notes.push(...toStaff(tenantId, owners.get(tenantId)!, { key: `fees:${today}`, title: `${plural(overdue.length, 'fee')} overdue`, body: `${names(overdue.map((r) => r.studentName))}.`, href: '/billing/invoices?status=due' }));
    if (low.length) notes.push(...toStaff(tenantId, owners.get(tenantId)!, { key: `stock:${today}`, title: `${plural(low.length, 'product')} low in stock`, body: `${names(low.map((p) => p.name))}.`, href: '/inventory?tab=stock' }));
    const toCall = absent.students.filter((s) => s.state === 'CALL');
    for (const id of new Set([...owners.get(tenantId)!, ...toCall.flatMap((s) => s.teacherIds)])) {
      const list = owners.get(tenantId)!.includes(id) ? toCall : toCall.filter((s) => s.teacherIds.includes(id));
      if (list.length) notes.push(...toStaff(tenantId, [id], { key: `absent:${today}`, title: `${plural(list.length, 'student')} to call`, body: `Not coming to class: ${names(list.map((s) => `${s.name} (${s.missed} missed)`))}.`, href: '/follow-ups' }));
    }
  }
  return notes;
}
