'use client';

import React from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button } from '@yogaos/ui';
import { Calendar, Users } from 'lucide-react';

export default function BookingsRetiredPage() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Booking-First Workflow Retired</CardTitle>
          <CardDescription>
            YogaOS V2 uses Batch Enrollment and Session Attendance instead of per-session bookings.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-stone-600 dark:text-stone-300">
          <p>
            Enroll students once inside a Batch&apos;s <strong>Students</strong> tab, and mark attendance directly from the <strong>Calendar</strong> or <strong>Session Attendance</strong> view. Historical booking records remain preserved for audit and billing traceability.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/classes">
              <Button>
                <Users className="mr-1.5 h-4 w-4" />
                Go to Classes &amp; Batches
              </Button>
            </Link>
            <Link href="/classes/schedule">
              <Button variant="outline">
                <Calendar className="mr-1.5 h-4 w-4" />
                Open Studio Calendar
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
