'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Badge, Button } from '@yogaos/ui';

export default function Home() {
  const router = useRouter();
  const { user, isLoading, activeRole } = useAuth();

  useEffect(() => {
    if (!isLoading && user) {
      router.replace(activeRole==='INSTRUCTOR'||activeRole==='THERAPIST'?'/instructor':'/dashboard');
    }
  }, [user, isLoading, activeRole, router]);

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/80 via-white to-stone-50 dark:border-emerald-900/60 dark:from-emerald-950/50 dark:via-stone-900 dark:to-stone-950 p-8 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="success">Yoga Studio Management</Badge>
          <Badge variant="outline">Offline-First Class Conductor</Badge>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-stone-900">
          YogaOS Studio Platform
        </h1>
        <p className="max-w-2xl text-stone-600">
          Run your yoga studio end-to-end: multi-branch scheduling, student CRM &amp; encrypted health safety notes,
          waitlist-aware attendance, and the deterministic offline-first Automated Class Conductor.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link href="/register">
            <Button variant="primary" size="md">
              Create Studio Account
            </Button>
          </Link>
          <Link href="/login">
            <Button variant="outline" size="md">
              Sign In
            </Button>
          </Link>
          <Link href="/accept-invite">
            <Button variant="outline" size="md">
              Join with Invite Token
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Studio &amp; Student CRM</CardTitle>
              <Badge variant="success">Live</Badge>
            </div>
            <CardDescription>Multi-branch setup, team roles, leads, and encrypted health safety.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-stone-600">
              Manage physical branches, shala capacities, staff invitations, leads, and role-filtered health notes.
            </p>
            <Link href="/login" className="block">
              <Button variant="outline" size="sm" className="w-full">
                Open Studio Workspace
              </Button>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Schedules &amp; Attendance</CardTitle>
              <Badge variant="success">Live</Badge>
            </div>
            <CardDescription>Batches, FIFO waitlists, rapid roster, and kiosk check-in.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-stone-600">
              Prevent instructor double-bookings across studios, auto-promote waitlists, and check in walk-ins fast.
            </p>
            <Link href="/login" className="block">
              <Button variant="outline" size="sm" className="w-full">
                Manage Classes &amp; Rosters
              </Button>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Class Conductor</CardTitle>
              <Badge variant="warning">Offline-First Engine</Badge>
            </div>
            <CardDescription>Asana library, versioned sequences, and live guided classes.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-stone-600">
              Pre-cache media assets locally with SHA-256 verification and run deterministic wall-clock class flows.
            </p>
            <Link href="/login" className="block">
              <Button variant="outline" size="sm" className="w-full">
                Launch Conductor Workspace
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
