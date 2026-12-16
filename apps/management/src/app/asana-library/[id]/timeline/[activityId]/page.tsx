'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../../../../context/auth-context';
import { PracticeActivityEditor } from '../../../../../components/practice-activity-editor';

export default function AsanaTimelineEditorPage() {
  const { id, activityId } = useParams<{ id: string; activityId: string }>();
  const { token, activeTenantId } = useAuth();
  const [title, setTitle] = useState('');
  useEffect(() => {
    if (!token || !id) return;
    const c = getApiClient(); c.setAuthToken(token); if (activeTenantId) c.setTenantId(activeTenantId);
    c.getAsana(id).then((r: any) => setTitle((r.data ?? r).englishName)).catch(() => {});
  }, [id, token, activeTenantId]);
  return <PracticeActivityEditor id={activityId} linkedAsanaId={id} linkedAsanaTitle={title} />;
}
