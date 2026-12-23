'use client';

import Link from 'next/link';
import { InventoryWorkspace } from '../../components/inventory-workspace';
import { useAuth } from '../../context/auth-context';
import { cardStyle } from '../../lib/institute-api';
import { staffAccess } from '../../lib/staff-access';

/** One stock for everything the studio owns: products for sale, YTTC kit, orders and counter sales. */
export default function InventoryPage() {
  const { user, token, activeTenantId, isLoading, memberships } = useAuth();
  if (isLoading) return <p>Verifying session…</p>;
  if (!user || !token || !activeTenantId) return <div className={cardStyle}>Sign in and select your institute. <Link href="/login" className="underline">Sign in</Link></div>;
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  return <div className="mx-auto max-w-[1500px]"><InventoryWorkspace key={activeTenantId + token} token={token} tenant={activeTenantId} canManage={access.store} canSell={access.shopOrders} /></div>;
}
