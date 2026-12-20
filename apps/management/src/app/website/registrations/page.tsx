'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { OwnerRegistrationSummary } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@yogaos/ui';
import { CheckCircle2, RefreshCw, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../../../context/auth-context';

function formatMoney(amount: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

export default function WebsiteRegistrationsPage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [rows, setRows] = useState<OwnerRegistrationSummary[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const isOwner = activeRole === 'OWNER';

  const loadRows = useCallback(async () => {
    if (!token || !activeTenantId || !isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const data = await client.listOwnerWebsiteRegistrations();
      setRows(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load public registrations.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, isOwner]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const handleReview = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    if (!token || !activeTenantId || busyId) return;
    const reviewNote = window.prompt(
      decision === 'APPROVE' ? 'Optional approval note:' : 'Reason for rejection (optional):'
    );
    if (reviewNote === null) return;
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.reviewOwnerWebsiteRegistration(id, {
        decision,
        reviewNote: reviewNote || undefined,
      });
      setMessage(
        decision === 'APPROVE'
          ? 'Registration approved and Batch Enrollment activated.'
          : 'Registration rejected.'
      );
      await loadRows();
    } catch (err: any) {
      setError(err?.message || 'Failed to review registration.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefund = async (row: OwnerRegistrationSummary) => {
    if (!token || !activeTenantId || !row.payment || busyId) return;
    const remaining = Number((row.payment.amount - row.payment.refundedAmount).toFixed(2));
    const reason = window.prompt(`Enter refund reason (max ${formatMoney(remaining, row.payment.currency)}):`);
    if (!reason || reason.trim().length < 3) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.refundOwnerWebsiteRegistration(row.id, {
        reason: reason.trim(),
        amount: remaining,
      });
      setMessage(`Sandbox refund completed (${formatMoney(res.amount, row.payment.currency)}).`);
      await loadRows();
    } catch (err: any) {
      setError(err?.message || 'Failed to process refund.');
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading || loading) {
    return <div className="py-16 text-center text-sm text-stone-500">Loading registrations…</div>;
  }

  if (!isOwner) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            Owner Access Required
          </CardTitle>
          <CardDescription>
            Only the studio Owner can review public registrations, payments, and refunds.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const filtered =
    filter === 'ALL' ? rows : rows.filter((r) => r.registrationStatus === filter);

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 dark:border-stone-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Public Registrations &amp; Payments</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Review website registrations, verified payments, receipts, enrollment activation, and supported refunds.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/website">
            <Button variant="outline" size="sm">← Website Builder</Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => void loadRows()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs font-medium">
        {[
          'ALL',
          'PENDING_APPROVAL',
          'PENDING_PAYMENT',
          'APPROVED_ENROLLED',
          'PAYMENT_FAILED',
          'REJECTED',
          'CANCELLED',
        ].map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setFilter(status)}
            className={`shrink-0 rounded-full border px-3 py-1.5 transition-colors ${
              filter === status
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-stone-200 bg-white text-stone-700 hover:border-emerald-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300'
            }`}
          >
            {status.replaceAll('_', ' ')}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-stone-500">
            No public registrations match this filter yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => (
            <Card key={row.id}>
              <CardContent className="pt-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-stone-900 dark:text-stone-100">
                      {row.registrationReference}
                    </span>
                    <Badge
                      variant={
                        row.registrationStatus === 'APPROVED_ENROLLED'
                          ? 'success'
                          : row.registrationStatus === 'PAYMENT_FAILED' || row.registrationStatus === 'REJECTED'
                          ? 'destructive'
                          : 'outline'
                      }
                    >
                      {row.registrationStatus.replaceAll('_', ' ')}
                    </Badge>
                    {row.payment?.isSandbox && <Badge variant="outline">SANDBOX</Badge>}
                  </div>

                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {row.student.fullName} · {row.student.mobilePhone}
                    {row.student.email ? ` · ${row.student.email}` : ''}
                  </p>
                  <p className="text-stone-600 dark:text-stone-400">
                    <strong>Batch:</strong> {row.batch.name} ({row.batch.deliveryMode}) · {row.batch.branchName}
                    {row.package ? ` · Package: ${row.package.name}` : ''}
                  </p>
                  <p className="text-stone-600 dark:text-stone-400">
                    <strong>Fee:</strong> {formatMoney(row.expectedAmount, row.currency)}
                    {row.payment ? (
                      <>
                        {' '}· <strong>Payment:</strong> {row.payment.status}
                        {row.payment.receiptNumber ? ` · Receipt: ${row.payment.receiptNumber}` : ''}
                        {row.payment.refundedAmount > 0
                          ? ` · Refunded: ${formatMoney(row.payment.refundedAmount, row.payment.currency)}`
                          : ''}
                        {' '}· Recon: {row.payment.reconciliationStatus}
                      </>
                    ) : (
                      ' · No payment transaction (free batch)'
                    )}
                  </p>
                  {row.enrollment && (
                    <p className="text-emerald-700 font-medium">
                      Enrollment: {row.enrollment.status} ({row.enrollment.id.slice(0, 8)}…)
                    </p>
                  )}
                  {row.ownerReviewNote && (
                    <p className="text-stone-500">Review note: {row.ownerReviewNote}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {row.registrationStatus === 'PENDING_APPROVAL' && (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => void handleReview(row.id, 'APPROVE')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Approve
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => void handleReview(row.id, 'REJECT')}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1 text-rose-600" />
                        Reject
                      </Button>
                    </>
                  )}
                  {row.payment && row.payment.refundSupported && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === row.id}
                      onClick={() => void handleRefund(row)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      Sandbox Refund
                    </Button>
                  )}
                  {row.payment && !row.payment.isSandbox && row.payment.status === 'COMPLETED' && (
                    <span className="text-[11px] text-stone-500">
                      Refund unavailable (gateway not configured)
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
