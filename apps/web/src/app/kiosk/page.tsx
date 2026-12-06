'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { BookingDetails } from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, Badge } from '@yogaos/ui';
import { CheckCircle2, Search, ArrowLeft } from 'lucide-react';

export default function SelfCheckInKioskPage() {
  const { activeTenantId, memberships, token } = useAuth();
  const [query, setQuery] = useState('');
  const [bookings, setBookings] = useState<BookingDetails[]>([]);
  const [loading, setLoading] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [checkedInSuccess, setCheckedInSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeOrg = memberships.find((m) => m.tenantId === activeTenantId);

  const loadBooked = useCallback(async () => {
    if (!activeTenantId || !token) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.getBookings({ status: 'BOOKED', limit: 100 });
      setBookings(res.bookings || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load today bookings');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token]);

  useEffect(() => {
    loadBooked();
  }, [loadBooked]);

  const handleCheckIn = async (booking: BookingDetails) => {
    if (!activeTenantId || !token) return;
    setCheckingInId(booking.id);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.markAttendance(booking.id, {
        status: 'ATTENDED',
        checkInMethod: 'KIOSK',
      });
      setCheckedInSuccess(`Namaste, ${booking.studentName}! You are checked in for ${booking.className || 'class'}.`);
      setQuery('');
      await loadBooked();
      setTimeout(() => setCheckedInSuccess(null), 5000);
    } catch (err: any) {
      setError(err?.message || 'Check-in failed. Please contact the front desk.');
    } finally {
      setCheckingInId(null);
    }
  };

  if (!activeTenantId) {
    return (
      <div className="py-16 text-center space-y-3">
        <p className="text-sm text-stone-600">Sign in with a Front Desk / Studio account to activate Kiosk Mode.</p>
        <Link href="/login">
          <Button variant="primary">Sign In</Button>
        </Link>
      </div>
    );
  }

  const trimmed = query.trim().toLowerCase();
  const matching = trimmed.length >= 2
    ? bookings.filter(
        (b) =>
          b.studentPhone.toLowerCase().includes(trimmed) ||
          b.studentName.toLowerCase().includes(trimmed)
      )
    : [];

  return (
    <div className="mx-auto max-w-2xl py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Badge variant="success" className="mb-1">Entrance Tablet Kiosk</Badge>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
            {activeOrg?.organizationName || 'YogaOS'} Self Check-In
          </h1>
          <p className="text-sm text-stone-500">Enter your mobile number or name to check in for class.</p>
        </div>
        <Link href="/bookings">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Desk View
          </Button>
        </Link>
      </div>

      {checkedInSuccess && (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900 shadow-sm">
          <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
          <div>
            <p className="font-bold text-base">Check-In Complete!</p>
            <p className="text-sm">{checkedInSuccess}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="text-lg">Find Your Reservation</CardTitle>
          <CardDescription>Type at least 2 digits of your phone number or letters of your name.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <Search className="h-5 w-5 text-stone-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. 9876543210 or Priya"
              className="w-full rounded-xl border border-stone-300 pl-11 pr-4 py-3 text-lg focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-xs text-stone-500 text-center py-4">Refreshing bookings...</p>
          ) : trimmed.length < 2 ? (
            <p className="text-xs text-stone-400 text-center py-6">
              {bookings.length} upcoming reservation(s) ready for check-in.
            </p>
          ) : matching.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900">
              No booked class found for &ldquo;{query}&rdquo;. Please check with the front desk.
            </div>
          ) : (
            <div className="space-y-3">
              {matching.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4"
                >
                  <div>
                    <p className="font-bold text-base text-stone-900">{b.studentName}</p>
                    <p className="text-xs text-stone-600 mt-0.5">
                      {b.className || 'Yoga Session'} • {b.roomName || 'Main Hall'}
                    </p>
                    {b.sessionStart && (
                      <p className="text-xs text-stone-500 mt-0.5">
                        {new Date(b.sessionStart).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="primary"
                    size="lg"
                    disabled={checkingInId === b.id}
                    onClick={() => handleCheckIn(b)}
                  >
                    {checkingInId === b.id ? 'Checking In...' : 'Tap to Check In'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
