'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type {
  InstructorCompensationRow,
  InstructorPayModelType,
  PayrollOverviewResponse,
  StudentFeeLedgerRow,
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
  GraduationCap,
  IndianRupee,
  Plus,
  Receipt,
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

export default function PayrollAndFeesPage() {
  const { user, activeTenantId, activeRole, token } = useAuth();

  const [selectedMonth, setSelectedMonth] = useState<string>(getMonthInputValue());
  const [overview, setOverview] = useState<PayrollOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'teachers' | 'payouts' | 'students'>('teachers');

  // Student filter
  const [studentSearch, setStudentSearch] = useState('');
  const [studentDueOnly, setStudentDueOnly] = useState(false);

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

  // Student Fee Challan Modal
  const [showChallanModal, setShowChallanModal] = useState(false);
  const [challanStudentId, setChallanStudentId] = useState('');
  const [challanTitle, setChallanTitle] = useState('Monthly Yoga Tuition Fee');
  const [challanAmount, setChallanAmount] = useState('');
  const [challanDueDate, setChallanDueDate] = useState('');
  const [creatingChallan, setCreatingChallan] = useState(false);

  // Collect Student Fee Modal
  const [collectTarget, setCollectTarget] = useState<StudentFeeLedgerRow | null>(null);
  const [collectInvoiceId, setCollectInvoiceId] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMode, setCollectMode] = useState<'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER'>('UPI');
  const [collectUtr, setCollectUtr] = useState('');
  const [collectingFee, setCollectingFee] = useState(false);

  const canManagePayroll = activeRole === 'OWNER' || activeRole === 'MANAGER';
  const canViewPage = canManagePayroll || activeRole === 'RECEPTIONIST';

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
      setError(err?.message || 'Failed to load payroll & fees overview');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, selectedMonth]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const filteredStudents = useMemo(() => {
    if (!overview) return [];
    const q = studentSearch.trim().toLowerCase();
    return overview.studentFees.filter((s) => {
      if (studentDueOnly && s.pendingDue <= 0) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.mobilePhone.toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
      );
    });
  }, [overview, studentSearch, studentDueOnly]);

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
      setSuccessMsg(`Generated payslip for ${payoutTeacher.fullName}.`);
      setPayoutTeacher(null);
      setBonusAmount('0');
      setDeductionAmount('0');
      setPayoutNotes('');
      setActiveTab('payouts');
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
      setSuccessMsg(`Marked payout to ${payModalItem.instructorName} as PAID.`);
      setPayModalItem(null);
      setPayoutRef('');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to mark payout paid');
    } finally {
      setPayingPayout(false);
    }
  };

  const handleCreateChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !activeTenantId || !challanStudentId) return;
    try {
      setCreatingChallan(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.createStudentFeeChallan({
        studentId: challanStudentId,
        title: challanTitle.trim(),
        amount: Number(challanAmount),
        dueDate: challanDueDate ? new Date(challanDueDate).toISOString() : null,
      });
      setSuccessMsg('Student fee challan issued successfully.');
      setShowChallanModal(false);
      setChallanAmount('');
      setChallanDueDate('');
      setActiveTab('students');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to issue fee challan');
    } finally {
      setCreatingChallan(false);
    }
  };

  const openCollectModal = (row: StudentFeeLedgerRow) => {
    setCollectTarget(row);
    const firstInv = row.openInvoices[0];
    setCollectInvoiceId(firstInv?.id || '');
    setCollectAmount(firstInv ? String(firstInv.balanceDue) : '');
    setCollectUtr('');
  };

  const handleCollectFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget || !token || !activeTenantId) return;
    try {
      setCollectingFee(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.collectStudentFee({
        studentId: collectTarget.studentId,
        invoiceId: collectInvoiceId || null,
        amount: Number(collectAmount),
        paymentMode: collectMode,
        utrReference: collectUtr.trim() || null,
      });
      setSuccessMsg(
        `Collected ${formatInr(Number(collectAmount))} from ${collectTarget.fullName} (Receipt #${res.receiptNumber || res.id}).`
      );
      setCollectTarget(null);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to collect fee');
    } finally {
      setCollectingFee(false);
    }
  };

  if (!user || !activeTenantId) {
    return (
      <div className="py-16 text-center text-sm text-stone-500">
        Please sign in to access Payroll &amp; Fees.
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
            Teacher Payroll &amp; Student Fees
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
            Manage instructor pay rates, monthly payouts &amp; payslips alongside student fee dues and collections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium text-stone-600 dark:text-stone-400">
            Pay Period:
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          />
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (overview && overview.studentFees.length > 0 && !challanStudentId) {
                setChallanStudentId(overview.studentFees[0].studentId);
              }
              setShowChallanModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Issue Student Fee
          </Button>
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

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-emerald-600" />
              Est. Teacher Payroll
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">
              {formatInr(overview?.summary.totalEstimatedTeacherPayroll ?? 0)}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              Paid: {formatInr(overview?.summary.totalPaidToTeachers ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-amber-500" />
              Pending Teacher Payouts
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">
              {formatInr(overview?.summary.totalPendingTeacherPayouts ?? 0)}
            </div>
            <p className="text-xs text-stone-500 mt-1">Approved / Draft payslips</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <IndianRupee className="h-4 w-4 text-emerald-600" />
              Student Fees Collected
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
              {formatInr(overview?.summary.totalStudentFeesCollected ?? 0)}
            </div>
            <p className="text-xs text-stone-500 mt-1">Total received payments</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <GraduationCap className="h-4 w-4 text-rose-600" />
              Student Pending Dues
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-rose-700 dark:text-rose-400">
              {formatInr(overview?.summary.totalStudentPendingDues ?? 0)}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {overview?.summary.studentsWithDuesCount ?? 0} student(s) with open dues
            </p>
          </CardContent>
        </Card>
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
          Teacher Payroll &amp; Rates ({overview?.teachers.length ?? 0})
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
          Payslips &amp; Payouts ({overview?.payouts.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'students'
              ? 'bg-emerald-600 text-white'
              : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
          }`}
        >
          Student Fees &amp; Dues ({overview?.studentFees.length ?? 0})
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
            <CardTitle className="text-lg">Instructor Compensation &amp; Session Breakdown</CardTitle>
            <CardDescription>
              Set per-class, hourly, or monthly salary rates and generate payslips from scheduled/completed sessions.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-950">
                  <tr>
                    <th className="px-4 py-3">Teacher / Instructor</th>
                    <th className="px-4 py-3">Pay Model &amp; Rate</th>
                    <th className="px-4 py-3">Period Sessions / Hrs</th>
                    <th className="px-4 py-3">Estimated Pay</th>
                    <th className="px-4 py-3">Paid / Pending</th>
                    {canManagePayroll && <th className="px-4 py-3 text-right">Actions</th>}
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
                      const rateDisplay =
                        t.payModel === 'HOURLY'
                          ? `${formatInr(t.hourlyRate ?? 0)} / hr`
                          : t.payModel === 'FIXED_MONTHLY'
                          ? `${formatInr(t.monthlySalary ?? 0)} / mo`
                          : `${formatInr(t.perSessionRate ?? 0)} / class`;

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
                            <Badge variant="outline" className="mr-1.5">
                              {t.payModel.replace('_', ' ')}
                            </Badge>
                            <span className="font-medium text-stone-900 dark:text-stone-100">
                              {rateDisplay}
                            </span>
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
                            {formatInr(t.estimatedPayAmount)}
                            {t.attendanceCut > 0 && (
                              <span className="block text-xs font-medium text-rose-700 dark:text-rose-400">{formatInr(t.attendanceCut)} cut for absence</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Paid: {formatInr(t.paidThisPeriodAmount)}
                            </div>
                            <div className="text-amber-600 dark:text-amber-400">
                              Pending: {formatInr(t.pendingPayoutAmount)}
                            </div>
                          </td>
                          {canManagePayroll && (
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openRateModal(t)}
                                >
                                  <Settings2 className="h-3.5 w-3.5 mr-1" />
                                  Set Rate
                                </Button>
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
                                  Generate Payslip
                                </Button>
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
            <CardTitle className="text-lg">Teacher Payslips &amp; Payout History</CardTitle>
            <CardDescription>
              Track approved and disbursed salary payouts with payment reference numbers.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-950">
                  <tr>
                    <th className="px-4 py-3">Instructor</th>
                    <th className="px-4 py-3">Period</th>
                    <th className="px-4 py-3">Work Snapshot</th>
                    <th className="px-4 py-3">Breakdown</th>
                    <th className="px-4 py-3">Net Pay</th>
                    <th className="px-4 py-3">Status</th>
                    {canManagePayroll && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {!overview || overview.payouts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                        No payslips generated yet. Go to "Teacher Payroll &amp; Rates" to create one.
                      </td>
                    </tr>
                  ) : (
                    overview.payouts.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-semibold text-stone-900 dark:text-stone-100">
                          {p.instructorName}
                          <div className="text-[11px] font-normal text-stone-500">
                            {p.payModelSnapshot.replace('_', ' ')} @ {formatInr(p.rateSnapshot)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {new Date(p.periodStart).toLocaleDateString()} –{' '}
                          {new Date(p.periodEnd).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {p.sessionsCount} classes • {p.totalHours} hrs
                        </td>
                        <td className="px-4 py-3 text-xs">
                          Base: {formatInr(p.baseAmount)}
                          {p.bonusAmount > 0 && ` + Bonus ${formatInr(p.bonusAmount)}`}
                          {p.deductionAmount > 0 && ` - Ded. ${formatInr(p.deductionAmount)}`}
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
                                : 'default'
                            }
                          >
                            {p.status}
                          </Badge>
                          {p.paidAt && (
                            <div className="text-[11px] text-stone-500 mt-0.5">
                              {p.paymentMode} {p.payoutReference ? `• ${p.payoutReference}` : ''}
                            </div>
                          )}
                        </td>
                        {canManagePayroll && (
                          <td className="px-4 py-3 text-right">
                            {p.status !== 'PAID' && p.status !== 'CANCELLED' ? (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  setPayModalItem(p);
                                  setPayoutRef('');
                                }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                Mark Paid
                              </Button>
                            ) : (
                              <span className="text-xs text-stone-400">Settled</span>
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

      {/* TAB 3: STUDENT FEES & PENDING DUES */}
      {activeTab === 'students' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search student name or mobile..."
                className="w-64 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
              />
              <button
                type="button"
                onClick={() => setStudentDueOnly((v) => !v)}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  studentDueOnly
                    ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                    : 'border-stone-300 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                }`}
              >
                {studentDueOnly ? 'Showing Pending Dues Only ✓' : 'Filter: Pending Dues Only'}
              </button>
            </div>
            <Link href="/billing">
              <Button variant="outline" size="sm">
                <Receipt className="h-3.5 w-3.5 mr-1.5" />
                Full Billing &amp; Invoices
              </Button>
            </Link>
          </div>

          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
                  <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-950">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Active Plan</th>
                      <th className="px-4 py-3">Total Billed</th>
                      <th className="px-4 py-3">Total Paid</th>
                      <th className="px-4 py-3">Pending Due</th>
                      <th className="px-4 py-3">Last Payment</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                          No student fee records match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((s) => (
                        <tr key={s.studentId}>
                          <td className="px-4 py-3">
                            <Link
                              href={`/students/${s.studentId}`}
                              className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                            >
                              {s.fullName}
                            </Link>
                            <div className="text-xs text-stone-500">
                              {s.mobilePhone} • {s.branchName}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {s.activePlanName ? (
                              <div>
                                <span className="font-medium text-stone-900 dark:text-stone-100">
                                  {s.activePlanName}
                                </span>
                                <Badge variant="outline" className="ml-1.5 text-[10px]">
                                  {s.membershipStatus}
                                </Badge>
                              </div>
                            ) : (
                              <span className="text-stone-400">No active plan</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-medium">{formatInr(s.totalInvoiced)}</td>
                          <td className="px-4 py-3 font-medium text-emerald-700 dark:text-emerald-400">
                            {formatInr(s.totalPaid)}
                          </td>
                          <td className="px-4 py-3">
                            {s.pendingDue > 0 ? (
                              <Badge variant="destructive">
                                Due: {formatInr(s.pendingDue)} ({s.unpaidInvoicesCount})
                              </Badge>
                            ) : (
                              <Badge variant="success">Settled ✓</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-stone-500">
                            {s.lastPaymentAt
                              ? `${new Date(s.lastPaymentAt).toLocaleDateString()} (${s.lastPaymentMode})`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant={s.pendingDue > 0 ? 'primary' : 'outline'}
                                onClick={() => openCollectModal(s)}
                              >
                                Collect Fee
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setChallanStudentId(s.studentId);
                                  setShowChallanModal(true);
                                }}
                              >
                                + Challan
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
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
              Generate Payslip — {payoutTeacher.fullName}
            </h2>
            <p className="text-xs text-stone-500 mt-1 mb-4">
              Period {selectedMonth} • {payoutTeacher.periodSessionsCount} classes ({payoutTeacher.periodTotalHours} hrs) • Base Pay {formatInr(payoutTeacher.estimatedPayAmount)}
              {payoutTeacher.attendanceCut > 0 && ` (${formatInr(payoutTeacher.attendanceCut)} already cut for ${payoutTeacher.absentClasses} absent)`}
              {payoutTeacher.unmarkedClasses > 0 && `. Classes without teacher attendance: ${payoutTeacher.unmarkedClasses}.`}
            </p>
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
                Net Payout:{' '}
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
              Disburse Payout — {payModalItem.instructorName}
            </h2>
            <p className="text-sm font-semibold text-emerald-700 mt-1 mb-4">
              Net Amount: {formatInr(payModalItem.netAmount)}
            </p>
            <form onSubmit={handleMarkPaid} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Payment Mode *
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
                  Transaction / UTR Reference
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
                  {payingPayout ? 'Recording...' : 'Confirm & Mark Paid'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: ISSUE STUDENT FEE CHALLAN */}
      {showChallanModal && overview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-stone-900 dark:border dark:border-stone-800">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Issue Student Fee Challan
            </h2>
            <p className="text-xs text-stone-500 mt-1 mb-4">
              Creates an invoice/fee due under the student&apos;s fee ledger and Student Portal.
            </p>
            <form onSubmit={handleCreateChallan} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Student *
                </label>
                <select
                  required
                  value={challanStudentId}
                  onChange={(e) => setChallanStudentId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                >
                  <option value="">Select student...</option>
                  {overview.studentFees.map((s) => (
                    <option key={s.studentId} value={s.studentId}>
                      {s.fullName} ({s.mobilePhone})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Fee Description *
                </label>
                <input
                  type="text"
                  required
                  value={challanTitle}
                  onChange={(e) => setChallanTitle(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={challanAmount}
                    onChange={(e) => setChallanAmount(e.target.value)}
                    placeholder="2500"
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={challanDueDate}
                    onChange={(e) => setChallanDueDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowChallanModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={creatingChallan}>
                  {creatingChallan ? 'Issuing...' : 'Issue Fee Challan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: COLLECT STUDENT FEE */}
      {collectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-stone-900 dark:border dark:border-stone-800">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Collect Fee — {collectTarget.fullName}
            </h2>
            <p className="text-xs text-stone-500 mt-1 mb-4">
              Pending balance: {formatInr(collectTarget.pendingDue)}
            </p>
            <form onSubmit={handleCollectFee} className="space-y-4">
              {collectTarget.openInvoices.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Apply to Open Invoice
                  </label>
                  <select
                    value={collectInvoiceId}
                    onChange={(e) => {
                      setCollectInvoiceId(e.target.value);
                      const found = collectTarget.openInvoices.find((i) => i.id === e.target.value);
                      if (found) setCollectAmount(String(found.balanceDue));
                    }}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  >
                    <option value="">Unlinked / Advance Payment (does not activate a package)</option>
                    {collectTarget.openInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Due {formatInr(inv.balanceDue)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Payment Mode *
                  </label>
                  <select
                    value={collectMode}
                    onChange={(e) => setCollectMode(e.target.value as any)}
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  UTR / Receipt Reference (Optional)
                </label>
                <input
                  type="text"
                  value={collectUtr}
                  onChange={(e) => setCollectUtr(e.target.value)}
                  placeholder="e.g. UPI ref"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setCollectTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={collectingFee}>
                  {collectingFee ? 'Recording...' : 'Record Fee Payment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
