'use client';

import { useCallback, useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { SharedConductorDisplay } from '@yogaos/ui';

const POLL_MS = 2000;

/** The teacher's sequence player for a student in the video class; null until the teacher plays it. */
export function useClassPlayer(sessionId: string | null, studentToken: string | undefined | null) {
  const [on, setOn] = useState(false);
  const load = useCallback(async () => {
    const data = await getApiClient().getStudentLivePresentation(sessionId!, studentToken!);
    setOn(Boolean(data.active && data.display));
    if (!data.active || !data.display) throw new Error('Waiting for your teacher to play the sequence');
    return data.display;
  }, [sessionId, studentToken]);

  useEffect(() => { setOn(false); }, [sessionId]);
  // While it plays, the player itself keeps asking.
  useEffect(() => {
    if (!sessionId || !studentToken || on) return;
    const check = () => void load().catch(() => {});
    check();
    const timer = setInterval(check, POLL_MS);
    return () => clearInterval(timer);
  }, [sessionId, studentToken, on, load]);

  return on && sessionId ? <SharedConductorDisplay sessionId={sessionId} participant embedded pollMs={POLL_MS} load={load} /> : null;
}
