'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, token: authToken, switchTenant, refreshProfile } = useAuth();
  const [inviteToken, setInviteToken] = useState(searchParams.get('token') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const client = getApiClient();
      if (authToken) client.setAuthToken(authToken);
      const res = await client.acceptInvite(inviteToken.trim());
      await refreshProfile();
      await switchTenant(res.tenantId);
      setSuccess(`Joined studio successfully with role ${res.role}! Redirecting...`);
      setTimeout(() => {
        router.push(res.role==='INSTRUCTOR'||res.role==='THERAPIST'?'/instructor':'/dashboard');
      }, 1000);
    } catch (err: any) {
      setError(err?.message || 'Failed to accept invitation. Check that the token is valid and not expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Accept Studio Invitation</CardTitle>
          <CardDescription>
            Join a yoga studio as an Instructor, Manager, or Receptionist using your invitation token.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!user ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Please sign in or register your global YogaOS account first, then return here to accept your invitation.
              </div>
              <div className="flex items-center gap-3">
                <Link href={`/login?next=${encodeURIComponent(`/accept-invite?token=${inviteToken}`)}`} className="flex-1">
                  <Button variant="primary" className="w-full">Sign In</Button>
                </Link>
                <Link href={`/register?next=${encodeURIComponent(`/accept-invite?token=${inviteToken}`)}`} className="flex-1">
                  <Button variant="outline" className="w-full">Register</Button>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleAccept} className="space-y-4">
              {error && (
                <div className="rounded bg-red-50 p-3 text-xs font-medium text-red-800 border border-red-200">
                  {error}
                </div>
              )}
              {success && (
                <div className="rounded bg-emerald-50 p-3 text-xs font-medium text-emerald-800 border border-emerald-200">
                  {success}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">Invitation Token</label>
                <input
                  type="text"
                  required
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste invitation token"
                  className="w-full rounded border border-stone-300 px-3 py-2 text-sm font-mono focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <Button variant="primary" type="submit" className="w-full" disabled={loading}>
                {loading ? 'Joining Studio...' : 'Accept & Join Studio'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-stone-500">Loading...</div>}>
      <AcceptInviteContent />
    </Suspense>
  );
}
