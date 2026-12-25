import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { Permissions } from '@yogaos/permissions';
import { leoServices } from './leo-services.js';
import { actionToolsFor, executeAction, prepareAction } from '../src/modules/assistant/actions.js';
import { SYSTEM_PROMPT, contextBlock, toolsForQuestion, unknownAmounts } from '../src/modules/assistant/chat.js';
import { addDays, buildAssistantCtx, todayInTz } from '../src/modules/assistant/context.js';
import { GUIDE_TOPICS, GUIDES } from '../src/modules/assistant/guide.js';
import { PAGES, openPageCommand, pageAllowed, pageAt } from '../src/modules/assistant/pages.js';
import { TOOLS, readToolsFor, runTool } from '../src/modules/assistant/tools.js';

const ALL_PERMISSIONS = Object.values(Permissions);

describe('Assistant Leo: YTTC, shop, fees and payments of the current flow', () => {
  const s = leoServices(), stamp = `${Date.now()}`, today = todayInTz('Asia/Kolkata');
  let tenantId = '', branchId = '', otherBranchId = '', courseId = '', yttcBatchId = '', regularBatchId = '', studentId = '', traineeId = '', enrollmentId = '';
  const ids: Record<string, string> = {};
  const user = (key: string, activeRole: string, over: object = {}) => ({ id: ids[key], fullName: key, portal: 'MANAGEMENT', activeTenantId: tenantId, activeRole, allBranches: true, allowedBranchIds: [], effectivePermissions: activeRole === 'OWNER' ? ALL_PERMISSIONS : [], ...over }) as any;
  const owner = () => user('owner', 'OWNER'), teacher = () => user('teacher', 'INSTRUCTOR', { effectivePermissions: ['institute:teach_assigned'] });
  const ask = async (u: any, tool: string, args: object = {}) => { const r = await runTool(await buildAssistantCtx(u), tool, args, s); if (!r.ok) throw new Error(r.content); return JSON.parse(r.content); };
  const prepare = async (u: any, tool: string, args: object) => { const r = await prepareAction(await buildAssistantCtx(u), tool, args, s); return { card: r.card, reply: JSON.parse(r.content.startsWith('{') ? r.content : JSON.stringify({ error: r.content })) }; };
  const confirm = async (u: any, id: string) => executeAction(await buildAssistantCtx(u), id, s);

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Leo Flow ${stamp}`, slug: `leo-flow-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    for (const [key, role] of [['owner', 'OWNER'], ['teacher', 'INSTRUCTOR'], ['desk', 'RECEPTIONIST']] as const) {
      ids[key] = (await prisma.user.create({ data: { email: `leoflow.${key}.${stamp}@example.test`, fullName: `Flow ${key}` } })).id;
      await prisma.organizationMember.create({ data: { tenantId, userId: ids[key]!, role, status: 'ACTIVE' } });
    }
    await prisma.instructorProfile.create({ data: { tenantId, userId: ids.teacher!, displayName: 'Flow teacher', payModel: 'PER_SESSION', perSessionRate: 500 } });
    const branch = async (name: string) => (await prisma.branch.create({ data: { tenantId, name, slug: `lf-${name}-${stamp}`.toLowerCase(), streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `lf${name}.${stamp}@example.test` } })).id;
    branchId = await branch('Main'); otherBranchId = await branch('Second');
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, kind: 'YTTC', name: 'YTTC 200', status: 'OPEN', hours: 2, durationDays: 1, capacity: 10, syllabus: 'S', requiredAttendance: 75, passPercent: 60, feeMinor: 2500000 } })).id;
    const batch = async (name: string, category: 'YTTC' | 'PRACTICING') => (await prisma.classBatch.create({ data: { tenantId, branchId, name, category, status: 'PUBLISHED', batchModelVersion: 2, instructorId: ids.teacher, startDate: new Date(`${today}T00:00:00Z`) } })).id;
    yttcBatchId = await batch('YTTC Jan', 'YTTC'); regularBatchId = await batch('Morning Hatha', 'PRACTICING');
    await prisma.batchPricingPackage.create({ data: { tenantId, batchId: regularBatchId, name: 'Monthly', intervalType: 'MONTHLY', durationDays: 30, price: 1500, effectivePrice: 1500 } });
    await prisma.courseOffering.create({ data: { tenantId, courseId, batchId: yttcBatchId, status: 'PUBLISHED', opensAt: new Date(), closesAt: new Date(Date.now() + 86400000) } });
    const student = async (fullName: string, prefix: string) => (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${prefix}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    studentId = await student('Asha Regular', '96'); traineeId = await student('Tara Trainee', '95');
    enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, batchId: yttcBatchId, studentId: traineeId, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } })).id;
    // Held once already, so today's class is dated today even when the test runs on a Sunday.
    const lesson = (await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber: 1, startTime: null, kind: 'THEORY', title: 'Anatomy basics', minutes: 60 } })).id;
    await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber: 1, startTime: null, kind: 'PRACTICAL', title: 'Asana lab', minutes: 60 } });
    await prisma.courseLessonProgress.create({ data: { tenantId, lessonId: lesson, enrollmentId, attendance: 'PRESENT', attendedOn: today, verifiedAt: new Date(), verifiedMinutes: 60 } });
    await prisma.instituteProductCategory.create({ data: { tenantId, code: 'MATS', name: 'Mats' } });
    const mat = (await prisma.instituteProduct.create({ data: { tenantId, sku: 'MAT-1', name: 'Cork mat', category: 'MATS', priceMinor: 80000, reorderLevel: 3, status: 'ACTIVE' } })).id;
    await prisma.instituteStockMovement.create({ data: { tenantId, productId: mat, kind: 'IN', quantity: 2, reason: 'Opening', type: 'OPENING' } });
    await prisma.instituteStoreOrder.create({ data: { tenantId, productId: mat, studentId, quantity: 1, unitPriceMinor: 80000, totalMinor: 80000, status: 'PENDING', source: 'STUDENT', paymentChoice: 'OFFLINE', paidAt: null } });
    await prisma.publicBatchRegistration.create({ data: { tenantId, branchId, batchId: regularBatchId, studentId, registrationReference: `LF-${stamp}`, registrationStatus: 'PENDING_APPROVAL', expectedAmount: 1500, idempotencyKey: `lf-${stamp}` } });
  });

  afterAll(async () => {
    for (const m of ['studioWebsite', 'sequence', 'chatMessage', 'chatParticipant', 'chatRoom', 'assistantAction', 'auditLog', 'reminderDeliveryLog', 'reminder', 'publicBatchRegistration', 'instituteStoreOrder', 'instituteStockMovement', 'instituteProduct', 'instituteProductCategory', 'courseLessonProgress', 'courseLesson', 'instituteEnrollment', 'courseOffering', 'batchEnrollment', 'batchPricingPackage', 'classBatch', 'instituteCourse', 'instituteCourseCategory', 'lead', 'studentActivity', 'student', 'instructorProfile', 'branch', 'organizationMember'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
  });

  it('lists what waits for the owner and counts it in the summary', async () => {
    const w = await ask(owner(), 'waiting_for_studio');
    expect(w.classJoinRequests).toMatchObject({ count: 1, list: [{ name: 'Asha Regular', batch: 'Morning Hatha', amount: 1500, payment: 'NOT received yet' }] });
    expect(w.shopOrders).toMatchObject({ count: 1, list: [{ items: '1 x Cork mat', total: 800, step: 'payment to confirm' }] });
    expect(w.yttcCoursePayments.count).toBe(0);
    const sum = await ask(owner(), 'studio_summary');
    expect(sum).toMatchObject({ yttcClasses: 2, activeStudents: 2, waitingForStudio: { classJoinRequests: 1, shopOrders: 1, yttcCoursePayments: 0, refundRequests: 0 } });
  });

  it('never gives out the pickup code of an order', async () => {
    await prisma.instituteOrderPickup.create({ data: { checkoutId: (await prisma.instituteStoreOrder.findFirstOrThrow({ where: { tenantId } })).checkoutId, tenantId, code: '918273' } });
    for (const t of ['shop_orders', 'waiting_for_studio']) expect(JSON.stringify(await ask(owner(), t))).not.toContain('918273');
    await prisma.instituteOrderPickup.deleteMany({ where: { tenantId } });
  });

  it('knows the YTTC courses, trainees and what is left for the certificate', async () => {
    const o = await ask(owner(), 'yttc_overview');
    expect(o.courses[0]).toMatchObject({ name: 'YTTC 200', fee: 25000, activeTrainees: 1, syllabusClasses: 2, batches: ['YTTC Jan'] });
    expect(o.trainees[0]).toMatchObject({ name: 'Tara Trainee', course: 'YTTC 200' });
    expect(o.trainees[0].certificate.left.join()).toMatch(/Training hours/);
    const d = await ask(owner(), 'student_details', { student: 'Tara' });
    expect(d).toMatchObject({ type: 'YTTC trainee', yttcCourses: [{ course: 'YTTC 200', batch: 'YTTC Jan' }] });
    const b = (await ask(owner(), 'list_batches', { search: 'YTTC' })).batches[0];
    expect(b).toMatchObject({ schedule: 'follows the course syllabus', course: 'YTTC 200', trainees: 1 });
    expect(b.fees).toBeUndefined();
  });

  it('shows YTTC classes and marks their attendance for the teacher on Confirm', async () => {
    const { yttcClasses } = await ask(teacher(), 'list_classes');
    const cls = yttcClasses.find((c: any) => c.class === 'Asana lab');
    expect(cls).toMatchObject({ course: 'YTTC 200', date: today, attendance: 'not taken' });
    expect((await ask(teacher(), 'class_attendance', { class_id: cls.id })).summary).toEqual({ expected: 1, present: 0, absent: 0, notMarked: 1 });
    expect((await prepare(teacher(), 'mark_attendance', { class_id: cls.id, status: 'LATE', everyone_else: true })).reply.status).toBe('needs_details');
    const p = await prepare(teacher(), 'mark_attendance', { class_id: cls.id, status: 'PRESENT', everyone_else: true });
    expect(p.card?.title).toBe('Mark YTTC attendance');
    expect(await prisma.courseLessonProgress.count({ where: { tenantId } })).toBe(1);
    expect(await confirm(teacher(), p.card!.id)).toMatchObject({ status: 'completed' });
    expect(await prisma.instituteEnrollment.findUniqueOrThrow({ where: { id: enrollmentId } })).toMatchObject({ trainingMinutes: 120, attendancePercent: 100 });
  });

  it('keeps trainees out of class batches and students out of YTTC batches', async () => {
    expect((await prepare(owner(), 'enroll_in_batch', { student: 'Tara', batch: 'Morning Hatha' })).reply.message).toMatch(/YTTC trainee/);
    expect((await prepare(owner(), 'enroll_in_batch', { student: 'Asha', batch: 'YTTC Jan' })).reply.message).toMatch(/YTTC batch/);
  });

  it('enrolls a monthly student without an end date and lists the missing fee', async () => {
    const p = await prepare(owner(), 'enroll_in_batch', { student: 'Asha', batch: 'Morning Hatha' });
    expect(await confirm(owner(), p.card!.id)).toMatchObject({ status: 'completed', message: expect.stringMatching(/Fees tab/) });
    expect((await prisma.batchEnrollment.findFirstOrThrow({ where: { tenantId, studentId } })).endDate).toBeNull();
    const fees = await ask(owner(), 'outstanding_fees');
    expect(fees.classFees).toMatchObject({ noFeeRecorded: 1, list: [{ name: 'Asha Regular', fee: 1500, status: 'no fee recorded yet' }] });
    expect((await ask(user('desk', 'RECEPTIONIST'), 'outstanding_fees')).invoices).toBeUndefined();
  });

  it('turns a YTTC enquiry into a trainee without a course, and others into students', async () => {
    const contact = { emergency_contact_name: 'Ma', emergency_contact_phone: '9811100002', emergency_contact_relation: 'mother' };
    for (const [fullName, phone, interest] of [['Yash Lead', '9811100011', 'YTTC 200'], ['Hema Lead', '9811100012', 'Morning hatha']]) await prisma.lead.create({ data: { tenantId, branchId, fullName: fullName!, phone: `+91${phone}`, status: 'NEW', source: 'WEBSITE', interestedProgram: interest } });
    expect((await prepare(user('desk', 'RECEPTIONIST'), 'convert_enquiry', { enquiry: 'Yash', ...contact })).reply.message).toMatch(/owner or a manager/);
    for (const [name, title, type] of [['Yash', 'Make YTTC trainee', 'YTTC trainee'], ['Hema', 'Make student', 'student']]) {
      const p = await prepare(owner(), 'convert_enquiry', { enquiry: name, ...contact });
      expect(p.card?.title).toBe(title);
      expect(await confirm(owner(), p.card!.id)).toMatchObject({ status: 'completed' });
      expect((await ask(owner(), 'find_students', { query: name })).students[0].type).toBe(type);
    }
    expect((await ask(owner(), 'yttc_overview')).traineesWithoutCourse).toEqual([expect.stringContaining('Yash Lead')]);
  });

  it('shows low stock, teacher pay and the money summary', async () => {
    expect(await ask(owner(), 'shop_stock', { low_only: true })).toMatchObject({ lowStock: 1, products: [{ name: 'Cork mat', price: 800, inStudio: 2, canSell: 1, low: true }] });
    expect((await ask(owner(), 'teacher_pay', { teacher: 'Flow teacher' })).teachers[0]).toMatchObject({ payRate: 500, payslip: 'not made yet' });
    expect((await ask(teacher(), 'teacher_pay', { teacher: 'owner' })).teachers.map((t: any) => t.name)).toEqual(['Flow teacher']);
    expect(await ask(owner(), 'collections_summary')).toMatchObject({ gross: 0, shopSales: 0, studioExpenses: 0 });
  });

  it('saves a reminder on Confirm and refuses a past time', async () => {
    expect((await prepare(teacher(), 'add_reminder', { title: 'Call Neha', at: '2020-01-01T10:00' })).reply.message).toMatch(/already passed/);
    const p = await prepare(teacher(), 'add_reminder', { title: 'Call Neha', at: `${addDays(today, 1)}T17:00` });
    expect(await confirm(teacher(), p.card!.id)).toMatchObject({ status: 'completed' });
    expect(await prisma.reminder.findFirstOrThrow({ where: { tenantId, title: 'Call Neha' } })).toMatchObject({ recipientActorId: ids.teacher, visibility: 'PRIVATE', dueAt: new Date(`${addDays(today, 1)}T17:00:00+05:30`) });
  });

  it('shows only your own chats and sends a message on Confirm', async () => {
    const sent = await prepare(teacher(), 'send_message', { to: 'asha', message: 'Kal class 7 baje hai' });
    expect(sent.card).toBeTruthy();
    expect(await prisma.chatMessage.count({ where: { tenantId } })).toBe(0); // nothing before Confirm
    expect(await confirm(teacher(), sent.card!.id)).toMatchObject({ status: 'completed', message: 'Message sent to Asha Regular.' });
    await s.chats.sendMessage({ tenantId, actorType: 'STUDENT', actorId: studentId, displayName: 'Asha Regular', roleLabel: 'Student' }, (await prisma.chatRoom.findFirstOrThrow({ where: { tenantId, kind: 'DIRECT' } })).id, { body: 'Theek hai, aa jaungi' });
    expect(await ask(teacher(), 'my_chats', { unread_only: true })).toMatchObject({ unreadMessages: 1, chats: 1, list: [{ name: 'Asha Regular', type: 'Student', unread: 1, last: { text: 'Theek hai, aa jaungi' } }] });
    const read = await ask(teacher(), 'my_chats', { chat: 'asha' });
    expect(read.messages).toMatchObject([{ from: 'me', text: 'Kal class 7 baje hai' }, { from: 'Asha Regular', text: 'Theek hai, aa jaungi' }]);
    expect((await ask(teacher(), 'my_chats', { chat: 'asha', search: 'jaungi' })).messages).toHaveLength(1);
    expect((await ask(teacher(), 'my_chats')).unreadMessages).toBe(1); // reading through Leo leaves it unread
    // Someone else's private chat stays private, for the owner too.
    const owned = await ask(owner(), 'my_chats');
    expect(owned.unreadMessages).toBe(0);
    expect(owned.list.filter((c: any) => !c.type.startsWith('group of'))).toEqual([]); // only the batch groups
    expect((await ask(owner(), 'my_chats', { chat: 'asha' })).messages).toBeUndefined();
    expect((await prepare(owner(), 'send_message', { to: 'flow', message: 'hi' })).reply).toMatchObject({ status: 'needs_details' });
    expect((await prepare(owner(), 'send_message', { to: 'nobody here', message: 'hi' })).reply.message).toMatch(/couldn't find/);
  });

  it('keeps every new lookup behind the rules of its page', async () => {
    const names = async (u: any) => { const c = await buildAssistantCtx(u); return [...readToolsFor(c), ...actionToolsFor(c)].map((t) => t.name); };
    const locked = ['waiting_for_studio', 'yttc_overview', 'shop_orders', 'shop_stock', 'list_teachers', 'collections_summary'];
    for (const u of [teacher(), user('desk', 'RECEPTIONIST')]) for (const t of locked) {
      expect(await names(u)).not.toContain(t);
      expect((await runTool(await buildAssistantCtx(u), t, {}, s)).ok).toBe(false);
    }
    // A manager of the other branch sees nothing of this one.
    const manager = user('desk', 'MANAGER', { allBranches: false, allowedBranchIds: [otherBranchId], effectivePermissions: ALL_PERMISSIONS });
    for (const t of ['yttc_overview', 'shop_orders', 'shop_stock']) expect(await names(manager)).not.toContain(t);
    expect((await ask(manager, 'list_classes')).yttcClasses).toBeUndefined();
    expect((await ask(manager, 'outstanding_fees')).classFees.list).toEqual([]);
  });

  it('opens the new pages by the words people use, within the role', async () => {
    const own = await buildAssistantCtx(owner()), ins = await buildAssistantCtx(teacher());
    for (const [say, route] of [['inventory kholo', '/inventory'], ['open orders', '/inventory?tab=orders'], ['reminders kholo', '/reminders'], ['join requests kholo', '/website/registrations'], ['attendance kholo', '/instructor/attendance'], ['chats kholo', '/chats'], ['yttc kholo', '/yttc'], ['payroll kholo', '/payroll'], ['teacher attendance kholo', '/payroll/attendance']]) expect([say, openPageCommand(own, say!)?.page.route]).toEqual([say, route]);
    for (const r of ['/inventory', '/inventory?tab=orders', '/yttc', '/payroll', '/website/registrations']) expect(pageAllowed(ins, r)).toBe(false);
    for (const r of ['/face-attendance', '/reminders', '/chats', '/instructor/attendance']) expect(pageAllowed(ins, r)).toBe(true);
  });

  it('knows every screen of the role and nothing outside it', async () => {
    const own = await buildAssistantCtx(owner()), ins = await buildAssistantCtx(teacher());
    const all = (await ask(owner(), 'app_help')).screens.map((x: any) => x.page), mine = (await ask(teacher(), 'app_help')).screens.map((x: any) => x.page);
    for (const p of ['Website builder', 'Studio Settings', 'Finance summary', 'Reports', 'Teacher recruitment']) { expect(all).toContain(p); expect(mine).not.toContain(p); }
    for (const p of ['Earnings', 'My batches', 'Attendance', 'Chats']) expect(mine).toContain(p);
    expect(all).not.toContain('Earnings');
    expect(await ask(owner(), 'app_help', { screen: 'website' })).toMatchObject({ page: 'Website builder', has: expect.stringMatching(/Save Draft, Publish/) });
    for (const screen of ['website', 'finance', 'payroll', 'inventory', 'settings']) { const a = await ask(teacher(), 'app_help', { screen }); expect([screen, a.access, a.has]).toEqual([screen, 'none', undefined]); }
    // The same word opens the page of the role.
    expect(openPageCommand(ins, 'salary kholo')?.page.route).toBe('/instructor#earnings');
    expect(openPageCommand(own, 'salary kholo')?.page.route).toBe('/payroll');
    expect(openPageCommand(ins, 'my batches kholo')?.page.route).toBe('/instructor#batches');
    expect(openPageCommand(own, 'vacancies kholo')?.page.route).toBe('/admissions?tab=teachers');
    const boss = await buildAssistantCtx(user('desk', 'MANAGER', { effectivePermissions: ALL_PERMISSIONS }));
    for (const p of ['/website', '/website/registrations', '/finance']) { expect(pageAllowed(boss, p)).toBe(false); expect(pageAllowed(own, p)).toBe(true); }
    expect(pageAt(own, '/students/123/dashboard')?.label).toBe('Students');
    expect(pageAt(ins, '/website')).toBeNull();
    expect(contextBlock({ ...ins, page: 'Earnings' })).toMatch(/Earnings/);
    expect(contextBlock(ins)).not.toMatch(/Website|Payroll|payroll\b(?!:)/);
  });

  it('shows and changes the website for the owner only, draft first', async () => {
    const w = await ask(owner(), 'website_info');
    expect(w).toMatchObject({ live: false, publishedAt: 'never published' });
    expect(w.sections).toHaveLength(12);
    const c = await prepare(owner(), 'change_website', { section: 'about', heading: 'Hamari kahani', phone: '+919811100000' });
    expect(c.card!.lines.map((l: any) => l.label)).toEqual(['About us: heading', 'Phone', 'Goes live']);
    expect(await confirm(owner(), c.card!.id)).toMatchObject({ status: 'completed' });
    expect(await ask(owner(), 'website_info', { section: 'about' })).toMatchObject({ heading: 'Hamari kahani', shown: true, live: false });
    const p = await prepare(owner(), 'publish_website', {});
    expect(await confirm(owner(), p.card!.id)).toMatchObject({ status: 'completed' });
    expect((await prepare(owner(), 'publish_website', {})).reply).toMatchObject({ status: 'needs_details' });
    const h = await prepare(owner(), 'change_website', { section: 'gallery', show: false });
    await confirm(owner(), h.card!.id);
    expect(await ask(owner(), 'website_info', { section: 'gallery' })).toMatchObject({ shown: false, live: true, unpublishedChanges: true });
    const site = await prisma.studioWebsite.findUniqueOrThrow({ where: { tenantId } });
    expect((site.publishedConfig as any).landing.hidden).not.toContain('gallery'); // visitors still see the published one
    expect((await prepare(owner(), 'change_website', { heading: 'X' })).reply.message).toMatch(/Which section/);
    expect((await prepare(owner(), 'change_website', { instagram: 'javascript:alert(1)' })).reply).toMatchObject({ status: 'needs_details' });
    for (const u of [teacher(), user('desk', 'MANAGER', { effectivePermissions: ALL_PERMISSIONS })]) {
      expect((await runTool(await buildAssistantCtx(u), 'website_info', {}, s)).ok).toBe(false);
      for (const t of ['change_website', 'publish_website']) expect((await prepareAction(await buildAssistantCtx(u), t, { tagline: 'x' }, s)).card).toBeFalsy();
    }
  });

  it('looks through the smaller lists within the role', async () => {
    await prisma.sequence.create({ data: { tenantId, creatorUserId: ids.teacher!, title: 'Morning flow', builderVersion: 2, estimatedTotalDurationSecs: 600 } });
    expect((await ask(owner(), 'studio_records', { kind: 'branches' })).count).toBe(2);
    for (const kind of ['asanas', 'media', 'expenses', 'events', 'exams', 'assignments', 'feedback', 'course_applications', 'teacher_applications']) expect([kind, (await ask(owner(), 'studio_records', { kind })).list]).toEqual([kind, expect.any(Array)]);
    expect(await ask(teacher(), 'studio_records', { kind: 'sequences', search: 'morning' })).toMatchObject({ count: 1, list: [{ name: 'Morning flow', minutes: 10 }] });
    for (const kind of ['branches', 'expenses', 'feedback', 'course_applications', 'teacher_applications', 'exams']) { const a = await ask(teacher(), 'studio_records', { kind }); expect([kind, a.access, a.list]).toEqual([kind, 'none', undefined]); }
  });

  it('spots a wrong amount in an answer', () => {
    const data = ['{"order":"SO-5768","total":800,"phone":"+919811101800"}', '{"amount":1500.5,"fee":25000}'];
    expect(unknownAmounts('Cork mat ka ₹1,800 aur fee ₹25,000', data)).toEqual(['1,800']);
    expect(unknownAmounts('₹800, ₹1,500, Rs. 25000, total ₹2,300, ₹0', data)).toEqual([]);
    expect(unknownAmounts('3 classes, 1,800 minutes', data)).toEqual([]);
  });

  it('has a guide for every job and a page for every guide', async () => {
    for (const t of GUIDE_TOPICS) expect(PAGES.map((p) => p.id)).toContain(GUIDES[t]!.page);
    expect((await ask(owner(), 'app_help', { topic: 'create_batch' })).steps.join(' ')).toMatch(/Create Batch/);
    expect(await ask(teacher(), 'app_help', { topic: 'payroll' })).toMatchObject({ page: 'Earnings' });
    const no = await ask(teacher(), 'app_help', { topic: 'products_stock' });
    expect(no).toMatchObject({ access: 'none' });
    expect(no.steps).toBeUndefined();
    const own = await buildAssistantCtx(owner());
    expect(toolsForQuestion(own, [{ role: 'user', content: 'naya batch kaise banaye' }]).map((t) => t.name)).toContain('app_help');
    // Every tool the instructions name exists.
    const known = new Set([...TOOLS.map((t) => t.name), ...actionToolsFor(own).map((t) => t.name), 'open_page', 'needs_details', 'pending_confirmation']);
    for (const w of SYSTEM_PROMPT.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) expect(known).toContain(w);
  });
});
