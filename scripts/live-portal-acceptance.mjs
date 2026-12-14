import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import database from '../packages/database/dist/index.js';
import scheduleModule from '../apps/api/dist/modules/classes/class-schedule-maintenance.service.js';
import batchModule from '../apps/api/dist/modules/classes/batches.service.js';
import conflictModule from '../apps/api/dist/modules/classes/conflict-validation.service.js';
import auditModule from '../apps/api/dist/common/services/audit.service.js';

const { prisma } = database;
const databaseUrl = new URL(process.env.DATABASE_URL ?? 'invalid:');
assert.equal(databaseUrl.hostname, '127.0.0.1', 'Use a loopback acceptance database');
assert.equal(databaseUrl.pathname, '/yogaos_acceptance', 'Use the disposable yogaos_acceptance database');
const port = Number(process.env.YOGAOS_ACCEPTANCE_PORT || 4000);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const api = `http://127.0.0.1:${port}/v1`;
const id = randomBytes(5).toString('hex');
const password = 'YogaOS acceptance test only 31!';
const email = role => `${role}-${id}@example.test`;
const inDays = days => new Date(Date.now() + days * 86400000).toISOString();
const dateAt = (days, hour) => {
  const date = new Date(inDays(days));
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

async function request(path, { method = 'GET', token, body, expected } = {}) {
  const res = await fetch(api + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  });
  const result = await res.json();
  if (expected) {
    assert.ok([expected].flat().includes(res.status), `${method} ${path}: expected ${expected}, got ${res.status} ${result.error?.message ?? ''}`);
  } else {
    assert.ok(res.ok, `${method} ${path}: ${res.status} ${result.error?.message ?? ''}`);
  }
  return result.data;
}

const register = role => request('/auth/register', {
  method: 'POST',
  body: { email: email(role), password, fullName: `Acceptance ${role}`, portal: role === 'owner' ? 'MANAGEMENT' : 'ACADEMY',
    ...(role === 'owner' ? {} : { academyJourney: role }) },
});
const lookup = (path, token, expected) => request(path, { token, expected });
const post = (path, token, body, expected) => request(path, { method: 'POST', token, body, expected });
const patch = (path, token, body) => request(path, { method: 'PATCH', token, body });

