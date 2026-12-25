// Assistant Leo: how each job is done in the console, in the words shown on the screens. Update the steps here
// when a page or button is renamed.
import type { AssistantCtx } from './context.js';
import { PAGES, pageAllowed, pagesFor, resolvePage } from './pages.js';

type Guide = { page: string; about: string; steps: string[] };

export const GUIDES: Record<string, Guide> = {
  add_student: {
    page: 'students',
    about: 'a new regular student (attends class batches)',
    steps: ['Students page: + Register New Student.', 'Choose Student, fill name, phone, branch and emergency contact, then Register Student.', 'Open the batch, Students tab, and enroll them. Leo can also prepare this enrollment.', 'Record the first fee in the Fees tab of the batch.', 'For the student dashboard, use Manage Login Access on the student to set a PIN or password.'],
  },
  add_yttc_trainee: {
    page: 'students',
    about: 'a new YTTC (teacher training) trainee',
    steps: ['Students page: + Register New Student and choose YTTC trainee. For a YTTC enquiry, open Leads and convert it as YTTC trainee.', 'No course is assigned by the studio.', 'Set a login with Manage Login Access.', 'The trainee signs in, sees only YTTC courses, chooses one and picks online or pay at studio.', 'The owner confirms the payment under YTTC course purchases on YTTC management. The trainee is then enrolled in the course.'],
  },
  student_login: {
    page: 'students',
    about: 'login PIN or password of a student or trainee',
    steps: ['Students page: open the student.', 'Manage Login Access.', 'Set the PIN or password and share it with them. They sign in on the studio website.'],
  },
  create_batch: {
    page: 'classes',
    about: 'a regular class batch (monthly or fixed duration)',
    steps: ['Classes & batches: Create Batch.', 'Fill name, branch, teacher, class type and how the class runs (online or offline).', 'Regular monthly class: no end date. Fixed duration course: set the end date.', 'Add pricing packages (monthly, 3 months...) and Save Draft.', 'Open the batch, Calendar tab, and add the weekly class slots.', 'Publish Batch. Class sessions for the next 30 days are made automatically.'],
  },
  create_yttc_batch: {
    page: 'yttc',
    about: 'a YTTC batch',
    steps: ['Classes & batches: Create Batch with category YTTC. No dates and no weekly schedule are needed; it publishes on Create & Publish.', 'YTTC management, 1 Batches: + Assign batch to course, choose the course and the batch.', 'Its calendar comes from the course syllabus. Set the first day in the Calendar tab of the batch.'],
  },
  create_yttc_course: {
    page: 'institute',
    about: 'a YTTC course',
    steps: ['Institute Management: Courses, add a course of kind YTTC with hours, days, fee, seats and pass rules.', 'Set Admission status to OPEN so trainees and the website can see it.', 'Add the syllabus and a YTTC batch from YTTC management.'],
  },
  yttc_syllabus: {
    page: 'yttc',
    about: 'the syllabus of a YTTC course: theory, practical and teaching practice by course day',
    steps: ['YTTC management, 3 Syllabus & progress: choose the course.', 'Use the 200-hour syllabus (200-hour courses) or Add my own lesson.', 'Each lesson has a day, time, minutes and type, and can have a sequence, video, file or link.', 'The syllabus is the batch schedule: one course day per calendar day, Sundays off. Dates move by themselves when a day is not held.'],
  },
  yttc_certificate: {
    page: 'yttc',
    about: 'training hours and certificate',
    steps: ['A teacher marks attendance of each syllabus class. Present adds the class minutes to the training hours, absent adds nothing. Trainees cannot mark anything themselves.', 'The certificate unlocks when hours, attendance, teaching practice, assignments, and the theory and practical exams are all complete.', 'The trainee then gets it from their own dashboard. Progress is in YTTC management, 3 Syllabus & progress.'],
  },
  attendance: {
    page: 'class-attendance',
    about: 'taking class attendance by hand',
    steps: ['Attendance page: choose the class, tick Present or Absent (or Mark all present) and Save. Save & complete class also ends it.', 'YTTC classes are on the same page under Teacher training (YTTC).', 'Teachers can do this only for their own batches. Leo can also prepare attendance.'],
  },
  face_attendance: {
    page: 'face-attendance',
    about: 'camera attendance for offline students, YTTC trainees and teachers',
    steps: ['Face attendance, Register faces: register the face of each student, trainee and teacher once.', 'At class time open Camera and Start camera at the studio.', 'A recognised person is marked present for their class. Anyone in an offline class not seen by the end of class is marked absent while the camera is in use.', 'Online students are marked from joining the online class.'],
  },
  teacher_attendance: {
    page: 'teacher-attendance',
    about: 'attendance of teachers and its effect on salary',
    steps: ['Teachers are marked by the face camera or by the owner.', 'See Teacher attendance for present, late, absent and paid leave. Download CSV there.', 'Absent classes are not paid in payroll.'],
  },
  payroll: {
    page: 'payroll',
    about: 'paying teachers',
    steps: ['Teacher payroll: set the pay rate once (per class, per hour or monthly).', 'Attendance counts the classes by itself.', 'At month end use Create payslip, one per teacher per month.', 'Pay the teacher outside the app, then Mark paid. A wrong unpaid payslip can be cancelled and made again.'],
  },
  collect_class_fee: {
    page: 'classes',
    about: 'recording a class fee (monthly or package)',
    steps: ['Open the batch, Fees tab.', 'On the student use Record fee or Renew / Mark paid, choose how they paid and Save payment.', 'The paid until date moves ahead by one package period.'],
  },
  batch_leaderboard: {
    page: 'classes',
    about: 'batch leaderboard by hours attended, and the discount for places 1 to 3',
    steps: ['Open the batch, Leaderboard tab: students by hours attended this month or last month.', 'Set the prizes there: percent off the next fee for places 1, 2 and 3. YTTC batches have a leaderboard but no discount.', 'The prizes are given on the 2nd of the next month. In the Fees tab, Record fee offers to take the discount off.', 'Students see it under Leaderboard in their dashboard and can open the profiles of their own batch.'],
  },
  invoices: {
    page: 'invoices',
    about: 'invoices and pending fees',
    steps: ['Payments & invoices shows every invoice and Pending fees.', 'Use Review & collect on an unpaid invoice to record the payment.', 'To download a PDF invoice: open the invoice, press Invoice on a shop order in Inventory & Shop, or open a student\'s fee history in the batch.', 'Refunds, gateways and GST settings are in Refunds & payment setup.'],
  },
  confirm_join_request: {
    page: 'join-requests',
    about: 'a student who asked to join a class from the website or their dashboard',
    steps: ['Join requests & payments: open the request.', 'Paying at the studio: after getting the money use Confirm payment & enroll. Paid online: Approve.', 'The student is then enrolled in the batch. Only the owner can do this.'],
  },
  confirm_course_payment: {
    page: 'yttc',
    about: 'a trainee who bought a YTTC course',
    steps: ['YTTC management: YTTC course purchases.', 'Check the money, then Confirm payment & enroll and choose how it was paid. Reject if it is not valid.', 'The trainee is enrolled and the invoice is marked paid.'],
  },
  shop_order: {
    page: 'inventory',
    about: 'a shop order from a student',
    steps: ['Inventory & Shop, Orders & sales.', 'New orders wait until the studio confirms the payment.', 'When the student collects it, use Complete order and enter the 6-digit code from the student dashboard. Stock goes down and the student sees it as received.', 'Leo cannot see or share the code: only the student has it.'],
  },
  shop_refund: {
    page: 'inventory',
    about: 'a refund a student asked for on a shop order',
    steps: ['The student writes the issue and adds photos from their dashboard.', 'Inventory & Shop, Orders & sales: open the request, look at the photos.', 'Confirm refund after giving the money back, or Reject refund with a reason. The student sees the answer.'],
  },
  counter_sale: {
    page: 'inventory',
    about: 'selling a product at the studio counter',
    steps: ['Inventory & Shop, Orders & sales: Counter sale.', 'Choose the products and how they paid, then Save sale. Stock goes down at once.'],
  },
  products_stock: {
    page: 'inventory',
    about: 'products, stock and the YTTC kit',
    steps: ['Inventory & Shop, Products: Add product with category, SKU (Generate SKU), price, photo and opening stock. Bulk upload takes a CSV.', 'Update stock to receive, count or write off items. Every change is in Stock ledger.', 'Low stock lists what to reorder.', 'YTTC kit: Give items to a trainee, or mark them Returned.'],
  },
  absent_follow_up: {
    page: 'follow-ups',
    about: 'calling students who stopped coming',
    steps: ['A student who misses 3 class days in a row comes on the Absent follow-up list by themselves. The owner and the teacher of those classes get one alert a day.', 'Call or WhatsApp from the list, then Save call: why they are not coming, a note, and a day to call again if needed.', 'The student leaves the list as soon as they attend a class, and shows under Came back.'],
  },
  reminders: {
    page: 'reminders',
    about: 'reminders and phone alerts',
    steps: ['Class reminders are automatic: 15 minutes before class, and again after it starts if attendance is not marked. Students and teachers both get them.', 'New reminder adds your own. Leo can prepare one too.', 'For phone alerts, each person allows notifications once in their browser.'],
  },
  chats: {
    page: 'chats',
    about: 'chats with students, trainees and the team',
    steps: ['Chats page: Chat starts a chat with one person, Group makes a group.', 'Every batch gets its own group by itself: its students, the teacher and the owner. Who joins or leaves the batch joins or leaves the group.', 'Students can also chat one to one with students of their own batch.', 'Inside a chat you can attach files, make a poll or schedule a message.', 'Students and trainees reply from their own dashboard. Leo can read your chats and prepare a message too.'],
  },
  reports: {
    page: 'reports',
    about: 'reports and CSV files',
    steps: ['Reports: choose the dates.', 'Every card has Download CSV, and Download all CSV at the top gets everything.'],
  },
  website: {
    page: 'website',
    about: 'the public website',
    steps: ['Website Builder, Home page: slider, services, classes, about us, teachers, courses, shop, gallery, reviews and more. Sections can be hidden.', 'Logo & contact, Google & sharing and Extra pages are separate tabs.', 'Publish to show the changes on the live site.', 'Batches, open courses and shop products appear by themselves.'],
  },
  website_edit: {
    page: 'website',
    about: 'changing text, photos, sections, logo or contact of the website',
    steps: ['Website Builder, Home page: open a section, change its heading, text and cards. Library or upload adds a photo.', 'Use Show or Hide on a section, and the arrows to change the order.', 'Logo, phone, WhatsApp, address and social links are under Logo & contact. The text Google shows is under Google & sharing.', 'Save Draft keeps the work, Preview shows it, Publish puts it on the live website. Restore Live throws the draft away.', 'Leo can prepare text, contact and show / hide changes, and publishing. Photos and cards are changed on the page.'],
  },
  my_earnings: {
    page: 'my-earnings',
    about: "a teacher's own pay",
    steps: ['Earnings shows your pay rate, the classes counted for the month and your payslips.', 'Classes count from attendance. If something looks wrong, ask the owner.'],
  },
  my_profile: {
    page: 'my-profile',
    about: "a teacher's own profile",
    steps: ['Open the profile menu at the top, then your teacher profile.', 'Change Display Name, Bio, certifications and styles, then Save Instructor Profile.'],
  },
  teach_class: {
    page: 'instructor',
    about: 'running a class as a teacher, online or at the studio',
    steps: ["Dashboard: today's class has Launch Sequence and Attendance.", 'For an online class open Live Classroom and use Enter Classroom.', 'In the online class, People lists everyone: Mute, Ask to unmute, Mute all, Remove, and Let back in for somebody who was removed.', 'After class open Attendance and use Save & complete class.'],
  },
  exams_assignments: {
    page: 'institute',
    about: 'assignments, exams, results and teaching practice of a course',
    steps: ['Institute Management, Academics: pick the course.', 'Assessments has assignments, exams, results and teaching practice. Certificates shows who is ready.'],
  },
  expenses: {
    page: 'institute',
    about: 'recording a studio expense',
    steps: ['Institute Management: choose the expenses section.', 'Add record: title, category, amount and date, then Save record. A saved expense cannot be edited or deleted, so check it first.', 'It counts as Money out in the Finance summary.'],
  },
  events: {
    page: 'institute',
    about: 'retreats, workshops and events',
    steps: ['Institute Management, Retreats & events: + New event with dates, seats and fee, then Save event.', 'Add participant. For a paid event create the invoice first, then Confirm paid booking.', 'Mark attended after the event. Export CSV gives the list.'],
  },
  recruit_teacher: {
    page: 'recruitment',
    about: 'hiring a teacher through a vacancy',
    steps: ['Admissions & recruitment, Teacher recruitment: Publish a teacher vacancy, Save vacancy and Publish.', 'Open Teacher applications, set the decision and interview time, then Save decision.'],
  },
  branches: {
    page: 'settings',
    about: 'branches and studio details',
    steps: ['Studio Settings: + New Branch with name, address, state and phone, then Create Branch.', 'Studio Profile has the studio name, legal name, PAN, timezone and currency. Save Studio Settings keeps it.'],
  },
  makeup_class: {
    page: 'schedule',
    about: 'an extra or makeup class',
    steps: ['Schedule: Schedule Makeup Class, choose the batch, date and time.', 'It can also be added in the Calendar tab of the batch.'],
  },
  refund_fee: {
    page: 'billing',
    about: 'refunding a class or course payment',
    steps: ['Refunds & payment setup: find the payment and use Refund.', 'Give the amount and reason, then Confirm Refund & Credit Note.'],
  },
  add_teacher: {
    page: 'teachers',
    about: 'a new teacher',
    steps: ['Teachers: Add Teacher Profile. Fill the account, profile, and if you like the pay rate and batch.', 'Register their face in Face attendance so the camera can mark them.'],
  },
  staff_roles: {
    page: 'settings',
    about: 'staff access and custom roles',
    steps: ['Studio Settings, Team & Staff: open the person and use Permissions.', 'Custom Roles makes a role with its own permissions.'],
  },
  sequences: {
    page: 'sequences',
    about: 'class sequences',
    steps: ['Sequences: make a new sequence. In the library on the left press + next to an asana, and it goes to the end by itself. The Add button adds pictures, text, voice, countdown, breathing or music.', 'Vertical or Horizontal above the timeline changes the direction. Drag a step to move it, or click it and use Earlier, Later, Copy or Delete. Its length is in the Edit panel. Put them in order fixes steps that overlap.', 'Press Save, then Publish it, then attach it to a class slot of a batch or to a YTTC practical lesson.'],
  },
};

