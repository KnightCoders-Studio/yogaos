import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { BatchFeesService, localDay } from '../src/modules/classes/batch-fees.service.js';
import { LeaderboardService, previousMonth, rankByHours } from '../src/modules/classes/leaderboard.service.js';

/** Hours of each batch, the profile classmates see, and the discount for the first places, against the real database. */
describe('Batch leaderboard', () => {
  const stamp = `${Date.now()}`, zone = 'Asia/Kolkata', board = new LeaderboardService(new AuditService()), fees = new BatchFeesService(new AuditService());
  const thisMonth = localDay(new Date(), zone).slice(0, 7), lastMonth = previousMonth(thisMonth);
  let tenantId = '', ownerId = '', branchId = '', morning = '', evening = '', ytcBatch = '', sessionNo = 0;
  const id: Record<string, string> = {}, enrollment: Record<string, string> = {};
  const me = (name: string, academyJourney = 'student') => ({ tenantId, studentId: id[name]!, academyJourney, organization: { timezone: zone } });

  async function student(name: string, batchId?: string) {
    id[name] = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: name, mobilePhone: `+91${Object.keys(id).length}${stamp.slice(-9)}`, email: `${name.toLowerCase()}.${stamp}@example.test`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '9900000002' } })).id;
    if (batchId) enrollment[name] = (await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: id[name]!, status: 'ACTIVE' } })).id;
  }
  /** A one-hour class last month with the marks of its students. */
  async function held(batchId: string, marks: Record<string, 'PRESENT' | 'LATE' | 'ABSENT'>, over: { deliveryMode?: 'ONLINE' | 'HYBRID'; status?: 'CANCELLED'; at?: string; roomMinutes?: Record<string, number>; face?: string[] } = {}) {
    const start = new Date(over.at ?? `${lastMonth}-${String(3 + sessionNo++).padStart(2, '0')}T06:00:00+05:30`);
    const s = await prisma.classSessionInstance.create({ data: { tenantId, branchId, batchId, instructorId: ownerId, title: 'Class', sessionDate: start, startTimestamp: start, endTimestamp: new Date(start.getTime() + 3600_000), status: over.status ?? 'COMPLETED', deliveryMode: over.deliveryMode ?? 'OFFLINE' } });
    for (const [name, status] of Object.entries(marks)) await prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: s.id, studentId: id[name]!, status, source: over.face?.includes(name) ? 'FACE' : 'ROSTER' } });
    for (const [name, minutes] of Object.entries(over.roomMinutes ?? {})) await prisma.onlinePresence.create({ data: { tenantId, sessionInstanceId: s.id, identity: `enrolled-student-${id[name]}`, joinedAt: start, lastSeenAt: new Date(start.getTime() + minutes * 60_000), activeMs: minutes * 60_000 } });
  }

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Board ${stamp}`, slug: `board-${stamp}`, timezone: zone } })).id;
    ownerId = (await prisma.user.create({ data: { fullName: 'Owner', email: `board.${stamp}@example.test` } })).id;
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `bb-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000003', email: `bb.${stamp}@example.test` } })).id;
    const batch = async (name: string, category: 'PRACTICING' | 'YTTC' = 'PRACTICING') => (await prisma.classBatch.create({ data: { tenantId, branchId, name, category, status: 'PUBLISHED', startDate: new Date('2026-01-01'), batchModelVersion: 2 } })).id;
    morning = await batch('Morning'); evening = await batch('Evening'); ytcBatch = await batch('YTTC group', 'YTTC');
    for (const n of ['Asha', 'Bela', 'Chitra', 'Dev']) await student(n, morning);
    await student('Esha', evening);
    await held(morning, { Asha: 'PRESENT', Bela: 'PRESENT', Chitra: 'ABSENT', Dev: 'PRESENT' });
    await held(morning, { Asha: 'PRESENT', Bela: 'LATE', Dev: 'ABSENT' });
    // Online: 30 minutes in the room count as 30. A face seen in the studio counts for the whole class.
    await held(morning, { Asha: 'PRESENT', Bela: 'PRESENT' }, { deliveryMode: 'HYBRID', roomMinutes: { Asha: 30, Bela: 5 }, face: ['Bela'] });
    await held(morning, { Dev: 'PRESENT' }, { status: 'CANCELLED' });
    await held(evening, { Esha: 'PRESENT' });
    // 00:30 in India on the 1st is still the previous month in UTC.
    await held(morning, { Dev: 'PRESENT' }, { at: `${thisMonth}-01T00:30:00+05:30` });
  });

  afterAll(async () => {
    const where = { where: { tenantId } };
    await prisma.leaderboardPrize.deleteMany(where); await prisma.auditLog.deleteMany(where); await prisma.paymentTransaction.deleteMany(where);
    await prisma.courseLessonProgress.deleteMany(where); await prisma.courseLesson.deleteMany(where); await prisma.instituteEnrollment.deleteMany(where); await prisma.instituteCourse.deleteMany(where); await prisma.instituteCourseCategory.deleteMany(where);
    await prisma.sessionAttendance.deleteMany(where); await prisma.classSessionInstance.deleteMany(where); await prisma.batchEnrollment.deleteMany(where); await prisma.batchPricingPackage.deleteMany(where);
    await prisma.classBatch.deleteMany(where); await prisma.student.deleteMany(where); await prisma.branch.deleteMany(where);
    await prisma.organization.deleteMany({ where: { id: tenantId } }); await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('shares a place only when hours and late arrivals are equal', () => {
    const r = rankByHours([{ name: 'c', minutes: 60, late: 0 }, { name: 'a', minutes: 120, late: 1 }, { name: 'b', minutes: 60, late: 0 }, { name: 'd', minutes: 0, late: 0 }, { name: 'e', minutes: 120, late: 0 }]);
    expect(r.map((x) => [x.name, x.rank])).toEqual([['e', 1], ['a', 2], ['b', 3], ['c', 3], ['d', null]]);
  });

  it('ranks the students of my own batch by the hours they attended', async () => {
    const { boards, thisMonth: now } = await board.forStudent(me('Chitra'), lastMonth);
    expect(now).toBe(thisMonth);
    expect(boards.map((b) => b.batchName)).toEqual(['Morning']);
    expect(boards[0]!.entries.map((e) => [e.name, e.rank, e.minutes, e.classes, e.isMe])).toEqual([['Bela', 1, 180, 3, false], ['Asha', 2, 150, 3, false], ['Dev', 3, 60, 1, false], ['Chitra', null, 0, 0, true]]);
    // A class just after midnight on the 1st belongs to the new month.
    expect((await board.forStudent(me('Chitra'))).boards[0]!.entries.filter((e) => e.rank).map((e) => [e.name, e.minutes])).toEqual([['Dev', 60]]);
    await expect(board.forStudent(me('Chitra'), '2999-01')).rejects.toThrow(/this month or an earlier/);
    await expect(board.forStudent(me('Chitra'), 'x')).rejects.toThrow(/this month or an earlier/);
  });

  it('shows a classmate without contact details, and nobody outside the batch', async () => {
    const p = await board.classmate(me('Asha'), id.Bela!);
    expect(p).toMatchObject({ name: 'Bela', training: false, attendance: { present: 2, late: 1, absent: 0, percent: 100, minutes: 180 } });
    expect(p.places.map((x) => x.batchName)).toEqual(['Morning']);
    expect(JSON.stringify(p)).not.toMatch(/@example|\+91|9900000002/);
    await expect(board.classmate(me('Asha'), id.Esha!)).rejects.toThrow(/not in your batch/);
    await prisma.batchEnrollment.update({ where: { id: enrollment.Dev! }, data: { status: 'CANCELLED' } });
    await expect(board.classmate(me('Asha'), id.Dev!)).rejects.toThrow(/not in your batch/);
    await expect(board.classmate(me('Dev'), id.Asha!)).rejects.toThrow(/not in your batch/);
    await prisma.batchEnrollment.update({ where: { id: enrollment.Dev! }, data: { status: 'ACTIVE' } });
  });

  it('shows my own attendance', async () => {
    const a = await board.attendance(me('Dev'));
    expect(a).toMatchObject({ present: 2, absent: 1, percent: 67, minutes: 120 });
    expect(a.recent[0]!.date).toBe(`${thisMonth}-01`);
  });

  it('gives the discount once the month is over, uses it on one fee, and never for a month before it was switched on', async () => {
    await board.setPrizes(tenantId, morning, { percents: [20, 10, 0] }, ownerId);
    expect(await board.awardPrizes(new Date(), tenantId)).toBe(0);
    expect((await board.forStaff(tenantId, morning, lastMonth)).percents).toEqual([]);
    expect((await board.forStaff(tenantId, morning, undefined)).percents).toEqual([20, 10, 0]);
    await expect(board.setPrizes(tenantId, morning, { percents: [120, 0, 0] }, ownerId)).rejects.toThrow();
    await expect(board.setPrizes(tenantId, ytcBatch, { percents: [10, 0, 0] }, ownerId)).rejects.toThrow(/paid once/);

    // As if it had been switched on before last month.
    await prisma.classBatch.update({ where: { id: morning }, data: { leaderboardClosedMonth: previousMonth(lastMonth) } });
    expect(await board.awardPrizes(new Date(`${thisMonth}-01T12:00:00+05:30`), tenantId)).toBe(0);
    const second = new Date(`${thisMonth}-02T01:00:00+05:30`);
    expect((await Promise.all([board.awardPrizes(second, tenantId), board.awardPrizes(second, tenantId)])).reduce((a, b) => a + b)).toBe(2);
    expect(await board.awardPrizes(second, tenantId)).toBe(0);
    expect((await board.forStaff(tenantId, morning, lastMonth)).percents).toEqual([20, 10, 0]);

    const plan = await prisma.batchPricingPackage.create({ data: { tenantId, batchId: morning, name: 'Monthly', intervalType: 'MONTHLY', durationDays: 30, price: 1500, effectivePrice: 1500 } });
    const row = (await fees.batchFees(tenantId, morning)).rows.find((r) => r.studentName === 'Bela')!;
    expect(row.prize).toMatchObject({ rank: 1, percent: 20, month: lastMonth });
    expect((await board.forStudent(me('Bela'))).boards[0]!.myPrize).toMatchObject({ percent: 20 });
    const pay = (name: string, key: string, prizeId: string | null) => fees.recordPayment(tenantId, enrollment[name]!, { pricingPackageId: plan.id, paymentMode: 'CASH', prizeId, idempotencyKey: `${key}-${stamp}` }, ownerId);
    // Somebody else's discount is refused.
    await expect(pay('Asha', 'other', row.prize!.id)).rejects.toThrow(/already used/);
    const paid = await pay('Bela', 'first', row.prize!.id);
    expect(paid.payment.amount).toBe(1200);
    expect(paid.payment.notes).toContain('20% leaderboard discount');
    expect(paid.fee.prize).toBeNull();
    expect((await pay('Bela', 'first', row.prize!.id)).payment.id).toBe(paid.payment.id);
    await expect(pay('Bela', 'again', row.prize!.id)).rejects.toThrow(/already used/);
    expect((await pay('Bela', 'plain', null)).payment.amount).toBe(1500);
    expect(await prisma.paymentTransaction.count({ where: { tenantId } })).toBe(2);
  });

  it('ranks YTTC trainees by the course classes a teacher marked', async () => {
    await student('Tara'); await student('Uma');
    const category = await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'T' } as any });
    const course = await prisma.instituteCourse.create({ data: { tenantId, name: '200h', categoryId: category.id, kind: 'YTTC', hours: 200, durationDays: 30, feeMinor: 0, capacity: 10, syllabus: 's', requiredAttendance: 75, passPercent: 50, status: 'OPEN' } });
    const lessons = await Promise.all([90, 60].map((minutes, i) => prisma.courseLesson.create({ data: { tenantId, courseId: course.id, dayNumber: i + 1, kind: 'THEORY', title: `L${i}`, minutes } })));
    for (const [name, marks] of [['Tara', ['PRESENT', 'ABSENT']], ['Uma', ['PRESENT', 'PRESENT']]] as const) {
      const e = await prisma.instituteEnrollment.create({ data: { tenantId, courseId: course.id, studentId: id[name]!, batchId: ytcBatch, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } });
      for (const [i, attendance] of marks.entries()) await prisma.courseLessonProgress.create({ data: { tenantId, lessonId: lessons[i]!.id, enrollmentId: e.id, attendance, attendedOn: `${lastMonth}-0${i + 1}`, verifiedMinutes: attendance === 'PRESENT' ? lessons[i]!.minutes : 0 } });
    }
    const [b] = (await board.forStudent(me('Tara', 'training'), lastMonth)).boards;
    expect(b).toMatchObject({ batchName: 'YTTC group', training: true, percents: [], myPrize: null });
    expect(b!.entries.map((e) => [e.name, e.rank, e.minutes])).toEqual([['Uma', 1, 150], ['Tara', 2, 90]]);
    expect(await board.classmate(me('Tara', 'training'), id.Uma!)).toMatchObject({ training: true, streak: { best: 2 }, attendance: { percent: 100, minutes: 150 } });
    expect((await board.attendance(me('Tara', 'training'))).percent).toBe(60);
    expect((await board.forStaff(tenantId, ytcBatch, lastMonth)).entries).toHaveLength(2);
  });
});
