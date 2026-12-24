'use client';
import { Toast } from '@yogaos/ui';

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
const amount = (rupees: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(rupees);

export function AdmissionDecision({
  application,
  reload,
  compact = false,
  onDone,
}: {
  application: Application;
  reload: () => Promise<void>;
  compact?: boolean;
  /** Called after a review action succeeds, so the page can confirm it and move the workflow on. */
  onDone?: (action: string) => void;
}) {
  const { memberships, activeTenantId, token } = useAuth();
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const router = useRouter();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { id, status, feeMinor, checkoutInvoice } = application;
  const linked = checkoutInvoice?.status === 'VOID' ? null : checkoutInvoice;
  const approved = status === 'APPROVED';
  const invoiceId = linked?.status === 'PAID' && Number(linked.balanceDue) === 0 ? linked.id : undefined;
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
        onDone?.(action);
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
                    ? 'Invoice voided. Generate a replacement training invoice.'
                    : 'Generate this training application’s invoice for the student.'}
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
              {(!checkoutInvoice || checkoutInvoice.status === 'VOID') && access.collect && (
                <button
                  disabled={busy}
                  className={buttonStyle}
                  onClick={() => void act('INVOICE')}
                >
                  {checkoutInvoice?.status === 'VOID' ? 'Generate replacement invoice' : 'Generate training invoice'}
                </button>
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
      {!compact && <label className="block">
        Review note (optional)
        <input
          className={inputStyle}
          value={note}
          maxLength={500}
          disabled={busy}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>}
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <button className={buttonStyle} disabled={busy || !canConfirm} onClick={() => void act('CONFIRM')}>
            Confirm &amp; enroll
          </button>
        ) : compact ? (
          <button className={buttonStyle} disabled={busy} onClick={() => void act('APPROVE')}>Approve application</button>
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
        {!compact && !linked && (
          <button disabled={busy} className={secondaryStyle} onClick={() => void act('REJECT')}>
            Reject
          </button>
        )}
      </div>
      {compact && <details className="rounded-lg border border-stone-200 p-3 dark:border-stone-700">
        <summary className="cursor-pointer font-medium">More review options</summary>
        <label className="mt-3 block">Review note (optional)<input className={inputStyle} value={note} maxLength={500} disabled={busy} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="mt-3 flex flex-wrap gap-2">
          {!approved && <><button type="button" disabled={busy} className={secondaryStyle} onClick={() => void act('REVIEW')}>Mark in review</button><button type="button" disabled={busy} className={secondaryStyle} onClick={() => void act('WAITLIST')}>Waitlist</button></>}
          {!linked && <button type="button" disabled={busy} className={secondaryStyle} onClick={() => void act('REJECT')}>Reject</button>}
        </div>
      </details>}
      {error && (
        <Toast variant="error" onClose={() => setError('')}>{error}</Toast>
      )}
    </div>
  );
}
