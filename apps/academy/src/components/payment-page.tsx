'use client';

import Link from 'next/link';
import { useAuth } from '../context/auth-context';
import { useStudentProfile } from '../lib/student-profile';
import { cardStyle, secondaryStyle } from '../lib/institute-api';
import { useAcademyAccess } from './academy-access';
import { AcademyPaymentHistory } from './academy-payment-history';
import { PortalPaymentHistory } from './portal-payment-history';

/** The Payments (bills and what is due) and Receipts (payments received) pages. */
export function PaymentPage({ view }: { view: 'invoices' | 'receipts' }) {
  const { user, token: account } = useAuth();
  const { token } = useStudentProfile();
  const { role } = useAcademyAccess();
  if (token === undefined) return null;
  return <div className="space-y-5">
    {user && account ? <AcademyPaymentHistory key={account} token={account} view={view} /> : token ? <PortalPaymentHistory key={token} token={token} view={view} /> : <p className={cardStyle}>Payments open with the login your studio gave you when you joined as a student.</p>}
    {view === 'invoices' && token && <Link href={role === 'training' ? '/training' : '/student#v2-classes'} className={secondaryStyle}>{role === 'training' ? 'See YTTC courses' : 'See classes and pay fees'}</Link>}
  </div>;
}
