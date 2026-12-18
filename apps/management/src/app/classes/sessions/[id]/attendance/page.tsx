'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { Button, Card, CardContent } from '@yogaos/ui';
import { ArrowLeft, Video } from 'lucide-react';
import { useAuth } from '../../../../../context/auth-context';
import { SessionAttendancePanel } from '../../../../../components/session-attendance-panel';
import type { SessionDetails } from '@yogaos/contracts';

export default function SessionAttendancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: sessionId } = use(params);
  const { activeTenantId, activeRole, token } = useAuth();
  const [session, setSession] = useState<SessionDetails | null>(null);
  const [timezone, setTimezone] = useState('Asia/Kolkata');

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canMark =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'INSTRUCTOR' ||
    activeRole === 'THERAPIST';

  useEffect(() => {
    if (!activeTenantId || !sessionId) return;
    client
      .getSession(sessionId)
      .then(setSession)
      .catch(() => null);
    client
      .getOrganizationSettings()
      .then((org) => {
        if (org?.timezone) setTimezone(org.timezone);
      })
      .catch(() => null);
  }, [activeTenantId, sessionId]);

  return (
    <div className="mx-auto max-w-5xl space-y-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href={session?.batchId ? `/classes/batches/${session.batchId}?tab=calendar` : '/classes/schedule'}>
            <Button size="sm" variant="outline">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Calendar
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">
              Session Attendance &amp; Roster
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Batch-enrolled students eligible for this dated class session.
            </p>
          </div>
        </div>

        {session && session.deliveryMode !== 'OFFLINE' && session.status !== 'CANCELLED' && (
          <Link href={`/live/${session.id}`}>
            <Button size="sm" variant="outline">
              <Video className="mr-1.5 h-3.5 w-3.5" />
              Open Live Classroom
            </Button>
          </Link>
        )}
      </div>

      <Card>
        <CardContent className="p-5">
          <SessionAttendancePanel
            sessionId={sessionId}
            timezone={timezone}
            canMark={canMark}
          />
        </CardContent>
      </Card>
    </div>
  );
}
