'use client';

import { useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type { StudentSelfProfile } from '@yogaos/contracts';
import { signInStorage } from './owner-view';

const CHANGED = 'yogaos-student-profile-changed';
/** Call after the name or photo was saved: the header, bottom bar and profile page load it again. */
export const profileChanged = () => window.dispatchEvent(new Event(CHANGED));

/** Name and photo of the signed-in student. `token` is undefined until it is known, null without a student login. */
export function useStudentProfile() {
  const [token, setToken] = useState<string | null | undefined>();
  const [profile, setProfile] = useState<StudentSelfProfile | null>(null);
  useEffect(() => {
    const sync = () => setToken(signInStorage.getItem('yogaos_student_token'));
    sync();
    window.addEventListener('yogaos-student-auth-changed', sync);
    return () => window.removeEventListener('yogaos-student-auth-changed', sync);
  }, []);
  useEffect(() => {
    setProfile(null);
    if (!token) return;
    let latest = 0;
    const load = () => { const id = ++latest; getApiClient().getStudentSelfProfile(token).then((p) => { if (id === latest) setProfile(p); }).catch(() => {}); };
    load();
    window.addEventListener(CHANGED, load);
    return () => { latest = -1; window.removeEventListener(CHANGED, load); };
  }, [token]);
  return { token, profile };
}
