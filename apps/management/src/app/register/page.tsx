'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

export default function RegisterPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const client = getApiClient(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1');
      await client.register({
        portal: 'MANAGEMENT',
        fullName,
        email,
        phone: phone || undefined,
        password,
      });
      await login(email, password);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err?.message || 'Registration failed. Please check inputs.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center py-6 animate-section-enter">
      <Card variant="elevated" className="w-full max-w-md rounded-3xl">
        <CardHeader>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
            YogaOS Management
          </p>
          <CardTitle className="font-serif text-2xl">Create Studio Owner Account</CardTitle>
          <CardDescription>
            For new institute owners. Existing instructors should sign in using the account approved by their institute.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded bg-red-50 p-3 text-sm font-medium text-red-800 border border-red-200">
                {error}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Acharya Vikram Joshi"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vikram@yoga.in"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Mobile Phone (+91)</label>
              <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Password (8+ characters, with a letter and a number)</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                pattern="(?=.*[A-Za-z])(?=.*[0-9]).{8,128}"
                title="Use at least 8 characters, including a letter and a number"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <Button variant="primary" type="submit" className="w-full" disabled={loading}>
              {loading ? 'Creating Account...' : 'Create Account'}
            </Button>

            <p className="text-center text-xs text-stone-500 mt-4">
              Already have an account?{' '}
              <Link href="/login" className="text-emerald-700 font-medium hover:underline">
                Sign In
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
