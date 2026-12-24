// Assistant Leo: how each job is done in the console, in the words shown on the screens. Update the steps here
// when a page or button is renamed.
import type { AssistantCtx } from './context.js';
import { PAGES, pageAllowed } from './pages.js';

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
  invoices: {
    page: 'invoices',
    about: 'invoices and pending fees',
    steps: ['Payments & invoices shows every invoice and Pending fees.', 'Use Review & collect on an unpaid invoice to record the payment.', 'Refunds, gateways and GST settings are in Refunds & payment setup.'],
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
  reminders: {
    page: 'reminders',
    about: 'reminders and phone alerts',
    steps: ['Class reminders are automatic: 15 minutes before class, and again after it starts if attendance is not marked. Students and teachers both get them.', 'New reminder adds your own. Leo can prepare one too.', 'For phone alerts, each person allows notifications once in their browser.'],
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
    steps: ['Sequences: make a new sequence and add poses, breathing and audio from the libraries.', 'Publish it, then attach it to a class slot of a batch or to a YTTC practical lesson.'],
  },
};

export const GUIDE_TOPICS = Object.keys(GUIDES) as [string, ...string[]];

export function guideFor(ctx: AssistantCtx, topic: string) {
  const g = GUIDES[topic];
  const page = PAGES.find((p) => p.id === g.page)!;
  return {
    about: g.about,
    page: page.label,
    steps: g.steps,
    ...(pageAllowed(ctx, page.route) ? {} : { note: `This user's role can't open ${page.label}. They need to ask the owner or a manager.` }),
  };
}