let browser;
try {
  const [owner, student, training, careers] = await Promise.all(['owner', 'student', 'training', 'careers'].map(register));
  const org = await post('/organizations', owner.token, { name: `Acceptance Yoga ${id}`, slug: `acceptance-${id}` });
  assert.ok(await prisma.organization.findUnique({ where: { id: org.id } }), 'API must use the acceptance database');
  const tenantId = org.id;
  const branch = await prisma.branch.create({ data: { tenantId, name: 'Main studio', slug: 'main', city: 'Pune',
    state: 'Maharashtra', stateCode: '27', streetAddress: 'Acceptance test', postalCode: '411001', phone: '0000000000', email: email('owner') } });
  const room = await prisma.room.create({ data: { tenantId, branchId: branch.id, name: 'Practice Room', maxMatCapacity: 10 } });
  const secondRoom = await prisma.room.create({ data: { tenantId, branchId: branch.id, name: 'Second Room', maxMatCapacity: 10 } });
  const classType = await post('/classes/types', owner.token, { name: 'Hatha Practice', category: 'Hatha' });
  await lookup('/management/admissions', student.token, 403);
  await lookup('/academy/admissions/mine', owner.token, 403);
  await post('/auth/login', null, { email: email('student'), password, portal: 'ACADEMY', academyJourney: 'training' }, [401, 403]);
  await post('/auth/login', null, { email: email('careers'), password, portal: 'MANAGEMENT' }, [401, 403]);
  assert.deepEqual(await lookup('/academy/admissions/memberships', student.token), { memberships: [], pending: [] });
  console.log('PASS: Academy and Management audiences, three account types, new student empty state');

  const batchData = { classTypeId: classType.id, branchId: branch.id, roomId: room.id, instructorId: owner.user.id,
    startDate: dateAt(1, 0).toISOString(), capacity: 6, daysOfWeek: [1, 2, 3, 4, 5, 6] };
  const batch = await post('/classes/batches', owner.token, { ...batchData, name: 'Monthly Hatha', startTime: '08:00', endTime: '09:00' });
  const trainingBatch = await post('/classes/batches', owner.token, { ...batchData, name: 'YTTC Practice', startTime: '10:00', endTime: '11:00' });
  await post('/classes/batches', owner.token, { ...batchData, roomId: secondRoom.id,
    name: 'Overlapping Teacher', startTime: '08:30', endTime: '09:30' }, 409);
  assert.equal(await prisma.classBatch.count({ where: { tenantId, name: 'Overlapping Teacher' } }), 0);
  const teacherChangeBatch = await post('/classes/batches', owner.token, { ...batchData, roomId: secondRoom.id,
    name: 'Teacher Change', startTime: '06:00', endTime: '07:00' });
  console.log('PASS: overlapping weekly teacher assignment rejected before batch creation');
  const category = await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training', description: 'Test fixture' } });
  const course = await prisma.instituteCourse.create({ data: { tenantId, categoryId: category.id, name: 'Acceptance 200-hour YTTC',
    kind: 'YTTC', hours: 200, durationDays: 30, feeMinor: 0, capacity: 6, syllabus: 'Test syllabus',
    requiredAttendance: 80, passPercent: 70, status: 'OPEN' } });
  const offering = await post('/management/admissions/offerings', owner.token, {
    courseId: course.id, batchId: trainingBatch.id, opensAt: inDays(-1), closesAt: inDays(8), status: 'PUBLISHED',
  });
  const phoneData = suffix => ({ phone: `91${id.replace(/\D/g, '0').slice(0, 7)}${suffix}`,
    emergencyName: 'Test guardian', emergencyPhone: '919999990101', emergencyRelation: 'Relative' });
  const applicationData = { ...phoneData('001'), fullName: 'Acceptance trainee', experience: 'Beginner' };
  await post(`/academy/admissions/course/${offering.id}`, student.token, applicationData, 403);
  const admission = await post(`/academy/admissions/course/${offering.id}`, training.token, applicationData);
  await patch(`/management/admissions/course/${admission.id}`, owner.token, { action: 'APPROVE' });
  await patch(`/management/admissions/course/${admission.id}`, owner.token, { action: 'CONFIRM' });
  const trainingAccess = await post(`/academy/admissions/course/${admission.id}/portal`, training.token);
  const trainingDashboard = await lookup('/public/student-portal/dashboard', trainingAccess.token);
  assert.ok(trainingDashboard.availableSessions.length);
  assert.ok(trainingDashboard.availableSessions.every(s => s.batchId === trainingBatch.id));
  assert.equal(trainingDashboard.availablePlans.length, 0);
  console.log('PASS: YTTC application, approval, enrollment and training-only timetable');

  const trainingEnrollment = await prisma.instituteEnrollment.findFirstOrThrow({ where: { tenantId, batchId: trainingBatch.id, studentId: (await prisma.courseApplication.findUniqueOrThrow({ where: { id: admission.id } })).studentId } });
  await request(`/institute/yttc/progress/${trainingEnrollment.id}/sync`, { method: 'POST', token: owner.token, body: {}, expected: 400 });
  await prisma.instituteEnrollment.update({ where: { id: trainingEnrollment.id }, data: { createdAt: inDays(-3) } });
  const trainingSession = await prisma.classSessionInstance.findFirstOrThrow({ where: { batchId: trainingBatch.id }, orderBy: { startTimestamp: 'asc' } });
  await prisma.classSessionInstance.update({ where: { id: trainingSession.id }, data: { status: 'COMPLETED', startTimestamp: dateAt(-1, 2), endTimestamp: dateAt(-1, 3) } });
  const trainingBooking = await prisma.booking.create({ data: { tenantId, sessionInstanceId: trainingSession.id, studentId: trainingEnrollment.studentId, status: 'ATTENDED' } });
  await prisma.attendanceRecord.create({ data: { tenantId, bookingId: trainingBooking.id, checkedInByUserId: owner.user.id, attendedMinutes: 60, completionStatus: 'COMPLETED' } });
  const [classProgress] = (await lookup('/institute/yttc/progress', owner.token)).filter(row => row.enrollmentId === trainingEnrollment.id);
  assert.equal(classProgress.classMinutes, 60);
  assert.equal(classProgress.classAttendance, 100);
  assert.ok(classProgress.pending.includes('theory exam'));
  const syncedProgress = await post(`/institute/yttc/progress/${trainingEnrollment.id}/sync`, owner.token, {});
  assert.equal(syncedProgress.trainingMinutes, 60);
  assert.equal(syncedProgress.attendancePercent, 100);
  await request(`/institute/yttc/progress/${trainingEnrollment.id}/sync`, { method: 'POST', token: owner.token, body: {}, expected: 400 });
  console.log('PASS: YTTC class evidence, progress sync and certificate requirements');

  const plan = await post('/memberships/plans', owner.token, { name: 'Acceptance Monthly Hatha',
    planType: 'COURSE_PACKAGE', price: 900, validityDays: 30, batchId: batch.id,
    isMultiBranchValid: false, autoEnrollClasses: true });
  const access = await post(`/academy/admissions/plan/${plan.id}/start`, student.token, phoneData('002'));
  const buy = { membershipPlanId: plan.id, payNow: false };
  await Promise.all([0, 1].map(() => post('/public/student-portal/buy-plan', access.token, buy, [200, 409, 400])));
  const pending = await lookup('/academy/admissions/memberships', student.token);
  assert.equal(pending.pending.length, 1);
  const invoice = pending.pending[0];
  const payment = { studentId: invoice.studentId, invoiceId: invoice.id, paymentMode: 'CASH' };
  await post('/billing/payments', owner.token, { ...payment, amount: 300 });
  const partial = await lookup('/academy/admissions/memberships', student.token);
  assert.equal(partial.memberships.length, 0);
  assert.equal(partial.pending[0].balanceDue, 600);
  await patch(`/memberships/plans/${plan.id}`, owner.token, { price: 1200, validityDays: 7, autoEnrollClasses: false });
  const receipt = await post('/billing/payments', owner.token, { ...payment, amount: 600 });
  assert.ok(receipt.receiptNumber);
  const history = await lookup('/academy/admissions/memberships', student.token);
  assert.equal(history.pending.length, 0);
  const [membership] = history.memberships;
  assert.equal(membership.status, 'ACTIVE');
  assert.equal(membership.price, 900);
  assert.equal(Date.parse(membership.expiryDate) - Date.parse(membership.startDate), 30 * 86400000);
  assert.equal(membership.batch, batch.name);
  assert.ok(membership.sessions.some(s => s.booked));
  assert.equal(membership.remainingCredits, null);
  assert.equal(await prisma.membershipCreditLedger.count({ where: { studentMembershipId: membership.id } }), 0);
  await post('/public/student-portal/buy-plan', access.token, buy, 400);
  console.log('PASS: one invoice under concurrent checkout, partial payment, receipt, quoted validity and price, no credits');

  const existingSession = await prisma.classSessionInstance.findFirstOrThrow({ where: { batchId: batch.id }, orderBy: { startTimestamp: 'asc' } });
  const futureBooking = await prisma.booking.findFirstOrThrow({ where: { sessionInstanceId: existingSession.id, studentMembershipId: membership.id } });
  await post(`/bookings/${futureBooking.id}/attendance`, owner.token, {status:'NO_SHOW'}, 400);
  await post(`/bookings/${futureBooking.id}/attendance`, owner.token, {status:'ATTENDED', checkInMethod:'MANUAL_OVERRIDE', notes:'Future class'}, 400);
  const later = new Date(existingSession.startTimestamp.getTime() + 2 * 3600000);
  await patch(`/classes/sessions/${existingSession.id}`, owner.token, {
    startTimestamp: later.toISOString(), endTimestamp: new Date(later.getTime() + 3600000).toISOString(),
  }).catch(async error => {
    // The training class shares the room. Move the practice earlier if there is a valid conflict.
    if (!String(error).includes('conflict')) throw error;
    const earlier = new Date(existingSession.startTimestamp.getTime() - 3600000);
    await patch(`/classes/sessions/${existingSession.id}`, owner.token, {
      startTimestamp: earlier.toISOString(), endTimestamp: existingSession.startTimestamp.toISOString(),
    });
  });
  const publisher = new scheduleModule.ClassScheduleMaintenance(new batchModule.BatchesService(
    new conflictModule.ConflictValidationService(), new auditModule.AuditService(),
  ));
  const forgotten = await prisma.classSessionInstance.findFirstOrThrow({ where: { batchId: batch.id, id: { not: existingSession.id } }, orderBy: { startTimestamp: 'asc' } });
  await post(`/bookings/roster/${existingSession.id}/mark-missed`, owner.token, undefined, 400);
  await post(`/memberships/student-memberships/${membership.id}/freeze`, owner.token, { freezeReason: 'Acceptance pause' });
  assert.equal(await prisma.booking.count({ where: { studentMembershipId: membership.id, status: 'BOOKED' } }), 0);
  await post(`/memberships/student-memberships/${membership.id}/unfreeze`, owner.token);
  assert.ok(await prisma.booking.count({ where: { studentMembershipId: membership.id, status: 'BOOKED' } }));
  // Simulate a missing published occurrence in the disposable test tenant.
  await prisma.booking.deleteMany({ where: { tenantId, sessionInstanceId: forgotten.id } });
  await prisma.classSessionInstance.delete({ where: { id: forgotten.id } });
  await Promise.all([publisher.publishUpcomingSessions(), publisher.publishUpcomingSessions()]);
  const recovered = await prisma.classSessionInstance.findMany({ where: { batchId: batch.id, recurrenceDate: forgotten.recurrenceDate }, include: { bookings: true } });
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].bookings.length, 1);
  assert.equal(recovered[0].bookings[0].isPassCreditDeducted, false);
  const finished = await prisma.classSessionInstance.update({
    where: { id: existingSession.id },
    data: { sessionDate: dateAt(-3, 0), startTimestamp: dateAt(-3, 3), endTimestamp: dateAt(-3, 4) },
  });
  const checkIns = await prisma.booking.findMany({
    where: { studentMembershipId: membership.id, status: 'BOOKED', sessionInstanceId: { not: finished.id } },
    orderBy: { session: { startTimestamp: 'asc' } }, take: 2,
  });
  assert.equal(checkIns.length, 2);
  for (const [index, booking] of checkIns.entries()) {
    const day = index - 2;
    await prisma.classSessionInstance.update({ where: { id: booking.sessionInstanceId },
      data: { sessionDate: dateAt(day, 0), startTimestamp: dateAt(day, 3), endTimestamp: dateAt(day, 4) } });
    await post(`/bookings/${booking.id}/attendance`, owner.token, { status: 'ATTENDED', checkInMethod: 'FRONT_DESK_ROSTER' }, 400);
    await post(`/bookings/${booking.id}/attendance`, owner.token, {
      status: 'ATTENDED', checkInMethod: 'MANUAL_OVERRIDE', notes: 'Verified full class on the test studio register',
    });
  }
  await publisher.finalizeNoShows();
  const dashboard = await lookup('/public/student-portal/dashboard', access.token);
  assert.ok(dashboard.missedBookings.some(b => b.sessionInstanceId === finished.id));
  assert.equal(dashboard.tracking.missedCount, 1);
  assert.equal(dashboard.tracking.attendedCount, 2);
  assert.equal(dashboard.tracking.currentStreak, 2);
  assert.equal(dashboard.attemptedBookings.reduce((minutes, booking) => minutes + booking.attendedMinutes, 0), 120);
  console.log('PASS: recurring publication under concurrency, auto-booking, freeze/unfreeze, absences and attendance streak');

  const vacancyBody = { title: 'Acceptance yoga instructor', description: 'Teach scheduled group practice.',
    branchId: branch.id, employmentType: 'PART_TIME', status: 'PUBLISHED', applicationDeadline: inDays(7) };
  const vacancy = await post('/management/admissions/vacancies', owner.token, vacancyBody);
  assert.ok((await request('/public/admissions/careers')).some(org => org.vacancies.some(v => v.id === vacancy.id)));
  const careerCatalog = await lookup('/academy/admissions/discover', careers.token);
  assert.ok(careerCatalog.every(org => org.courses.length === 0 && org.plans.length === 0));
  await lookup('/academy/admissions/memberships', careers.token, 403);
  const application = await post(`/academy/admissions/teacher/${vacancy.id}`, careers.token,
    { experience: 'Five years teaching', qualifications: 'Test qualification', availability: 'Mornings' });
  await patch(`/management/admissions/teacher/${application.id}`, owner.token, { action: 'SHORTLISTED' });
  await patch(`/management/admissions/teacher/${application.id}`, owner.token, { action: 'INTERVIEW_SCHEDULED', interviewAt: inDays(1) });
  assert.ok((await lookup('/academy/admissions/mine', careers.token)).teachers[0].interviewAt);
  await patch(`/management/admissions/teacher/${application.id}`, owner.token, { action: 'APPROVED' });
  const instructor = await post('/auth/login', null, { email: email('careers'), password, portal: 'MANAGEMENT' });
  assert.equal(instructor.memberships[0].role, 'INSTRUCTOR');
  assert.equal(instructor.memberships[0].allBranches, false);
  const forgottenTeacherSession = await prisma.classSessionInstance.findFirstOrThrow({ where: { batchId: teacherChangeBatch.id }, orderBy: { startTimestamp: 'asc' } });
  await prisma.classSessionInstance.delete({ where: { id: forgottenTeacherSession.id } });
  await patch(`/classes/batches/${teacherChangeBatch.id}`, owner.token, { instructorId: instructor.user.id });
  const changedTeacherSessions = await prisma.classSessionInstance.findMany({ where: { batchId: teacherChangeBatch.id, status: 'SCHEDULED' } });
  assert.ok(changedTeacherSessions.length > 0);
  assert.ok(changedTeacherSessions.every(session => session.instructorId === instructor.user.id));
  assert.equal(changedTeacherSessions.filter(session => session.recurrenceDate?.getTime() === forgottenTeacherSession.recurrenceDate?.getTime()).length, 1);
  await post('/classes/batches', owner.token, { ...batchData, roomId: secondRoom.id,
    instructorId: instructor.user.id, name: 'Instructor Eight', startTime: '08:00', endTime: '09:00' });
  await request(`/classes/batches/${batch.id}`, { method: 'PATCH', token: owner.token,
    body: { instructorId: instructor.user.id }, expected: 409 });
  assert.equal((await prisma.classBatch.findUniqueOrThrow({ where: { id: batch.id } })).instructorId, owner.user.id);
  console.log('PASS: teacher change publishes missing classes and rejects conflicting reassignment');
  await lookup('/billing/payments', instructor.token, 403);
  await lookup(`/bookings/roster/${existingSession.id}`, instructor.token, 403);
  await patch(`/management/admissions/vacancies/${vacancy.id}`, owner.token, { status: 'CLOSED' });
  assert.ok((await request('/public/admissions/careers')).every(org => org.vacancies.every(v => v.id !== vacancy.id)));
  console.log('PASS: vacancy publication, shortlist, interview, hiring and branch-scoped instructor access');

  const baseCategories = await lookup('/institute/inventory/categories', owner.token);
  assert.ok(baseCategories.some(category => category.code === 'MATS' && category.name === 'Yoga mats'));
  const customCategory = await post('/institute/inventory/categories', owner.token, { name: 'Yoga props', status: 'ACTIVE', sortOrder: 15 });
  assert.equal(customCategory.code, 'YOGA_PROPS');
  const renamedCategory = await patch(`/institute/inventory/categories/${customCategory.id}`, owner.token, { name: 'Practice props', status: 'ACTIVE', sortOrder: 15 });
  assert.equal(renamedCategory.code, 'YOGA_PROPS');
  await post('/institute/products', owner.token, { name: 'Unknown category item', category: 'UNKNOWN', priceMinor: 10000, reorderLevel: 1, status: 'ACTIVE' }, 400);
  const customProduct = await post('/institute/products', owner.token, { name: 'Practice prop', category: customCategory.code, priceMinor: 35000, reorderLevel: 1, status: 'ACTIVE' });
  await patch(`/institute/inventory/categories/${customCategory.id}`, owner.token, { name: 'Practice props', status: 'INACTIVE', sortOrder: 15 });
  await post('/institute/products', owner.token, { name: 'Another prop', category: customCategory.code, priceMinor: 35000, reorderLevel: 1, status: 'ACTIVE' }, 400);
  await patch(`/institute/products/${customProduct.id}`, owner.token, { priceMinor: 36000 });
  assert.equal((await lookup('/institute/inventory/categories', owner.token)).find(category => category.id === customCategory.id).productCount, 1);
  console.log('PASS: seeded category master, stable code on rename, dropdown membership rules and inactive category protection');
  const productInput = { name: 'Acceptance yoga mat', category: 'MATS', priceMinor: 125000,
    reorderLevel: 2, status: 'ACTIVE' };
  const [mat, secondMat] = await Promise.all([
    post('/institute/products', owner.token, productInput),
    post('/institute/products', owner.token, { ...productInput, name: 'Acceptance spare mat' }),
  ]);
  assert.match(mat.sku, /^YOS-[0-9A-F]{12}$/);
  assert.notEqual(mat.sku, secondMat.sku);
  await post('/institute/products', owner.token, { ...productInput, sku: 'MANUAL-001' }, 400);
  await request(`/institute/products/${mat.id}`, { method: 'PATCH', token: owner.token,
    body: { sku: 'EDITED-001' }, expected: 400 });
  const stockRow = async () => (await lookup('/institute/inventory/summary', owner.token)).find(row => row.id === mat.id);
  assert.equal((await stockRow()).lowStock, true);
  await post('/institute/stock', owner.token, { productId: mat.id, kind: 'IN', quantity: 5, reason: 'Opening stock' });
  assert.equal((await stockRow()).onHand, 5);
  await post('/institute/stock', owner.token, { productId: mat.id, kind: 'OUT', quantity: 2, reason: 'Studio use' });
  assert.equal((await stockRow()).onHand, 3);
  const sale = await post('/institute/orders', owner.token, { productId: mat.id, studentId: null,
    quantity: 2, paymentMode: 'CASH', reference: 'acceptance-test' });
  assert.equal(sale.totalMinor, 250000);
  assert.equal((await stockRow()).onHand, 1);
  assert.equal((await stockRow()).lowStock, true);
  assert.equal((await stockRow()).soldUnits, 2);
  assert.equal((await stockRow()).ordersCount, 1);
  assert.equal((await stockRow()).revenueMinor, 250000);
  const inventoryHistory = await lookup(`/institute/inventory/product/${mat.id}`, owner.token);
  assert.equal(inventoryHistory.onHand, 1);
  assert.equal(inventoryHistory.movementCount, 3);
  assert.equal(inventoryHistory.saleCount, 1);
  assert.equal(inventoryHistory.sales[0].customerName, 'Walk-in customer');
  assert.ok(inventoryHistory.movements.some(row => row.reason.includes(sale.id)));
  assert.equal((await lookup('/institute/orders', owner.token)).find(row => row.id === sale.id).customerName, 'Walk-in customer');
  const bulk = await post('/institute/inventory/bulk', owner.token, { type: 'PRODUCTS', rows: [
    { name: 'Bulk block', category: 'BLOCKS', priceMinor: 49900, reorderLevel: 3, status: 'ACTIVE', openingStock: 12 },
    { name: 'Bulk belt', category: 'BELTS', priceMinor: 29900, reorderLevel: 2, status: 'ACTIVE', openingStock: 5 },
  ] });
  assert.equal(bulk.imported, 2);
  await post('/institute/inventory/bulk', owner.token, { type: 'PRODUCTS', rows: [
    { name: 'Inactive category import', category: customCategory.code, priceMinor: 1000, reorderLevel: 0, status: 'ACTIVE', openingStock: 1 },
  ] }, 400);
  const bulkBlock = (await lookup('/institute/inventory/summary', owner.token)).find(row => row.name === 'Bulk block');
  assert.match(bulkBlock.sku, /^YOS-[0-9A-F]{12}$/);
  assert.equal(bulkBlock.onHand, 12);
  await post('/institute/inventory/bulk', owner.token, { type: 'STOCK', rows: [
    { sku: bulkBlock.sku, kind: 'IN', quantity: 3, reason: 'Supplier receipt' },
    { sku: bulkBlock.sku, kind: 'OUT', quantity: 2, reason: 'Damaged' },
  ] });
  assert.equal((await lookup(`/institute/inventory/product/${bulkBlock.id}`, owner.token)).onHand, 13);
  await post('/institute/inventory/bulk', owner.token, { type: 'STOCK', rows: [
    { sku: bulkBlock.sku, kind: 'IN', quantity: 1, reason: 'Should roll back' },
    { sku: 'UNKNOWN-SKU', kind: 'IN', quantity: 1, reason: 'Invalid' },
  ] }, 400);
  assert.equal((await lookup(`/institute/inventory/product/${bulkBlock.id}`, owner.token)).onHand, 13);
  await request(`/institute/orders/${sale.id}`, { method: 'DELETE', token: owner.token, expected: 400 });
  await request(`/institute/products/${mat.id}`, { method: 'DELETE', token: owner.token, expected: 400 });
  await post('/institute/orders', owner.token, { productId: mat.id, studentId: null,
    quantity: 2, paymentMode: 'CASH', reference: 'blocked' }, 400);
  assert.equal((await prisma.instituteProduct.findUniqueOrThrow({ where: { id: mat.id } })).sku, mat.sku);
  console.log('PASS: inventory history, sales metrics, atomic bulk import, protected ledger and oversell prevention');

  const playwright = process.env.YOGAOS_PLAYWRIGHT_ENTRY;
  if (playwright) {
    const { chromium } = await import(pathToFileURL(playwright).href);
    browser = await chromium.launch({ channel: process.env.YOGAOS_BROWSER_CHANNEL || 'msedge', headless: true });
    async function newContext(width = 390) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      if (port !== 4000) {
        await context.route(/^http:\/\/(localhost|127\.0\.0\.1):4000\/v1\//, route => {
          const url = new URL(route.request().url());
          url.hostname = '127.0.0.1';
          url.port = String(port);
          return route.continue({ url: url.href });
        });
      }
      return context;
    }
    async function academyLogin(page, journey) {
      await page.goto(`http://localhost:3000/login?mode=${journey}`);
      await page.locator('input[type=email]').fill(email(journey));
      await page.locator('input[type=password]').fill(password);
      await page.locator('button[type=submit]').click();
    }
    const academy = await newContext();
    const page = await academy.newPage();
    await academyLogin(page, 'student');
    await page.getByRole('heading', { name: 'Student dashboard', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Weekly class schedule', exact: true }).waitFor();
    await page.locator('#weekly-schedule article').first().waitFor();
    assert.equal(await page.locator('#weekly-schedule').count(), 1);
    await page.getByText('Days missed', { exact: true }).first().waitFor();
    await page.locator('#rewards').getByText('2 days', {exact:true}).waitFor();
    await page.locator('#rewards').getByText('Unlocked', {exact:true}).first().waitFor();
    await page.getByRole('button', {name:'Fees & receipts',exact:true}).click();
    await page.getByText(receipt.receiptNumber, {exact:false}).first().waitFor();
    await page.goto('http://localhost:3000/portal?section=history');
    await page.getByRole('button', {name:'Attended (2)'}).click();
    await page.getByRole('button', {name:'Missed (1)'}).click();
    await page.getByText('Hatha Practice', {exact:false}).first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.goto('http://localhost:3000/careers');
    await page.waitForURL('**/student');

    const traineePage = await (await newContext()).newPage();
    await academyLogin(traineePage, 'training');
    await traineePage.getByRole('heading', { name: 'Training dashboard', exact: true }).waitFor();
    await traineePage.getByRole('heading', { name: 'My class bookings', exact: true }).waitFor();
    assert.equal(await traineePage.locator('#my-memberships').count(), 0);

    const careerPage = await (await newContext()).newPage();
    await academyLogin(careerPage, 'careers');
    await careerPage.getByRole('heading', { name: 'My teaching applications' }).waitFor();
    await careerPage.getByRole('link', { name: 'Open staff sign-in' }).waitFor();
    assert.equal(await careerPage.locator('#my-memberships, #payment-history, #booked-week').count(), 0);

    await page.goto('http://localhost:3001/login');
    await page.locator('input[type=email]').fill(email('student'));
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('alert').waitFor();
    await page.locator('input[type=email]').fill(email('owner'));
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/dashboard');
    await page.goto('http://localhost:3001/classes/schedule');
    await page.getByRole('heading', { name: 'Studio Schedule & Calendar' }).waitFor();
    await page.getByText('Yoga classes, room assignments, and instructor rosters · Asia/Kolkata').waitFor();
    console.log('PASS: student mobile rewards, receipts, attendance, YTTC and Career separation, denied student staff login, owner schedule');

    const advanced = await prisma.instituteCourse.create({data: {
      tenantId, categoryId:category.id, name:'Advanced YTTC', kind:'YTTC', hours:300, durationDays:60,
      feeMinor:250027, capacity:6, syllabus:'Advanced methods', requiredAttendance:80, passPercent:70, status:'OPEN',
    }});
    const paidOffering = await post('/management/admissions/offerings',owner.token,{
      courseId:advanced.id,batchId:trainingBatch.id,opensAt:inDays(-1),closesAt:inDays(8),status:'PUBLISHED',
    });
    const paid = await post(`/academy/admissions/course/${paidOffering.id}`,training.token,applicationData);
    await page.setViewportSize({width:320,height:780});
    const fits = async () => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),page.url());
    await page.goto('http://localhost:3001/dashboard');
    await page.getByRole('link',{name:/Teacher hiring/}).click();
    await page.getByRole('heading',{name:'Teacher applications'}).waitFor();
    await fits();
    await page.goto('http://localhost:3001/yttc');
    const application = page.locator('#application-'+paid.id);
    await application.getByText('Approve application').click();
    await application.getByText('Generate fee invoice').click();
    await page.waitForURL('**/billing/invoices/*');
    const linked = await post(`/academy/admissions/course/${paid.id}/checkout`,training.token);
    assert.ok(page.url().endsWith(linked.id));
    await page.getByText('+ Record Payment').waitFor();
    await fits();
    await page.goto('http://localhost:3001/dashboard');
    await page.getByRole('link',{name:/Pending fees/}).click();
    await page.getByRole('searchbox').or(page.getByLabel('Search invoices')).first().fill(linked.invoiceNumber);
    await page.getByRole('link',{name:/Review & collect/}).first().click();
    await page.getByText('+ Record Payment').click();
    await page.getByLabel('Payment mode').selectOption('CASH');
    await fits();
    await page.getByRole('button',{name:'Record Payment',exact:true}).click();
    await page.getByText(/Payment recorded: Receipt/).waitFor();
    await page.getByText(/Review admission/).click();
    await application.getByText('Confirm & enroll').click();
    await application.getByText(/Trainee enrolled/).waitFor();
    await fits();
    const updated = await lookup('/academy/admissions/mine',training.token);
    assert.equal(updated.courses.find(a=>a.id===paid.id)?.status,'CONFIRMED');
    assert.equal(await prisma.paymentTransaction.count({where:{invoiceId:linked.id}}),1);
    console.log('PASS: mobile owner recruitment, paid YTTC review, single shared invoice, pending fees, receipt and confirmation');

    await page.goto('http://localhost:3001/dashboard');
    const day = finished.startTimestamp.toISOString().slice(0,10);
    await page.locator('#date-filter').fill(day);
    await page.getByRole('link',{name:'Open roster',exact:true}).first().click();
    await page.waitForURL('**/roster/'+finished.id);
    await page.getByText('Correct attendance',{exact:true}).click();
    await page.locator('textarea[name="reason"]').fill('Test register confirms attendance for the full class');
    await page.getByText('Save correction',{exact:true}).click();
    await page.getByText(/Full attendance saved/).waitFor();
    await fits();
    await page.goto('http://localhost:3000/student');
    await page.locator('#rewards').getByText('3 days',{exact:true}).waitFor();
    await page.locator('#rewards').getByText('2/5',{exact:true}).waitFor();
    await fits();
    console.log('PASS: mobile dashboard to past roster, correction with reason and updated student streak and badges');

    for (const role of ['ACCOUNTANT','RECEPTIONIST']) {
      const staff = await request('/auth/register', {method:'POST',body:{email:email(role),password,fullName:'Test '+role,portal:'MANAGEMENT'}});
      await prisma.organizationMember.create({data:{tenantId,userId:staff.user.id,role,allBranches:true}});
      const staffPage=await (await newContext(320)).newPage();
      await staffPage.goto('http://localhost:3001/login');
      await staffPage.locator('input[type=email]').fill(email(role));
      await staffPage.locator('input[type=password]').fill(password);
      await staffPage.getByRole('button',{name:'Sign in',exact:true}).click();
      if(role==='ACCOUNTANT'){
        await staffPage.waitForURL('**/billing/invoices');
        await staffPage.getByText('+ Create Tax Invoice').waitFor();
      } else {
        await staffPage.waitForURL('**/dashboard');
        await staffPage.getByRole('link',{name:/Pending fees/}).waitFor();
        assert.equal(await staffPage.getByRole('link',{name:/Teacher hiring/}).count(),0);
        await staffPage.getByRole('link',{name:/Course admissions/}).click();
        await staffPage.getByRole('heading',{name:'Admission applications'}).waitFor();
        assert.equal(await staffPage.getByText('Publish a course batch').count(),0);
      }
      await staffPage.close();
    }
    console.log('PASS: accountant invoice access and receptionist admission review without publishing or hiring controls');
  }
} finally {
  await browser?.close();
  await prisma.$disconnect();
}
