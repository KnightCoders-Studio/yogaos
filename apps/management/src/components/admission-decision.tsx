'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/auth-context';
import { buttonStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { staffAccess } from '../lib/staff-access';

type Application = {
  id: string;
  status: string;
  studentId: string | null;
  feeMinor: number;
  fullName: string;
  checkoutInvoice: { id: string; invoiceNumber: string; status: string; balanceDue: number | string } | null;
};
export type PaidInvoice = {
  id: string;
  studentId: string;
  invoiceNumber: string;
  currency: string;
  amountPaid: number | string;
  balanceDue: number | string;
  academyCourseApplicationId: string | null;
};

const amount = (rupees: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(rupees);

export function AdmissionDecision({
  application,
  paidInvoices,
  reload,
}: {
  application: Application;
  paidInvoices: PaidInvoice[];
  reload: () => Promise<void>;
}) {
  const { memberships, activeTenantId, token } = useAuth();
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const router = useRouter();
  const [selection, setSelection] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { id, status, feeMinor, checkoutInvoice } = application;
  const linked = checkoutInvoice?.status === 'VOID' ? null : checkoutInvoice;
  const approved = status === 'APPROVED';
  const eligible = paidInvoices.filter(
    (i) =>
      i.studentId === application.studentId &&
      i.currency === 'INR' &&
      Number(i.balanceDue) === 0 &&
      Math.round(Number(i.amountPaid) * 100) >= feeMinor &&
      (!i.academyCourseApplicationId || i.academyCourseApplicationId === id) &&
      (!linked || linked.id === i.id),
  );
  const invoiceId = eligible.find((i) => i.id === (linked?.id || selection))?.id;
  const canConfirm = feeMinor === 0 || (access.collect && !!invoiceId);
  const path = '/management/admissions/course/' + id;
  useEffect(() => {
    if (window.location.hash === '#application-' + id)
      document.getElementById('application-' + id)?.scrollIntoView();
  }, [id]);

  async function act(action: string) {
    if (busy || !activeTenantId || !token) return;
    if (action === 'REJECT' && !window.confirm('Reject the application from ' + application.fullName + '?'))
      return;
    setBusy(true);
    setError('');
    try {
      if (action === 'INVOICE') {
        const invoice = await instituteRequest<{ id: string }>(
          path + '/invoice',
          token,
          activeTenantId,
          'POST',
        );
        router.push('/billing/invoices/' + invoice.id);
      } else {
        await instituteRequest(path, token, activeTenantId, 'PATCH', {
          action,
          note: note.trim() || undefined,
          invoiceId: action === 'CONFIRM' && feeMinor > 0 ? invoiceId : undefined,
        });
        setNote('');
        await reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the application.');
    } finally {
      setBusy(false);
    }
  }

  if (['CONFIRMED', 'REJECTED'].includes(status)) return null;
  return (
    <div className="mt-3 space-y-3 text-sm">
      {approved && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-amber-900">
          {feeMinor === 0 ? (
            <p>Free course. Confirm enrollment to give class access.</p>
          ) : (
            <>
              {linked ? (
                <p>
                  {linked.invoiceNumber} · {linked.status.replaceAll('_', ' ')} ·{' '}
                  {amount(Number(linked.balanceDue))} due
                </p>
              ) : (
                <p>
                  {checkoutInvoice
                    ? 'Invoice voided. Review any replacement with Billing.'
                    : 'Use a paid invoice or generate the course invoice for the student.'}
                </p>
              )}
              {linked && access.invoices && (
                <Link
                  className="inline-block font-semibold underline"
                  href={'/billing/invoices/' + linked.id}
                >
                  {Number(linked.balanceDue) > 0 ? 'Review & collect fees' : 'View paid invoice'}
                </Link>
              )}
              {!checkoutInvoice && access.collect && (
                <button
                  disabled={busy || !!selection}
                  className={buttonStyle}
                  onClick={() => void act('INVOICE')}
                >
                  Generate fee invoice
                </button>
              )}
              {!linked && !!eligible.length && (
                <label className="block">
                  Already paid at the studio?
                  <select
                    aria-label={'Paid invoice for ' + application.fullName}
                    className={inputStyle}
                    value={selection}
                    onChange={(e) => setSelection(e.target.value)}
                  >
                    <option value="">Choose a matching paid invoice</option>
                    {eligible.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} · {amount(Number(i.amountPaid))}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p>
                {canConfirm
                  ? 'Payment recorded. Confirm enrollment to give course access.'
                  : 'Enrollment requires a fully paid invoice.'}
              </p>
            </>
          )}
        </div>
      )}
      <label className="block">
        Review note (optional)
        <input
          className={inputStyle}
          value={note}
          maxLength={500}
          disabled={busy}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <button className={buttonStyle} disabled={busy || !canConfirm} onClick={() => void act('CONFIRM')}>
            Confirm &amp; enroll
          </button>
        ) : (
          [
            ['APPROVE', 'Approve application'],
            ['REVIEW', 'Mark in review'],
            ['WAITLIST', 'Waitlist'],
          ].map(([action, label]) => (
            <button
              key={action}
              className={action === 'APPROVE' ? buttonStyle : secondaryStyle}
              disabled={busy}
              onClick={() => void act(action)}
            >
              {label}
            </button>
          ))
        )}
        {!linked && (
          <button disabled={busy} className={secondaryStyle} onClick={() => void act('REJECT')}>
            Reject
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