export const GUIDE_TOPICS = Object.keys(GUIDES) as [string, ...string[]];

const noAccess = (page: string) => ({
  access: 'none',
  message: `${page} is not part of this user's access. Say that in one short line and tell them to ask the owner or a manager. Give no steps and no details of it.`,
});

/** The steps of a job, only for someone who can open its page. */
export function guideFor(ctx: AssistantCtx, topic: string): Record<string, unknown> {
  // A teacher asking about pay means their own Earnings page.
  if (ctx.isRole('INSTRUCTOR', 'THERAPIST') && topic === 'payroll') return { ...guideFor(ctx, 'my_earnings'), note: 'Making payslips and paying is done by the owner or a manager.' };
  const g = GUIDES[topic];
  const page = PAGES.find((p) => p.id === g.page)!;
  if (!pageAllowed(ctx, page.route)) return noAccess(page.label);
  return { about: g.about, page: page.label, steps: g.steps };
}

/** What is on a screen: tabs, buttons and lists. Without a name, all screens of this user. */
export function screenFor(ctx: AssistantCtx, name?: string) {
  if (!name) return { screens: pagesFor(ctx).map((p) => ({ page: p.label, has: p.what })) };
  const r = resolvePage(ctx, name);
  if (r.status === 'ok') {
    const jobs = GUIDE_TOPICS.filter((t) => GUIDES[t].page === r.page.id);
    return { page: r.page.label, has: r.page.what, jobs: jobs.length ? jobs.map((t) => ({ topic: t, about: GUIDES[t].about })) : undefined };
  }
  if (r.status === 'not_allowed') return noAccess(r.page.label);
  return { message: 'No such page. Ask which one they mean.', pages: (r.status === 'ambiguous' ? r.candidates : pagesFor(ctx)).map((p) => p.label) };
}
