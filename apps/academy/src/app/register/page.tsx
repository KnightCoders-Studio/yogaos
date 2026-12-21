'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../../context/auth-context';
import {type Journey,readJourney,saveJourney,safeApplication,journeyPath} from '../../lib/journey';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

export default function RegisterPage() {
  const router = useRouter();
  const { login,logout,user } = useAuth();
  const [journey,setJourney]=useState<Journey>('student');
  const [next,setNext]=useState<string|null>(null);
  useEffect(()=>{setJourney(readJourney());setNext(safeApplication(new URLSearchParams(window.location.search).get('next')));},[]);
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
      if(user)await logout();
      const previous=localStorage.getItem('yogaos_student_token');
      if(previous)await getApiClient().logoutStudentPortal(previous).catch(()=>{});
      localStorage.removeItem('yogaos_student_token');
      localStorage.removeItem('yogaos_student_profile');
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      const client = getApiClient(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1');
      await client.register({
        portal: 'ACADEMY',
        academyJourney:journey,
        fullName,
        email,
        phone: phone || undefined,
        password,
      });
      await login(email, password,journey);
      saveJourney(journey);
      router.replace(next||journeyPath(journey));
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
          <div className="mb-3 grid grid-cols-3 gap-2">{([['student','Student'],['training','YTTC training'],['careers','Teacher career']] as const).map(([j,label])=><button key={j} type="button" onClick={()=>setJourney(j)} className={`rounded-xl border p-2 text-xs font-semibold transition-all cursor-pointer ${j===journey?'border-emerald-700 bg-emerald-700 text-white shadow-xs':'border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800'}`}>{label}</button>)}</div><CardTitle className="font-serif text-2xl">{journey==='training'?'Create YTTC trainee account':journey==='careers'?'Create teacher career account':'Create student account'}</CardTitle>
          <CardDescription>
            Apply to yoga courses or teaching vacancies and track your applications.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div role="alert" className="rounded bg-red-50 p-3 text-sm font-medium text-red-800 border border-red-200">
                {error}
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="reg-name" className="text-xs font-medium text-stone-700">Full Name</label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Acharya Vikram Joshi"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="reg-email" className="text-xs font-medium text-stone-700">Email Address</label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vikram@yoga.in"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="reg-phone" className="text-xs font-medium text-stone-700">Mobile Phone (+91)</label>
              <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                id="reg-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="reg-password" className="text-xs font-medium text-stone-700">Password (8+ characters, with a letter and a number)</label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                pattern="(?=.*[A-Za-z])(?=.*[0-9]).{8,128}"
                title="Use at least 8 characters, including a letter and a number"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <Button variant="primary" type="submit" className="w-full" disabled={loading}>
              {loading ? 'Creating Account...' : 'Create Account'}
            </Button>

            <p className="text-center text-xs text-stone-500 mt-4">
              Already have an account?{' '}
              <Link href={`/login?mode=${journey}${next?`&next=${encodeURIComponent(next)}`:''}`} className="text-emerald-700 font-medium hover:underline">
                Sign In
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
