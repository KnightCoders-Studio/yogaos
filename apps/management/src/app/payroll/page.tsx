'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type {
  InstructorCompensationRow,
  InstructorPayModelType,
  PayrollOverviewResponse,
  TeacherPayoutDetails,
} from '@yogaos/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@yogaos/ui';
import {
  Banknote,
  CheckCircle2,
  Clock,
  Settings2,
  Users,
  Wallet,
} from 'lucide-react';

function getMonthInputValue(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthToRange(ym: string): { periodStart: string; periodEnd: string } {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const start = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
  return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

const PAY_LABEL: Record<InstructorPayModelType, string> = { PER_SESSION: 'Per class', HOURLY: 'Per hour', FIXED_MONTHLY: 'Monthly salary' };
const SLIP_LABEL: Record<TeacherPayoutDetails['status'], string> = { DRAFT: 'To pay', APPROVED: 'To pay', PAID: 'Paid', CANCELLED: 'Cancelled' };
const MODE_LABEL: Record<string, string> = { BANK_TRANSFER: 'Bank transfer', CASH: 'Cash' };

/** The month a payslip is for. The middle of the period is in that month in every timezone. */
function slipMonth(p: TeacherPayoutDetails): string {
  const middle = new Date((Date.parse(p.periodStart) + Date.parse(p.periodEnd)) / 2);
  return middle.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function rateOf(t: InstructorCompensationRow): number {
  return (t.payModel === 'HOURLY' ? t.hourlyRate : t.payModel === 'FIXED_MONTHLY' ? t.monthlySalary : t.perSessionRate) ?? 0;
}

export default function PayrollPage() {
  const { user, activeTenantId, activeRole, token } = useAuth();

  const [selectedMonth, setSelectedMonth] = useState<string>(getMonthInputValue());
  const [overview, setOverview] = useState<PayrollOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'teachers' | 'payouts'>('teachers');

  // Set Teacher Rate Modal
  const [rateTeacher, setRateTeacher] = useState<InstructorCompensationRow | null>(null);
  const [payModel, setPayModel] = useState<InstructorPayModelType>('PER_SESSION');
  const [rateValue, setRateValue] = useState<string>('');
  const [bankHint, setBankHint] = useState<string>('');
  const [savingRate, setSavingRate] = useState(false);

  // Generate Payslip Modal
  const [payoutTeacher, setPayoutTeacher] = useState<InstructorCompensationRow | null>(null);
  const [bonusAmount, setBonusAmount] = useState<string>('0');
  const [deductionAmount, setDeductionAmount] = useState<string>('0');
  const [payoutNotes, setPayoutNotes] = useState<string>('');
  const [creatingPayout, setCreatingPayout] = useState(false);

  // Mark Payout Paid Modal
  const [payModalItem, setPayModalItem] = useState<TeacherPayoutDetails | null>(null);
  const [payoutPayMode, setPayoutPayMode] = useState<'UPI' | 'BANK_TRANSFER' | 'CASH'>('BANK_TRANSFER');
  const [payoutRef, setPayoutRef] = useState('');
  const [payingPayout, setPayingPayout] = useState(false);

  // Cancel Payslip Modal
  const [cancelItem, setCancelItem] = useState<TeacherPayoutDetails | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const canManagePayroll = activeRole === 'OWNER' || activeRole === 'MANAGER';
  const canViewPage = canManagePayroll || activeRole === 'ACCOUNTANT';

  const loadOverview = useCallback(async () => {
    if (!activeTenantId || !token) return;
    try {
      setLoading(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const range = monthToRange(selectedMonth);
      const res = await client.getPayrollOverview(range);
      setOverview(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load payroll');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, selectedMonth]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const monthLabel = new Date(`${selectedMonth}-15T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const monthRunning = selectedMonth >= getMonthInputValue();

  const openRateModal = (t: InstructorCompensationRow) => {
    setRateTeacher(t);
    setPayModel(t.payModel);
    const current =
      t.payModel === 'HOURLY'
        ? t.hourlyRate
        : t.payModel === 'FIXED_MONTHLY'
        ? t.monthlySalary
        : t.perSessionRate;
    setRateValue(current !== null ? String(current) : '');
    setBankHint(t.bankAccountHint || '');
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateTeacher || !token || !activeTenantId) return;
    try {
      setSavingRate(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const num = Number(rateValue || 0);
      await client.updateTeacherCompensation(rateTeacher.instructorId, {
        payModel,
        hourlyRate: payModel === 'HOURLY' ? num : rateTeacher.hourlyRate,
        perSessionRate: payModel === 'PER_SESSION' ? num : rateTeacher.perSessionRate,
        monthlySalary: payModel === 'FIXED_MONTHLY' ? num : rateTeacher.monthlySalary,
        bankAccountHint: bankHint.trim() || null,
      });
      setSuccessMsg(`Updated pay rate for ${rateTeacher.fullName}.`);
      setRateTeacher(null);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to update compensation');
    } finally {
      setSavingRate(false);
    }
  };

  const handleCreatePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTeacher || !token || !activeTenantId) return;
    try {
      setCreatingPayout(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const range = monthToRange(selectedMonth);
      await client.createTeacherPayout({
        instructorId: payoutTeacher.instructorId,
        periodStart: range.periodStart,
        periodEnd: range.periodEnd,
        bonusAmount: Number(bonusAmount || 0),
        deductionAmount: Number(deductionAmount || 0),
        notes: payoutNotes.trim() || null,
      });
      setSuccessMsg(`Payslip for ${payoutTeacher.fullName} is ready. Pay the teacher, then press Mark paid.`);
      setPayoutTeacher(null);
      setBonusAmount('0');
      setDeductionAmount('0');
      setPayoutNotes('');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate payslip');
    } finally {
      setCreatingPayout(false);
    }
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalItem || !token || !activeTenantId) return;
    try {
      setPayingPayout(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.markTeacherPayoutPaid(payModalItem.id, {
        paymentMode: payoutPayMode,
        payoutReference: payoutRef.trim() || null,
      });
      setSuccessMsg(`${payModalItem.instructorName} is marked as paid.`);
      setPayModalItem(null);
      setPayoutRef('');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to mark payout paid');
    } finally {
      setPayingPayout(false);
    }
  };

  const handleCancelPayslip = async () => {
    if (!cancelItem || !token || !activeTenantId) return;
    try {
      setCancelling(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.cancelTeacherPayout(cancelItem.id);
      setSuccessMsg(`Payslip of ${cancelItem.instructorName} cancelled. You can make a new one.`);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel the payslip');
    } finally {
      setCancelItem(null);
      setCancelling(false);
    }
  };

  if (!user || !activeTenantId) {
    return (
      <div className="py-16 text-center text-sm text-stone-500">
        Please sign in to access Payroll.
      </div>
    );
  }

  if (!canViewPage) {
    return (
      <div className="py-16 text-center space-y-2">
        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
          Instructor View Available in Instructor Hub
        </h2>
        <p className="text-sm text-stone-500">
          Teachers can check their pay rates and payslips from Instructor Hub.
        </p>
        <Link href="/instructor">
          <Button variant="primary" size="sm">
            Go to Instructor Hub
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4 dark:border-stone-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 flex items-center gap-2">
            <Wallet className="h-6 w-6 text-emerald-600" />
            Teacher Payroll
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
            Money the studio pays to teachers. Student fees are in{' '}
            <Link href="/billing/invoices" className="font-semibold underline">Payments &amp; invoices</Link>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="salary-month" className="text-xs font-medium text-stone-600 dark:text-stone-400">
            Salary month
          </label>
          <input
            id="salary-month"
            type="month"
            value={selectedMonth}
            onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          />
        </div>
      </div>

      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <ol className="grid gap-2 text-xs text-stone-600 sm:grid-cols-4 dark:text-stone-300">
        {['Set the pay rate once', 'Attendance counts the classes', 'Create one payslip at month end', 'Pay the teacher, then Mark paid'].map((step, i) => (
          <li key={step} className="flex items-center gap-2 rounded-lg bg-stone-100 px-3 py-2 dark:bg-stone-800">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>

      {/* Salary of the chosen month: total = paid + still to pay */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([
          ['Total salary', (overview?.summary.totalPaidToTeachers ?? 0) + (overview?.summary.totalPendingTeacherPayouts ?? 0), monthRunning ? 'Estimate until the month ends' : 'Paid + still to pay', Users, 'text-stone-900 dark:text-stone-100'],
          ['Paid', overview?.summary.totalPaidToTeachers ?? 0, 'Payslips marked paid', CheckCircle2, 'text-emerald-700 dark:text-emerald-400'],
          ['Still to pay', overview?.summary.totalPendingTeacherPayouts ?? 0, 'Not marked paid yet', Clock, 'text-amber-700 dark:text-amber-400'],
        ] as const).map(([label, amount, hint, Icon, tone]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-500"><Icon className="h-4 w-4" />{label} · {monthLabel}</p>
              <p className={`mt-1 text-2xl font-extrabold ${tone}`}>{formatInr(amount)}</p>
              <p className="mt-1 text-xs text-stone-500">{hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3 dark:border-stone-800">
        <button
          type="button"
          onClick={() => setActiveTab('teachers')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'teachers'
              ? 'bg-emerald-600 text-white'
              : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
          }`}
        >
          Teachers ({overview?.teachers.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('payouts')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'payouts'
              ? 'bg-emerald-600 text-white'
              : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
          }`}
        >
          All payslips ({overview?.payouts.length ?? 0})
        </button>
        <Link href="/payroll/attendance" className="rounded-lg bg-stone-100 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300">
          Teacher Attendance
        </Link>
      </div>

      {/* TAB 1: TEACHER PAYROLL & RATES */}
      <div key={activeTab} className="animate-section-enter">
      {activeTab === 'teachers' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Salary for {monthLabel}</CardTitle>
            <CardDescription>
              Absent classes are not paid. One payslip per teacher for each month.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-950">
                  <tr>
                    <th className="px-4 py-3">Teacher</th>
                    <th className="px-4 py-3">Pay rate</th>
                    <th className="px-4 py-3">Classes</th>
                    <th className="px-4 py-3">Salary</th>
                    <th className="px-4 py-3">Status</th>
                    {canManagePayroll && <th className="px-4 py-3 text-right">Next step</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        Loading teacher payroll...
                      </td>
                    </tr>
                  ) : !overview || overview.teachers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        No active instructors found in this studio.
                      </td>
                    </tr>
                  ) : (
                    overview.teachers.map((t) => {
                      const rate = rateOf(t);
                      const slip = t.payslip;

                      return (
                        <tr key={t.instructorId} className="hover:bg-stone-50/50 dark:hover:bg-stone-900/40">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-stone-900 dark:text-stone-100">
                              {t.fullName}
                            </div>
                            <div className="text-xs text-stone-500">
                              {t.role} {t.bankAccountHint ? `• ${t.bankAccountHint}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-stone-900 dark:text-stone-100">{rate > 0 ? formatInr(rate) : 'Not set'}</div>
                            <div className="text-xs text-stone-500">{PAY_LABEL[t.payModel]}</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <span className="font-semibold">{t.periodSessionsCount}</span> classes (
                            {t.periodCompletedSessions} done) •{' '}
                            <span className="font-semibold">{t.periodTotalHours}</span> hrs
                            {(t.absentClasses > 0 || t.lateClasses > 0 || t.unmarkedClasses > 0) && (
                              <Link href="/payroll/attendance" className="mt-0.5 block text-stone-500 underline">
                                {[t.absentClasses && `${t.absentClasses} absent`, t.lateClasses && `${t.lateClasses} late`, t.unmarkedClasses && `${t.unmarkedClasses} not marked`].filter(Boolean).join(', ')}
                              </Link>
                            )}
                          </td>
                          <td className="px-4 py-3 font-bold text-stone-900 dark:text-stone-100">
                            {formatInr(slip ? slip.netAmount : t.estimatedPayAmount)}
                            {!slip && t.attendanceCut > 0 && (
                              <span className="block text-xs font-medium text-rose-700 dark:text-rose-400">{formatInr(t.attendanceCut)} cut for absence</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {!slip ? <Badge variant="outline">No payslip yet</Badge> : (
                              <Badge variant={slip.status === 'PAID' ? 'success' : 'warning'}>
                                {slip.status === 'PAID' ? 'Paid' : 'Payslip ready, not paid'}
                              </Badge>
                            )}
                          </td>
                          {canManagePayroll && (
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant={rate > 0 ? 'outline' : 'primary'}
                                  onClick={() => openRateModal(t)}
                                >
                                  <Settings2 className="h-3.5 w-3.5 mr-1" />
                                  {rate > 0 ? 'Change rate' : 'Set rate'}
                                </Button>
                                {rate > 0 && !slip && (t.payModel === 'FIXED_MONTHLY' || t.periodCompletedSessions > 0) && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => {
                                      setPayoutTeacher(t);
                                      setBonusAmount('0');
                                      setDeductionAmount('0');
                                      setPayoutNotes('');
                                    }}
                                  >
                                    <Banknote className="h-3.5 w-3.5 mr-1" />
                                    Create payslip
                                  </Button>
                                )}
                                {slip && slip.status !== 'PAID' && (
                                  <Button size="sm" variant="primary" onClick={() => { setPayModalItem(slip); setPayoutRef(''); }}>
                                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                    Mark paid
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 2: TEACHER PAYSLIPS & PAYOUTS */}
      {activeTab === 'payouts' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">All payslips</CardTitle>
            <CardDescription>
              Every month's payslips. If an unpaid payslip is wrong, cancel it and make a new one.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-950">
                  <tr>
                    <th className="px-4 py-3">Teacher</th>
                    <th className="px-4 py-3">Month</th>
                    <th className="px-4 py-3">Classes</th>
                    <th className="px-4 py-3">How it adds up</th>
                    <th className="px-4 py-3">Salary</th>
                    <th className="px-4 py-3">Status</th>
                    {canManagePayroll && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {!overview || overview.payouts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                        No payslips yet. Make one from the Teachers tab.
                      </td>
                    </tr>
                  ) : (
                    overview.payouts.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-semibold text-stone-900 dark:text-stone-100">
                          {p.instructorName}
                          <div className="text-[11px] font-normal text-stone-500">
                            {PAY_LABEL[p.payModelSnapshot]}, {formatInr(p.rateSnapshot)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {slipMonth(p)}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {p.sessionsCount} classes • {p.totalHours} hrs
                        </td>
                        <td className="px-4 py-3 text-xs">
                          Classes {formatInr(p.baseAmount)}
                          {p.bonusAmount > 0 && ` + bonus ${formatInr(p.bonusAmount)}`}
                          {p.deductionAmount > 0 && ` − deduction ${formatInr(p.deductionAmount)}`}
                        </td>
                        <td className="px-4 py-3 font-bold text-stone-900 dark:text-stone-100">
                          {formatInr(p.netAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              p.status === 'PAID'
                                ? 'success'
                                : p.status === 'CANCELLED'
                                ? 'destructive'
                                : 'warning'
                            }
                          >
                            {SLIP_LABEL[p.status]}
                          </Badge>
                          {p.paidAt && (
                            <div className="text-[11px] text-stone-500 mt-0.5">
                              {MODE_LABEL[p.paymentMode ?? ''] ?? p.paymentMode} {p.payoutReference ? `• ${p.payoutReference}` : ''}
                            </div>
                          )}
                        </td>
                        {canManagePayroll && (
                          <td className="px-4 py-3 text-right">
                            {p.status !== 'PAID' && p.status !== 'CANCELLED' && (
                              <div className="inline-flex items-center gap-2">
                                <Button size="sm" variant="outline" onClick={() => setCancelItem(p)}>Cancel</Button>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={() => {
                                    setPayModalItem(p);
                                    setPayoutRef('');
                                  }}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                  Mark paid
                                </Button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      </div>

      {/* MODAL 1: SET TEACHER COMPENSATION */}
      {rateTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-stone-900 dark:border dark:border-stone-800">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Set Pay Rate — {rateTeacher.fullName}
            </h2>
            <p className="text-xs text-stone-500 mt-1 mb-4">
              Configure how this instructor earns per session, per hour, or monthly.
            </p>
            <form onSubmit={handleSaveRate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Pay Model *
                </label>
                <select
                  value={payModel}
                  onChange={(e) => setPayModel(e.target.value as InstructorPayModelType)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                >
                  <option value="PER_SESSION">Per Class / Session (Flat Fee)</option>
                  <option value="HOURLY">Hourly Rate</option>
                  <option value="FIXED_MONTHLY">Fixed Monthly Salary</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  {payModel === 'HOURLY'
                    ? 'Hourly Rate (₹) *'
                    : payModel === 'FIXED_MONTHLY'
                    ? 'Monthly Salary (₹) *'
                    : 'Rate Per Class (₹) *'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={rateValue}
                  onChange={(e) => setRateValue(e.target.value)}
                  placeholder="e.g. 800"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  UPI ID / Bank Account Hint (Optional)
                </label>
                <input
                  type="text"
                  value={bankHint}
                  onChange={(e) => setBankHint(e.target.value)}
                  placeholder="e.g. priya@okicici or HDFC •••• 4321"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setRateTeacher(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={savingRate}>
                  {savingRate ? 'Saving...' : 'Save Rate'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: GENERATE TEACHER PAYSLIP */}
      {payoutTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-stone-900 dark:border dark:border-stone-800">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Payslip for {payoutTeacher.fullName}
            </h2>
            <p className="text-xs text-stone-500 mt-1 mb-4">
              {monthLabel} • {payoutTeacher.periodSessionsCount} classes ({payoutTeacher.periodTotalHours} hrs) • Salary {formatInr(payoutTeacher.estimatedPayAmount)}
              {payoutTeacher.attendanceCut > 0 && ` (${formatInr(payoutTeacher.attendanceCut)} already cut for ${payoutTeacher.absentClasses} absent)`}
              {payoutTeacher.unmarkedClasses > 0 && `. Classes without teacher attendance: ${payoutTeacher.unmarkedClasses}.`}
            </p>
            {monthRunning && (
              <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {monthLabel} is not over yet. Classes taken after this payslip will not be added to it, so it is better to make it at month end.
              </p>
            )}
            <form onSubmit={handleCreatePayout} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Bonus (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={bonusAmount}
                    onChange={(e) => setBonusAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Deduction (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={deductionAmount}
                    onChange={(e) => setDeductionAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50 p-3 text-sm font-bold text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                Amount to pay:{' '}
                {formatInr(
                  Math.max(
                    0,
                    payoutTeacher.estimatedPayAmount +
                      Number(bonusAmount || 0) -
                      Number(deductionAmount || 0)
                  )
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                  placeholder="e.g. December batch classes payout"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setPayoutTeacher(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={creatingPayout}>
                  {creatingPayout ? 'Creating...' : 'Create Payslip'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: MARK TEACHER PAYOUT PAID */}
      {payModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-stone-900 dark:border dark:border-stone-800">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Mark paid: {payModalItem.instructorName}
            </h2>
            <p className="text-sm font-semibold text-emerald-700 mt-1 mb-4">
              {slipMonth(payModalItem)} • {formatInr(payModalItem.netAmount)}
            </p>
            <p className="mb-4 rounded-lg bg-stone-100 p-3 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
              First send the money yourself. This only records it; no money is transferred from here.
            </p>
            <form onSubmit={handleMarkPaid} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  How did you pay? *
                </label>
                <select
                  value={payoutPayMode}
                  onChange={(e) => setPayoutPayMode(e.target.value as any)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                >
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT / IMPS)</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  UTR / reference (optional)
                </label>
                <input
                  type="text"
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  placeholder="e.g. UTR123456789"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setPayModalItem(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={payingPayout}>
                  {payingPayout ? 'Recording...' : 'Mark paid'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: CANCEL PAYSLIP */}
      {cancelItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="cancel-slip" className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl dark:border dark:border-stone-800 dark:bg-stone-900">
            <h2 id="cancel-slip" className="text-lg font-bold text-stone-900 dark:text-stone-100">Cancel this payslip?</h2>
            <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">
              {cancelItem.instructorName}, {slipMonth(cancelItem)}, {formatInr(cancelItem.netAmount)}. It has not been paid. You can make a corrected one afterwards.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCancelItem(null)}>Keep it</Button>
              <Button type="button" variant="danger" disabled={cancelling} onClick={() => void handleCancelPayslip()}>{cancelling ? 'Cancelling...' : 'Cancel payslip'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
