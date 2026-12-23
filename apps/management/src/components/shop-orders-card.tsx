'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { instituteRequest } from '../lib/institute-api';
import { staffAccess } from '../lib/staff-access';
import type { ShopOrdersData } from './shop-orders';

/** Dashboard reminder: student orders and refund requests that need an answer. */
export function ShopOrdersCard() {
  const { token, activeTenantId, memberships } = useAuth();
  const [waiting, setWaiting] = useState({ total: 0, late: 0, refunds: 0 });
  const allowed = staffAccess(memberships.find((m) => m.tenantId === activeTenantId)).shopOrders;
  useEffect(() => {
    if (!token || !activeTenantId || !allowed) return;
    let alive = true;
    instituteRequest<ShopOrdersData>('/institute/shop/orders', token, activeTenantId)
      .then(({ orders }) => { if (alive) setWaiting({ total: orders.filter((o) => o.status === 'PENDING').length, late: orders.filter((o) => o.late).length, refunds: orders.filter((o) => o.refunds.some((r) => r.status === 'PENDING')).length }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [token, activeTenantId, allowed]);
  if (!allowed || !(waiting.total + waiting.refunds)) return null;
  return <Link href="/inventory?tab=orders" className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-5 hover:border-amber-400 dark:border-amber-900 dark:bg-amber-950/20">
    <ShoppingBag className="h-5 w-5 shrink-0 text-amber-700" aria-hidden />
    <span className="min-w-0 flex-1"><strong className="block text-base text-stone-900 dark:text-stone-100">{[waiting.total && `${waiting.total} shop ${waiting.total === 1 ? 'order' : 'orders'} to confirm`, waiting.refunds && `${waiting.refunds} refund ${waiting.refunds === 1 ? 'request' : 'requests'}`].filter(Boolean).join(' · ')}</strong><span className="text-xs text-stone-600 dark:text-stone-400">{waiting.late ? `${waiting.late} waiting for more than 48 hours` : 'Students are waiting for your answer.'}</span></span>
    <span className="text-sm font-semibold text-amber-800 dark:text-amber-300">Open →</span>
  </Link>;
}
