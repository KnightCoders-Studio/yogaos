'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, Button } from '@yogaos/ui';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import type { BatchDetails, BranchDetails, InstructorSummary } from '@yogaos/contracts';
import { BatchForm } from '../../../../../components/batch-form';

export default function EditBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: batchId } = use(params);
  const router = useRouter();
  const { activeTenantId, activeRole, token } = useAuth();

  const [batch, setBatch] = useState<BatchDetails | null>(null);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [instructors, setInstructors] = useState<InstructorSummary[]>([]);
  const [orgCurrency, setOrgCurrency] = useState('INR');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER';

  useEffect(() => {
    if (!activeTenantId || !batchId || !canManage) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const [loadedBatch, brList, instList, orgSettings] = await Promise.all([
          client.getBatch(batchId),
          client.getBranches(),
          client.getInstructors().catch(() => []),
          client.getOrganizationSettings().catch(() => null),
        ]);
        if (cancelled) return;
        setBatch(loadedBatch);
        setBranches(brList);
        setInstructors(instList);
        if (orgSettings?.currency) setOrgCurrency(orgSettings.currency);
      } catch (err: any) {
        if (!cancelled) setError(err.message || 'Failed to load batch details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTenantId, batchId, canManage]);

  if (!canManage) {
    return (
      <div className="mx-auto max-w-4xl py-8">
        <Card>
          <CardContent className="p-8 space-y-4">
            <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Permission Required
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Only Studio Owners and Managers can edit batches.
            </p>
            <Link href={`/classes/batches/${batchId}`}>
              <Button variant="outline">
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back to Batch Workspace
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {loading ? (
        <div className="space-y-4">
          <div className="h-8 w-64 animate-pulse rounded-lg bg-stone-200 dark:bg-stone-800" />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8 space-y-4">
              <div className="h-56 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-900" />
              <div className="h-48 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-900" />
            </div>
            <div className="lg:col-span-4 h-72 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-900" />
          </div>
        </div>
      ) : error || !batch ? (
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error || 'Batch not found.'}</span>
            </div>
            <Link href="/classes">
              <Button variant="outline">
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back to All Batches
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : batch.status === 'ARCHIVED' ? (
        <Card>
          <CardContent className="p-8 space-y-4">
            <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Archived Batch is Read-Only
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              <strong>{batch.name}</strong> has been archived and cannot be edited. Historical details and pricing packages remain viewable in the workspace.
            </p>
            <Link href={`/classes/batches/${batch.id}`}>
              <Button variant="outline">
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Return to Batch Workspace
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <BatchForm
          mode="edit"
          initialBatch={batch}
          branches={branches}
          instructors={instructors}
          currency={orgCurrency}
          cancelHref={`/classes/batches/${batch.id}`}
          onCancel={() => router.push(`/classes/batches/${batch.id}`)}
          onSaved={(updated) => router.push(`/classes/batches/${updated.id}?saved=updated`)}
        />
      )}
    </div>
  );
}
