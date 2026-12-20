'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import {
  Button,
  Card,
  CardContent,
  StudentV2DashboardView,
  type StudentV2DashboardData,
} from '@yogaos/ui';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../../../context/auth-context';

export default function DelegatedStudentDashboardPage() {
  const params = useParams();
  const studentId = String(params?.id || '');
  const { activeTenantId, activeRole, token, user } = useAuth();

  const [dashboard, setDashboard] = useState<StudentV2DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isOwner = activeRole === 'OWNER';

  const loadDashboard = useCallback(async () => {
    if (!activeTenantId || !token || !studentId || !isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const data = await client.getDelegatedStudentDashboard(studentId);
      setDashboard(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load student dashboard.');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, studentId, isOwner]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (!user || !activeTenantId) {
    return (
      <div className="py-12 text-center text-sm text-stone-500 dark:text-stone-400">
        Sign in with your Owner account to view a student dashboard.
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="mx-auto max-w-2xl py-12">
        <Card>
          <CardContent className="p-6 text-center space-y-3">
            <AlertCircle className="h-8 w-8 text-rose-600 mx-auto" />
            <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Owner Access Required
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Delegated student dashboard access is restricted to Studio Owners.
            </p>
            <Link href="/students">
              <Button variant="outline" size="sm">
                Back to Students
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl py-2">
      <StudentV2DashboardView
        mode="OWNER_DELEGATED"
        dashboard={dashboard}
        loading={loading}
        error={error}
        onRetry={() => void loadDashboard()}
        onRefresh={() => void loadDashboard()}
        ownerActorName={user.fullName}
        profileHref={`/students/${studentId}`}
        ownerBackHref="/students"
        ownerLiveClassroomHref={(sessionId) => `/live/${sessionId}`}
        ownerAttendanceHref={(sessionId) => `/classes/sessions/${sessionId}/attendance`}
        ownerBatchHref={(batchId) => `/classes/batches/${batchId}`}
        onUpdateProfile={async (payload) => {
          const client = getApiClient();
          client.setAuthToken(token!);
          client.setTenantId(activeTenantId!);
          await client.updateStudent(studentId, payload as any);
          await loadDashboard();
        }}
      />
    </div>
  );
}
