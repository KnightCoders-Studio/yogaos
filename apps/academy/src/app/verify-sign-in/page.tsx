'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@yogaos/ui';

/** Opened from the "Confirm your sign-in" email sent when someone signs in from a new location. */
export default function VerifySignInPage() {
  const [state, setState] = useState<{ status: 'working' | 'ok' | 'error'; message: string }>({ status: 'working', message: 'Confirming your sign-in location…' });

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token')?.trim();
    if (!token) {
      setState({ status: 'error', message: 'This link is incomplete. Open the link from your email again.' });
      return;
    }
    getApiClient()
      .verifyLoginChallenge(token)
      .then((res) => setState({ status: 'ok', message: res.message }))
      .catch((err: unknown) => setState({ status: 'error', message: err instanceof Error ? err.message : 'This link is invalid or has expired.' }));
  }, []);

  return (
    <div className="mx-auto mt-12 max-w-md px-4">
      <Card>
        <CardHeader>
          <CardTitle>Confirm sign-in</CardTitle>
          <CardDescription>Security check for a new sign-in location.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p role={state.status === 'error' ? 'alert' : 'status'} className={state.status === 'error' ? 'text-red-600' : state.status === 'ok' ? 'text-emerald-700' : 'text-stone-600'}>
            {state.message}
          </p>
          {state.status !== 'working' && (
            <Link href="/login" className="text-sm font-medium underline">
              Go to sign in
            </Link>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
