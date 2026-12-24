'use client';

import { useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { startOwnerView } from '../../lib/owner-view';

/** Management sends the owner here with a short-lived view token after the #, which browsers never send to a server. */
export default function OwnerViewPage() {
  const [error, setError] = useState('');
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('view') ?? '';
    window.history.replaceState(null, '', window.location.pathname);
    if (!/^st_[a-f0-9]{64}$/.test(token)) { setError('This link is not complete.'); return; }
    getApiClient(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').getStudentPortalDashboard(token)
      .then((d) => {
        const journey = d.academyJourney === 'training' ? 'training' : 'student';
        startOwnerView({ studentId: d.student.id, fullName: d.student.fullName }, token, journey);
        // A full load, so every part of the page starts with this student.
        window.location.replace(`/${journey}`);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'The dashboard could not be opened.'));
  }, []);
  return error
    ? <p role="alert" className="py-8 text-sm text-red-700 dark:text-red-300">{error} Open the dashboard again from the Students page in Management.</p>
    : <p role="status" className="py-8 text-sm text-stone-500">Opening the student&rsquo;s dashboard…</p>;
}
