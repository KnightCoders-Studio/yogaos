'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock3, CreditCard, GraduationCap, Search } from 'lucide-react';
import type { Journey } from '../lib/journey';

type Application = {
  id: string;
  status: string;
  feeMinor: number;
  checkoutInvoice?: { status: string; balanceDue: number | string } | null;
  offering: { course: { name: string }; batch: { name: string } };
};

export function JourneyNextStep({ mode, signedIn, hasLearning, applications, loading, busy, onOpen } : {
  mode: Exclude<Journey, 'careers'>;
  signedIn: boolean;
  hasLearning: boolean;
  applications: Application[] | null;
  loading: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
}) {
  const isTraining = mode === 'training';
  const action = applications?.find(app => app.status === 'APPROVED')
    ?? applications?.find(app => app.status === 'CONFIRMED' && !hasLearning)
    ?? applications?.find(app => ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED'].includes(app.status))
    ?? applications?.find(app => app.status === 'CONFIRMED');
  const stages = isTraining ? ['Choose YTTC', 'Apply', 'Fee & confirm', 'Learn'] : ['Choose', 'Join studio', 'Fee & access', 'Practice'];
  const currentStage = action?.status === 'APPROVED' ? 2 : hasLearning ? 3 : action?.status === 'CONFIRMED' ? 2 : action ? 1 : 0;
  let eyebrow = 'YOUR NEXT STEP';
  let title = isTraining ? 'Find the right teacher training' : 'Start your yoga practice';
  let description = isTraining
    ? 'Compare available YTTC batches, then apply to the program that fits your schedule.'
    : 'Explore classes and memberships. You can join a studio and manage everything here.';
  let primary = { label: isTraining ? 'Explore YTTC programs' : 'Browse plans & classes', href: isTraining ? '#opportunities' : '#pricing' };
  let secondary = signedIn ? { label: 'My applications', href: '#my-applications' } : { label: 'Create account', href: `/register?mode=${mode}` };
  let Icon = Search;
  let openId: string | null = null;

  if (hasLearning) {
    eyebrow = 'READY TO CONTINUE';
    title = isTraining ? 'Continue your training' : 'Your studio is ready';
    description = isTraining
      ? 'Open your course work, upcoming classes and verified training progress.'
      : 'Book a class, check your schedule and keep your practice on track.';
    primary = { label: isTraining ? 'Open learning centre' : 'Book a class', href: isTraining ? '/academy' : '/portal?section=book' };
    secondary = { label: isTraining ? 'My classes' : 'Fees & receipts', href: isTraining ? '/portal?section=classes' : '/portal?section=fees' };
    Icon = isTraining ? GraduationCap : CheckCircle2;
  }
  if (signedIn && loading && !hasLearning) {
    title = 'Checking your account…';
    description = 'Loading your applications and studio access.';
  }
  if (action?.status === 'APPROVED') {
    eyebrow = 'ADMISSION APPROVED';
    title = `${action.offering.course.name}: ${action.feeMinor === 0 ? 'waiting for enrollment' : action.checkoutInvoice?.status === 'PAID' ? 'payment received' : 'fee step ready'}`;
    description = action.feeMinor === 0
      ? 'No course fee is due. Your institute will confirm your seat.'
      : action.checkoutInvoice?.status === 'PAID'
        ? 'Your payment is recorded. The institute will now confirm your seat and activate training access.'
        : 'Open your application to generate or review the fee invoice. Your institute confirms the seat after verified payment.';
    primary = { label: action.feeMinor > 0 ? 'View fee invoice' : 'View application', href: '#my-applications' };
    secondary = { label: 'Payment history', href: '#payment-history' };
    Icon = action.feeMinor > 0 ? CreditCard : Clock3;
  } else if (action?.status === 'CONFIRMED' && !hasLearning) {
    eyebrow = 'SEAT CONFIRMED';
    title = `${action.offering.course.name} is ready`;
    description = 'Your admission is confirmed. Open your learning record to see the batch, classes and progress.';
    openId = action.id;
    primary = { label: 'Open my learning', href: `/${mode}` };
    secondary = { label: 'My applications', href: '#my-applications' };
    Icon = CheckCircle2;
  } else if (action && ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED'].includes(action.status)) {
    eyebrow = 'APPLICATION IN PROGRESS';
    title = action.status === 'WAITLISTED' ? 'You are on the waitlist' : 'Your application is being reviewed';
    description = `${action.offering.course.name} · ${action.offering.batch.name}. The institute will update the decision in your applications.`;
    primary = { label: 'Check application', href: '#my-applications' };
    secondary = { label: isTraining ? 'Explore other programs' : 'Explore courses', href: '#opportunities' };
    Icon = Clock3;
  } else if (signedIn && !hasLearning && !loading && applications?.length === 0) {
    eyebrow = 'GET STARTED';
    description = isTraining
      ? 'Choose a published YTTC batch, submit your application and follow its status here.'
      : 'Choose a studio membership or course. Classes and progress appear once your studio access is active.';
  }

  return <section aria-label="Your next step" className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-900 dark:bg-emerald-950/40 sm:p-7">
    <div className="flex flex-wrap items-start gap-4"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-900 text-white"><Icon size={23} aria-hidden="true" /></span><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">{eyebrow}</p><h2 className="mt-1 font-serif text-2xl font-semibold sm:text-3xl">{title}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-stone-700 dark:text-stone-200">{description}</p></div></div>
    <ol aria-label={`${isTraining ? 'Training' : 'Practice'} journey`} className="mt-5 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">{stages.map((stage, index) => <li key={stage} aria-current={index === currentStage ? 'step' : undefined} className={`rounded-xl px-3 py-2 ${index <= currentStage ? 'bg-emerald-900 text-white' : 'bg-white/70 text-stone-600 dark:bg-stone-900 dark:text-stone-300'}`}><span className="mr-2 font-bold">{index + 1}.</span>{stage}</li>)}</ol>
    <div className="mt-5 flex flex-wrap gap-3">{openId
      ? <button type="button" disabled={busy} onClick={() => onOpen(openId)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Opening…' : primary.label}<ArrowRight size={16} /></button>
      : <Link href={primary.href} className="inline-flex items-center gap-2 rounded-xl bg-emerald-900 px-5 py-3 text-sm font-semibold text-white">{primary.label}<ArrowRight size={16} /></Link>}
      <Link href={secondary.href} className="inline-flex items-center rounded-xl border border-emerald-800/30 px-5 py-3 text-sm font-semibold text-emerald-950 dark:text-emerald-100">{secondary.label}</Link>
    </div>
  </section>;
}
