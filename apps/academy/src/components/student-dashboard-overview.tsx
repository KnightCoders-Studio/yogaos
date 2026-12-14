'use client';

import Link from 'next/link';
import { ArrowRight, Award, BookOpen, CalendarDays, CalendarCheck, Clock3, Flame, UserRound, Wallet } from 'lucide-react';
import type { StudentPortalDashboard, UserProfile } from '@yogaos/contracts';
import { practiceAnalytics, studioDate } from '../lib/practice-analytics';
import { PracticeRewards } from './practice-rewards';

export function StudentDashboardOverview({ dashboard, user, noStudio }: {
  dashboard: StudentPortalDashboard | null;
  user: UserProfile | null;
  noStudio: boolean;
}) {
  const now = new Date();
  const timezone = dashboard?.studio.timezone ?? 'Asia/Kolkata';
  const today = studioDate(now, timezone);
  const stats = dashboard ? practiceAnalytics(dashboard.allBookings, today) : null;
  const todayBookings = dashboard?.upcomingBookings.filter(
    (booking) => studioDate(new Date(booking.startTimestamp), timezone) === today,
  );
  const next = todayBookings?.[0] ?? dashboard?.upcomingBookings[0];
  const formatTime = (date: string) => new Date(date).toLocaleTimeString('en-IN', {
    timeZone: timezone, hour: 'numeric', minute: '2-digit',
  });
  const emptyValue = noStudio ? '0' : '—';
  const metrics = [
    { title: 'Daily practice streak', value: stats?.current ?? emptyValue, detail: stats ? `Best: ${stats.best} days` : 'Completed practice days', Icon: Flame },
    { title: 'Days attended', value: stats?.attendedDays ?? emptyValue, detail: dashboard ? `${dashboard.tracking.attendedCount} completed classes` : 'Recorded attendance', Icon: CalendarCheck },
    { title: 'Days missed', value: stats?.missedDays ?? emptyValue, detail: dashboard ? `${dashboard.tracking.missedCount} missed classes` : 'Booked classes only', Icon: CalendarDays },
    { title: 'Practice time', value: stats ? `${(stats.minutes / 60).toLocaleString('en-IN', { maximumFractionDigits: 1 })} h` : noStudio ? '0 h' : '—', detail: 'Recorded in class', Icon: Clock3 },
  ];
  const quickActions = [
    { title: 'Book a class', detail: 'Choose an available session', href: dashboard ? '/portal?section=book' : '#opportunities', Icon: CalendarDays },
    { title: 'Plans & pricing', detail: 'Find your next membership', href: dashboard ? '/portal?section=pricing' : '#pricing', Icon: BookOpen },
    { title: 'Fees & receipts', detail: dashboard?.feesSummary ? `₹${dashboard.feesSummary.pendingDue.toLocaleString('en-IN')} due` : 'See invoices and payments', href: dashboard ? '/portal?section=fees' : '#payment-history', Icon: Wallet },
    { title: 'Progress & rewards', detail: 'Streaks and earned badges', href: '#rewards', Icon: Award },
  ];
  return (
    <section aria-label="Student dashboard summary" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <article className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-stone-50 p-5 dark:border-emerald-900 dark:from-emerald-950 dark:to-stone-900 sm:p-7">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            <CalendarDays size={19} aria-hidden="true" />
            {todayBookings?.length ? `Today · ${todayBookings.length} booked` : 'Next class'}
          </div>
          <h2 className="mt-3 font-serif text-2xl sm:text-3xl">{next?.className ?? (dashboard || noStudio ? 'No upcoming classes' : 'Your class schedule')}</h2>
          {next ? (
            <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">
              {new Date(next.startTimestamp).toLocaleDateString('en-IN', { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short' })}
              {' · '}{formatTime(next.startTimestamp)}–{formatTime(next.endTimestamp)}{' · '}{next.instructorName}
            </p>
          ) : <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">Browse upcoming classes and studio memberships.</p>}
          <div className="mt-5 flex flex-wrap gap-4 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            {next && <Link href={`/join/${encodeURIComponent(next.joinToken)}`} className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
              {next.isLiveNow ? 'Open live class' : 'View class pass'} <ArrowRight size={16} aria-hidden="true" />
            </Link>}
            <Link key={dashboard ? 'booking' : 'pricing'} className="underline-offset-4 hover:underline" href={dashboard ? '/portal?section=book' : '#pricing'}>Find a class</Link>
            <Link className="underline-offset-4 hover:underline" href={user ? '#weekly-schedule' : '#booked-week'}>Weekly schedule</Link>
          </div>
        </article>
        <article id="student-profile" className="scroll-mt-32 rounded-3xl border border-stone-200 p-5 dark:border-stone-800 sm:p-7">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-600 dark:text-stone-300"><UserRound size={18} aria-hidden="true" /> My profile</h2>
          <p className="mt-3 break-words text-xl font-semibold">{user?.fullName ?? dashboard?.student.fullName}</p>
          <p className="mt-1 break-all text-sm text-stone-600 dark:text-stone-300">{user?.email ?? dashboard?.student.email ?? dashboard?.student.mobilePhone}</p>
          {dashboard && <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">{dashboard.studio.name} · {dashboard.student.homeBranchName}</p>}
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            {(user || dashboard) && <Link className="underline-offset-4 hover:underline" href={user ? '#my-memberships' : '#learning'}>Memberships</Link>}
            {(user || dashboard) && <Link className="underline-offset-4 hover:underline" href={user ? '#payment-history' : '/portal?section=fees'}>Payments</Link>}
            {dashboard && <Link className="underline-offset-4 hover:underline" href="/portal?section=history">Attendance</Link>}
          </div>
        </article>
      </div>
      <nav aria-label="Student quick actions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {quickActions.map(({ title, detail, href, Icon }) => (
          <Link key={`${title}:${href}`} href={href} className="group flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 transition-colors hover:border-emerald-500 hover:bg-emerald-50 dark:border-stone-800 dark:bg-stone-900 dark:hover:border-emerald-600 dark:hover:bg-emerald-950">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"><Icon size={21} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span><span className="mt-0.5 block text-xs text-stone-600 dark:text-stone-300">{detail}</span></span>
            <ArrowRight size={16} className="shrink-0 text-emerald-700 group-hover:translate-x-0.5 dark:text-emerald-300" aria-hidden="true" />
          </Link>
        ))}
      </nav>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {metrics.map(({ title, value, detail, Icon }) => (
          <div key={title} className="rounded-2xl border border-stone-200 px-4 py-4 dark:border-stone-800 sm:px-5">
            <dt className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300"><Icon size={17} className="shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />{title}</dt>
            <dd className="mt-2 text-2xl font-semibold tabular-nums">{value}</dd>
            <dd className="mt-1 text-xs text-stone-600 dark:text-stone-400">{detail}</dd>
          </div>
        ))}
      </dl>
      <PracticeRewards stats={stats} historyHref={dashboard ? '/portal?section=history' : '#weekly-schedule'} />
    </section>
  );
}
