'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [devResetToken, setDevResetToken] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setDevResetToken(null);
    setLoading(true);

    try {
      const client = getApiClient();
      const res = await client.forgotPassword({ email, portal: 'MANAGEMENT' });
      setMessage(res.message);
      if (res.resetToken) {
        setDevResetToken(res.resetToken);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Forgot Password</CardTitle>
          <CardDescription>
            Enter your YogaOS account email to generate a password reset link.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded bg-red-50 p-3 text-sm font-medium text-red-800 border border-red-200">
                {error}
              </div>
            )}

            {message && (
              <div className="rounded bg-emerald-50 p-3 text-sm text-emerald-900 border border-emerald-200 space-y-2">
                <p>{message}</p>
                {devResetToken && (
                  <div className="pt-1 text-xs">
                    <p className="font-semibold">Local Dev Reset Link:</p>
                    <Link
                      href={`/reset-password?token=${encodeURIComponent(devResetToken)}`}
                      className="text-emerald-700 font-mono underline break-all"
                    >
                      /reset-password?token={devResetToken}
                    </Link>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teacher@studio.in"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <Button variant="primary" type="submit" className="w-full" disabled={loading}>
              {loading ? 'Generating Reset Link...' : 'Send Reset Link'}
            </Button>

            <p className="text-center text-xs text-stone-500 mt-4">
              Remembered your password?{' '}
              <Link href="/login" className="text-emerald-700 font-medium hover:underline">
                Back to Sign In
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
