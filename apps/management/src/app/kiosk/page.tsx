'use client';

import React from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button } from '@yogaos/ui';
import { Calendar, Users } from 'lucide-react';

export default function KioskRetiredPage() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Front-Desk Kiosk Retired</CardTitle>
          <CardDescription>
            YogaOS V2 records attendance directly per dated Batch session without booking-based kiosk check-in.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-stone-600 dark:text-stone-300">
          <p>
            Open any class in the <strong>Studio Calendar</strong> and click <strong>Attendance / Roster</strong> to mark Present, Absent, Late, or Excused for Batch-enrolled students.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/classes/schedule">
              <Button>
                <Calendar className="mr-1.5 h-4 w-4" />
                Open Studio Calendar
              </Button>
            </Link>
            <Link href="/classes">
              <Button variant="outline">
                <Users className="mr-1.5 h-4 w-4" />
                Manage Batches
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
