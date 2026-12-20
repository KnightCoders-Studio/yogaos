'use client';

import React, { useState, useEffect } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { WalkInModal } from '../../components/walkin-modal';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import type { BookingDetails, BookingStatusType } from '@yogaos/contracts';

export default function BookingsOverviewPage() {
  const { activeTenantId, token } = useAuth();
  const [bookings, setBookings] = useState<BookingDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const limit = 25;
  const loadBookings = async (silent = false) => {
    if (!activeTenantId) return;
    try {
      if (!silent) setLoading(true);
      setError(null);
      const res = await client.getBookings({
        status: (selectedStatus as BookingStatusType) || undefined,
        page,
        limit,
      });
      setBookings(res.bookings);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load bookings');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyJoinLink = async (b: BookingDetails) => {
    if (!b.joinToken) return;
    const url = `${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/join/${b.joinToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(b.id);
      setSuccessMsg(`Copied magic join link for ${b.studentName}`);
      setTimeout(() => setCopiedId((prev) => (prev === b.id ? null : prev)), 2000);
    } catch {
      setSuccessMsg(`Student Join Link: ${url}`);
    }
  };

  useEffect(() => {
    loadBookings(bookings.length > 0);
  }, [activeTenantId, selectedStatus, page]);
  useLeoRefresh(() => loadBookings(true));

  const statusTabs: Array<{ value: string; label: string }> = [
    { value: '', label: `All (${total})` },
    { value: 'BOOKED', label: 'Booked' },
    { value: 'ATTENDED', label: 'Attended' },
    { value: 'NO_SHOW', label: 'No-Show' },
    { value: 'LATE_CANCEL', label: 'Late Cancel' },
    { value: 'CANCELLED', label: 'Cancelled' },
  ];

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="w-full py-2 sm:py-4 space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Studio Bookings &amp; Check-Ins
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            View all student class reservations, attendance records, and session rosters.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary" onClick={() => setWalkInOpen(true)}>
            + 60s Walk-In Check-In
          </Button>
          <Link href="/kiosk">
            <Button variant="outline">Kiosk Mode</Button>
          </Link>
          <Link href="/classes/schedule">
            <Button variant="outline">View Class Schedule</Button>
          </Link>
        </div>
      </div>

      {successMsg && (
        <div className="animate-fade-in rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 border border-emerald-200 flex justify-between items-center dark:bg-emerald-950/40 dark:border-emerald-800/60 dark:text-emerald-200">
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="rounded px-2 py-0.5 text-emerald-700 font-bold hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="animate-fade-in rounded-lg bg-red-50 p-3 text-sm text-red-800 border border-red-200 flex justify-between items-center dark:bg-red-950/40 dark:border-red-900/60 dark:text-red-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded px-2 py-0.5 text-red-700 font-bold hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/50 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Quick Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 p-1 dark:border-stone-800 dark:bg-stone-900/80">
          {statusTabs.map((tab) => {
            const active = selectedStatus === tab.value;
            return (
              <button
                key={tab.value || 'ALL'}
                type="button"
                onClick={() => {
                  setSelectedStatus(tab.value);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {loading && bookings.length > 0 && (
          <span className="animate-fade-in text-xs text-stone-500 dark:text-stone-400">
            Refreshing...
          </span>
        )}
      </div>

      {/* Bookings Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-stone-700 dark:text-stone-300">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-800/60 dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Class Session</th>
                  <th className="px-4 py-3 font-semibold">Timing</th>
                  <th className="px-4 py-3 font-semibold">Safety Caution</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Check-In</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {loading && bookings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-stone-500 dark:text-stone-400">
                      Loading bookings...
                    </td>
                  </tr>
                ) : bookings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-stone-500 dark:text-stone-400">
                      No bookings found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  bookings.map((b) => (
                    <tr
                      key={b.id}
                      className="transition-colors duration-150 hover:bg-stone-50/70 dark:hover:bg-stone-800/40"
                    >
                      <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                        <Link
                          href={`/students/${b.studentId}`}
                          className="text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          {b.studentName}
                        </Link>
                        <div className="text-xs text-stone-500 dark:text-stone-400">{b.studentPhone}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-stone-900 dark:text-stone-100">{b.className}</div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">{b.roomName}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-700 dark:text-stone-300">
                        <div className="font-medium text-stone-900 dark:text-stone-100">
                          {b.sessionStart
                            ? new Date(b.sessionStart).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                              })
                            : b.sessionDate}
                        </div>
                        <div className="text-stone-500 dark:text-stone-400">
                          {b.sessionStart &&
                            new Date(b.sessionStart).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {b.hasHealthCaution ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60">
                            ⚠️ CAUTION
                          </span>
                        ) : (
                          <span className="text-xs text-stone-400 dark:text-stone-500">Clear</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            b.status === 'ATTENDED'
                              ? 'success'
                              : b.status === 'CANCELLED'
                              ? 'outline'
                              : b.status === 'NO_SHOW' || b.status === 'LATE_CANCEL'
                              ? 'destructive'
                              : 'default'
                          }
                        >
                          {b.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-600 dark:text-stone-400">
                        {b.checkedInAt ? (
                          <div>
                            <span className="font-semibold text-stone-800 dark:text-stone-200">
                              {new Date(b.checkedInAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>{' '}
                            <span className="text-stone-400 dark:text-stone-500">
                              by {b.checkedInByUserName || 'Staff'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-stone-400 dark:text-stone-500">Not checked in</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {b.joinToken && b.status !== 'CANCELLED' && b.status !== 'LATE_CANCEL' && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleCopyJoinLink(b)}
                              >
                                {copiedId === b.id ? 'Copied ✓' : 'Join Link'}
                              </Button>
                              <Link href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/join/${b.joinToken}`} target="_blank">
                                <Button size="sm" variant="outline" title="Open student magic pass">
                                  ↗
                                </Button>
                              </Link>
                            </>
                          )}
                          <Link href={`/bookings/roster/${b.sessionInstanceId}`}>
                            <Button size="sm" variant="outline">
                              Roster
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {total > limit && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-4 py-3 text-xs text-stone-600 dark:border-stone-800 dark:text-stone-400">
              <span>
                Page {page} of {totalPages} • {total} booking{total === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ← Prev
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next →
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <WalkInModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onSuccess={(msg) => {
          setSuccessMsg(msg);
          loadBookings(true);
        }}
      />
    </div>
  );
}
