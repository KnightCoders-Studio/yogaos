'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import type {
  SessionRoster,
  BookingDetails,
  WaitlistEntryDetails,
  StudentSummary,
} from '@yogaos/contracts';

export default function SessionRosterPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const sessionId = resolvedParams.id;

  const { activeTenantId, activeRole, token } = useAuth();
  const [roster, setRoster] = useState<SessionRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Student Search / Booking Modal
  const [showBookModal, setShowBookModal] = useState(false);
  const [isWaitlistMode, setIsWaitlistMode] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [searchResults, setSearchResults] = useState<StudentSummary[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<StudentSummary | null>(null);
  const [bookingNotes, setBookingNotes] = useState('');
  const [bookingMode, setBookingMode] = useState<'OFFLINE' | 'ONLINE'>('OFFLINE');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Cancellation Modal
  const [cancelBookingItem, setCancelBookingItem] = useState<BookingDetails | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Student class passes
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null);
  const [rosterFilter, setRosterFilter] = useState<'ALL' | 'ATTEMPTED' | 'PENDING' | 'MISSED'>('ALL');
  const [finalizingMissed, setFinalizingMissed] = useState(false);
  const [completingSession, setCompletingSession] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const [correction, setCorrection] = useState<BookingDetails | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'RECEPTIONIST' ||
    activeRole === 'INSTRUCTOR';

  const loadRoster = async (silent = false) => {
    if (!activeTenantId || !sessionId) return;
    try {
      if (!silent) setLoading(true);
      setError(null);
      const data = await client.getSessionRoster(sessionId);
      setRoster(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load session roster');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadRoster();
  }, [activeTenantId, sessionId]);

  // Search students for booking modal
  useEffect(() => {
    if (!activeTenantId || !showBookModal || studentSearch.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await client.getStudents({
          search: studentSearch.trim(),
          page: 1,
          limit: 8,
        });
        setSearchResults(res.students.filter((s) => s.status === 'ACTIVE'));
      } catch (err) {
        console.error('Failed to search students:', err);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [activeTenantId, showBookModal, studentSearch]);

  // Handle Book or Waitlist submit
  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) {
      setError('Please select an active student to proceed.');
      return;
    }

    try {
      setSubmittingBooking(true);
      setError(null);

      if (isWaitlistMode) {
        await client.joinWaitlist({
          sessionInstanceId: sessionId,
          studentId: selectedStudent.id,
          notes: bookingNotes || undefined,
        });
        setActionSuccess(`Added ${selectedStudent.fullName} to waitlist.`);
      } else {
        await client.createBooking({
          sessionInstanceId: sessionId,
          studentId: selectedStudent.id,
          attendanceMode:
            roster?.deliveryMode === 'ONLINE'
              ? 'ONLINE'
              : roster?.deliveryMode === 'HYBRID'
              ? bookingMode
              : 'OFFLINE',
          source: 'FRONT_DESK',
          notes: bookingNotes || undefined,
        });
        setActionSuccess(`Confirmed booking for ${selectedStudent.fullName}.`);
      }

      setShowBookModal(false);
      setSelectedStudent(null);
      setStudentSearch('');
      setBookingNotes('');
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to complete booking');
    } finally {
      setSubmittingBooking(false);
    }
  };

  // 1-Click Attendance Marking
  const handleMarkAttendance = async (
    bookingId: string,
    status: 'ATTENDED' | 'NO_SHOW' | 'LATE_CANCEL' | 'BOOKED',
    notes?: string
  ) => {
    if (busyBookingId) return;
    setError(null);
    setActionSuccess(null);
    setBusyBookingId(bookingId);
    try {
      await client.markAttendance(bookingId, {
        status,
        checkInMethod: notes ? 'MANUAL_OVERRIDE' : 'FRONT_DESK_ROSTER',
        notes,
      });
      setCorrection(null);
      setActionSuccess(notes ? 'Full attendance saved with the correction reason.' : `Attendance updated to ${status.replaceAll('_', ' ')}.`);
      await loadRoster(true);
    } catch (err: any) {
      setError(err.message || 'Failed to update attendance');
    } finally {
      setBusyBookingId(null);
    }
  };

  // Cancel Booking
  const handleCancelBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelBookingItem) return;

    try {
      setError(null);
      await client.cancelBooking(cancelBookingItem.id, {
        cancellationReason: cancelReason || undefined,
      });
      setCancelBookingItem(null);
      setCancelReason('');
      setActionSuccess('Booking cancelled. Review the waitlist to fill the available spot.');
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel booking');
    }
  };

  // Promote Waitlist Entry
  const handlePromoteWaitlist = async (waitlistId: string) => {
    try {
      setError(null);
      await client.promoteWaitlistEntry(waitlistId);
      setActionSuccess('Waitlist entry promoted to confirmed booking.');
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to promote waitlist entry');
    }
  };

  // Remove / Cancel Waitlist Entry
  const handleCancelWaitlist = async (waitlistId: string) => {
    if (!confirm('Remove this student from the waitlist?')) return;
    try {
      setError(null);
      await client.cancelWaitlist(waitlistId);
      setActionSuccess('Waitlist entry removed.');
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to remove from waitlist');
    }
  };

  const handleCopyJoinLink = async (booking: BookingDetails) => {
    if (!booking.joinToken) return;
    const url = `${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/join/${booking.joinToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedBookingId(booking.id);
      setActionSuccess(`Copied magic join link for ${booking.studentName}`);
      setTimeout(() => setCopiedBookingId((prev) => (prev === booking.id ? null : prev)), 2000);
    } catch {
      setActionSuccess(`Student Join Link: ${url}`);
    }
  };

  const handleFinalizeMissed = async () => {
    try {
      setFinalizingMissed(true);
      setError(null);
      const res = await client.finalizeMissedAttendance(sessionId);
      setActionSuccess(
        res.markedCount > 0
          ? `Marked ${res.markedCount} unchecked student(s) as No-Show (Missed).`
          : 'All booked students already checked in or settled.'
      );
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to mark missed students');
    } finally {
      setFinalizingMissed(false);
    }
  };

  const handleCheckOut = async (bookingId: string) => {
    setBusyBookingId(bookingId);
    try {
      setError(null);
      const res = await client.checkOutAttendance(bookingId, 'Desk Roster check-out');
      setActionSuccess(
        `Student checked out (${res.attendedMinutes} min • ${
          res.completionStatus === 'COMPLETED' ? 'Class Completed' : 'Left Early'
        }).`
      );
      await loadRoster(true);
    } catch (err: any) {
      setError(err.message || 'Failed to check out student');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCompleteSession = async () => {
    try {
      setCompletingSession(true);
      setError(null);
      const res = await client.completeSessionAttendance(sessionId);
      setActionSuccess(
        res.completedCount > 0
          ? `Completed full schedule for ${res.completedCount} checked-in student(s).`
          : 'No in-progress students waiting for completion.'
      );
      await loadRoster();
    } catch (err: any) {
      setError(err.message || 'Failed to complete session attendance');
    } finally {
      setCompletingSession(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto max-w-7xl px-4 py-12 text-center text-stone-500">
        Loading session roster...
      </div>
    );
  }

  if (!roster) {
    return (
      <div className="container mx-auto max-w-7xl px-4 py-12 text-center">
        <h2 className="text-lg font-bold text-stone-900">Session Not Found</h2>
        <Link href="/classes/schedule" className="mt-4 inline-block text-sm text-emerald-700 underline">
          Back to Schedule Calendar
        </Link>
      </div>
    );
  }

  const isFull = roster.availableCapacity <= 0;
  const ended = clock >= Date.parse(roster.endTimestamp);
  const canFinalize = roster.status !== 'CANCELLED' && clock >= Date.parse(roster.endTimestamp) + 15 * 60000;
  const open = !ended && ['SCHEDULED','IN_PROGRESS'].includes(roster.status);
  const checkInOpen = open && clock >= Date.parse(roster.startTimestamp) - 15 * 60000;

  return (
    <div className="w-full py-2 sm:py-4">
      {/* Breadcrumb */}
      <div className="mb-4">
        <Link href="/classes/schedule" className="text-xs font-semibold text-emerald-700 hover:underline">
          ← Back to Schedule Calendar
        </Link>
      </div>

      {actionSuccess && (
        <div className="mb-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800 border border-emerald-200 flex justify-between items-center">
          <span>{actionSuccess}</span>
          <button
            onClick={() => setActionSuccess(null)}
            className="text-emerald-700 font-bold hover:text-emerald-900"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-800 border border-red-200 flex justify-between items-center">
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            className="text-red-700 font-bold hover:text-red-900"
          >
            ×
          </button>
        </div>
      )}

      {/* Session Header Card */}
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">
              {roster.className} Roster & Check-In
            </h1>
            <Badge variant={roster.status === 'SCHEDULED' ? 'success' : 'outline'}>
              {roster.status}
            </Badge>
            <Badge
              variant={
                roster.deliveryMode === 'ONLINE'
                  ? 'success'
                  : roster.deliveryMode === 'HYBRID'
                  ? 'warning'
                  : 'outline'
              }
            >
              {roster.deliveryMode || 'OFFLINE'}
            </Badge>
            {roster.dropInPrice != null && roster.dropInPrice > 0 && (
              <Badge variant="outline">Drop-In ₹{roster.dropInPrice}</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {new Date(roster.startTimestamp).toLocaleDateString(undefined, { timeZone: roster.timezone,
              weekday: 'long',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}{' '}
            •{' '}
            {new Date(roster.startTimestamp).toLocaleTimeString([], { timeZone: roster.timezone,
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            -{' '}
            {new Date(roster.endTimestamp).toLocaleTimeString([], { timeZone: roster.timezone,
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            • 📍 {roster.roomName} ({roster.branchName}) • 🧘 {roster.instructorName}
          </p>
          {roster.deliveryMode !== 'OFFLINE' && (
            <p className="mt-1 text-xs text-emerald-700">
              📹 Private video room opens at class time.{' '}
              <Link href={`/live/${sessionId}`} className="underline font-semibold mr-2">
                Open classroom
              </Link>
            </p>
          )}
        </div>

        {canManage && open && (
          <div className="flex flex-wrap items-center gap-2">
            {activeRole !== 'RECEPTIONIST' && roster.deliveryMode !== 'OFFLINE' && (
              <Link href={`/live/${sessionId}`}>
                <Button variant="outline">🎥 Live Classroom</Button>
              </Link>
            )}
            {!isFull ? (
              <Button
                onClick={() => {
                  setIsWaitlistMode(false);
                  setBookingMode(roster.deliveryMode === 'ONLINE' ? 'ONLINE' : 'OFFLINE');
                  setShowBookModal(true);
                }}
              >
                + Book Student
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setIsWaitlistMode(true);
                  setShowBookModal(true);
                }}
              >
                + Add to Waitlist
              </Button>
            )}
          </div>
        )}
      </div>

      <p className="mb-4 rounded-lg bg-stone-100 p-3 text-sm dark:bg-stone-900">
        {roster.status === 'CANCELLED' ? 'This class was cancelled.' : ended
          ? 'Correct a missed check-in only after verifying full attendance. No-shows can be recorded 15 minutes after class.'
          : 'Studio check-in opens 15 minutes before class and closes at the end. Online attendance is recorded in the classroom.'}
        {roster.timezone && ' · ' + roster.timezone}
      </p>
      {correction && <div role="dialog" aria-modal="true" aria-label="Correct attendance" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
        <form className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5 dark:bg-stone-900"
          onSubmit={event => {
            event.preventDefault();
            const reason = String(new FormData(event.currentTarget).get('reason')).trim();
            if (!reason) { setError('Enter a reason for the correction.'); return; }
            void handleMarkAttendance(correction.id, 'ATTENDED', reason);
          }}>
          <h2 className="font-bold">Confirm full attendance</h2>
          <p className="text-sm">This records the full class for {correction.studentName} and updates their progress.</p>
          <label className="block text-sm">How was full attendance verified?
            <textarea name="reason" required autoFocus maxLength={500} className="mt-1 w-full rounded-lg border bg-transparent p-2" />
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!!busyBookingId}>Save correction</Button>
            <Button type="button" variant="outline" disabled={!!busyBookingId} onClick={() => {setCorrection(null);setError(null);}}>Cancel</Button>
          </div>
        </form>
      </div>}
      {/* Capacity & Attendance Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold text-stone-500 uppercase">
              Confirmed Bookings
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-stone-900">
              {roster.bookedCount} <span className="text-xs font-normal text-stone-400">/ {roster.capacity}</span>
            </div>
            <div className="text-xs text-stone-500 mt-1">
              {isFull ? (
                <span className="text-amber-700 font-semibold">Session Full</span>
              ) : (
                <span className="text-emerald-700 font-semibold">{roster.availableCapacity} spots remaining</span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold text-stone-500 uppercase">
              Attended Check-Ins
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-emerald-700">
              {roster.attendedCount}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              {roster.bookedCount > 0
                ? `${Math.round((roster.attendedCount / roster.bookedCount) * 100)}% check-in rate`
                : 'No bookings yet'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold text-stone-500 uppercase">
              Waitlist Queue
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-amber-600">
              {roster.waitlistCount}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              {roster.waitlistCount > 0 ? 'FIFO queue active' : 'Queue empty'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold text-stone-500 uppercase">
              Room Capacity
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-extrabold text-stone-900">
              {roster.capacity} mats
            </div>
            <div className="text-xs text-stone-500 mt-1">
              Room: {roster.roomName}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* SECTION 1: CONFIRMED ATTENDEES ROSTER */}
      <div className="mb-8">
        <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-stone-900">Class Roster &amp; Attendance Tracking</h2>
            <p className="text-xs text-stone-500">
              Track who attempted, who missed, and student streaks.
              {roster.trackingSummary && (
                <span className="ml-2 font-medium text-stone-700">
                  Attempted: {roster.trackingSummary.attemptedCount} • Pending:{' '}
                  {roster.trackingSummary.pendingCount} • Missed: {roster.trackingSummary.missedCount}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'ATTEMPTED', 'PENDING', 'MISSED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRosterFilter(tab)}
                className={`rounded px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  rosterFilter === tab
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                {tab === 'ALL'
                  ? `All (${roster.bookings.length})`
                  : tab === 'ATTEMPTED'
                  ? `Attempted (${roster.trackingSummary?.attemptedCount ?? 0})`
                  : tab === 'PENDING'
                  ? `Pending (${roster.trackingSummary?.pendingCount ?? 0})`
                  : `Missed (${roster.trackingSummary?.missedCount ?? 0})`}
              </button>
            ))}
            {canManage && activeRole !== 'RECEPTIONIST' && roster.status !== 'CANCELLED' && ended && (roster.trackingSummary?.inProgressCount ?? 0) > 0 && (
              <Button
                size="sm"
                variant="primary"
                onClick={handleCompleteSession}
                disabled={completingSession}
              >
                {completingSession
                  ? 'Completing...'
                  : `Complete Class (${roster.trackingSummary?.inProgressCount})`}
              </Button>
            )}
            {canManage && canFinalize && (roster.trackingSummary?.pendingCount ?? 0) > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleFinalizeMissed}
                disabled={finalizingMissed}
              >
                {finalizingMissed ? 'Updating...' : 'Mark Unchecked as Missed'}
              </Button>
            )}
          </div>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700 max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:block max-md:[&_tr]:py-3 max-md:[&_td]:block max-md:[&_td]:py-1 max-md:[&_td]:text-left max-md:[&_td]:break-words">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Safety Caution</th>
                    <th className="px-4 py-3">Booking Status</th>
                    <th className="px-4 py-3">Check-In Info</th>
                    {canManage && <th className="px-4 py-3 text-right">Attendance Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {(() => {
                    const filteredBookings = roster.bookings.filter((b) => {
                      if (rosterFilter === 'ALL') return true;
                      if (rosterFilter === 'ATTEMPTED') return b.trackingOutcome === 'ATTEMPTED';
                      if (rosterFilter === 'MISSED') return b.trackingOutcome === 'MISSED';
                      return b.trackingOutcome === 'UPCOMING';
                    });
                    if (filteredBookings.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                            {roster.bookings.length === 0
                              ? 'No students booked for this session yet. Click "+ Book Student" above to reserve a mat.'
                              : `No bookings match filter "${rosterFilter}".`}
                          </td>
                        </tr>
                      );
                    }
                    return filteredBookings.map((b) => {
                      const isAttended = b.status === 'ATTENDED';
                      const isCancelled = b.status === 'CANCELLED' || b.status === 'LATE_CANCEL' || roster.status === 'CANCELLED';
                      const isNoShow = b.status === 'NO_SHOW';
                      const isLateCancel = b.status === 'LATE_CANCEL';
                      const isComputedMissed = b.trackingOutcome === 'MISSED';

                      return (
                        <tr key={b.id} className="hover:bg-stone-50/50">
                          <td className="px-4 py-3 font-medium text-stone-900">
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/students/${b.studentId}`}
                                className="text-emerald-700 hover:underline"
                              >
                                {b.studentName}
                              </Link>
                              {b.notes?.startsWith('Free trial class') && (
                                <span
                                  className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700"
                                  title={b.notes}
                                >
                                  FREE TRIAL
                                </span>
                              )}
                              {(b.studentCurrentStreak ?? 0) > 0 && (
                                <span
                                  className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-700"
                                  title="Current consecutive attendance streak"
                                >
                                  🔥 {b.studentCurrentStreak}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-stone-600">{b.studentPhone}</td>
                          <td className="px-4 py-3">
                            {b.hasHealthCaution ? (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 border border-amber-200">
                                ⚠️ CAUTION
                              </span>
                            ) : (
                              <span className="text-xs text-stone-400">Clear</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant={
                                  b.completionStatus === 'IN_PROGRESS'
                                    ? 'warning'
                                    : b.completionStatus === 'LEFT_EARLY'
                                    ? 'outline'
                                    : isAttended
                                    ? 'success'
                                    : isCancelled
                                    ? 'outline'
                                    : isNoShow || isLateCancel || isComputedMissed
                                    ? 'destructive'
                                    : 'default'
                                }
                              >
                                {b.completionStatus === 'IN_PROGRESS'
                                  ? 'IN CLASS (Check-Out Due)'
                                  : b.completionStatus === 'LEFT_EARLY'
                                  ? 'LEFT EARLY'
                                  : isAttended
                                  ? 'COMPLETED ✓'
                                  : isComputedMissed && b.status === 'BOOKED'
                                  ? 'MISSED (Unchecked)'
                                  : b.status}
                              </Badge>
                              {b.attendanceMode && (
                                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
                                  {b.attendanceMode}
                                </span>
                              )}
                            </div>
                            {b.missReason && (
                              <div className="text-[11px] text-rose-600 mt-0.5">
                                {b.missReason}
                              </div>
                            )}
                            {isCancelled && b.cancellationReason && (
                              <div className="text-[11px] text-stone-400 mt-0.5">
                                Reason: {b.cancellationReason}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-stone-600">
                            {b.checkedInAt ? (
                              <div className="space-y-0.5">
                                <div>
                                  <span className="font-semibold text-stone-800">
                                    In {new Date(b.checkedInAt).toLocaleTimeString([], { timeZone: roster.timezone,
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>{' '}
                                  <span className="text-stone-400">by {b.checkedInByUserName || 'Staff'}</span>
                                </div>
                                {b.checkedOutAt && (
                                  <div className="text-stone-600">
                                    Out{' '}
                                    {new Date(b.checkedOutAt).toLocaleTimeString([], { timeZone: roster.timezone,
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}{' '}
                                    • {b.attendedMinutes ?? 0} min
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-stone-400">Not checked in</span>
                            )}
                          </td>
                          {canManage && (
                            <td className="px-4 py-3 text-right">
                              {!isCancelled ? (
                                <div className="inline-flex flex-wrap items-center gap-1.5">
                                  {!isAttended ? ended ? (
                                    <Button size="sm" disabled={!!busyBookingId} onClick={() => {setError(null);setCorrection(b);}}>Correct attendance</Button>
                                  ) : b.attendanceMode === 'ONLINE' || roster.deliveryMode === 'ONLINE' ? (
                                    <span className="text-xs">Online check-in</span>
                                  ) : checkInOpen ? (
                                    <Button
                                      size="sm"
                                      disabled={busyBookingId === b.id}
                                      onClick={() => handleMarkAttendance(b.id, 'ATTENDED')}
                                    >
                                      ✓ Check In
                                    </Button>
                                  ) : <span className="text-xs">Check-in closed</span> : (
                                    <>
                                      {b.completionStatus === 'IN_PROGRESS' && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={busyBookingId === b.id}
                                          onClick={() => handleCheckOut(b.id)}
                                        >
                                          Check Out
                                        </Button>
                                      )}
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busyBookingId === b.id}
                                        onClick={() => handleMarkAttendance(b.id, 'BOOKED')}
                                      >
                                        Revert
                                      </Button>
                                    </>
                                  )}
                                  {b.joinToken && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyJoinLink(b)}
                                        className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/50 transition-all duration-150 active:scale-[0.97] cursor-pointer"
                                        title="Copy student magic join link (no login required)"
                                      >
                                        {copiedBookingId === b.id ? 'Copied ✓' : 'Copy Join Link'}
                                      </button>
                                      <Link
                                        href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/join/${b.joinToken}`}
                                        target="_blank"
                                        className="rounded border border-stone-200 px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800 transition-all duration-150 active:scale-[0.97]"
                                        title="Open student join pass"
                                      >
                                        Open ↗
                                      </Link>
                                    </>
                                  )}
                                  {!isAttended && !isNoShow && (
                                    <>
                                      {canFinalize && <button
                                        disabled={busyBookingId === b.id}
                                        onClick={() => handleMarkAttendance(b.id, 'NO_SHOW')}
                                        className="rounded px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800 transition-all duration-150 active:scale-[0.97] cursor-pointer disabled:opacity-50"
                                      >
                                        No-Show
                                      </button>}
                                      {open && <><button
                                        disabled={busyBookingId === b.id}
                                        onClick={() => handleMarkAttendance(b.id, 'LATE_CANCEL')}
                                        className="rounded px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800 transition-all duration-150 active:scale-[0.97] cursor-pointer disabled:opacity-50"
                                      >
                                        Late Cancel
                                      </button>
                                      <button
                                        disabled={busyBookingId === b.id}
                                        onClick={() => setCancelBookingItem(b)}
                                        className="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 transition-all duration-150 active:scale-[0.97] cursor-pointer disabled:opacity-50"
                                      >
                                        Cancel
                                      </button></>}
                                    </>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-stone-400 italic">Cancelled</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* SECTION 2: WAITLIST QUEUE */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-stone-900">FIFO Waitlist Queue</h2>
            <p className="text-xs text-stone-500">
              Sequential priority order. When a spot is cancelled, position #1 is automatically promoted.
            </p>
          </div>
          <span className="text-xs text-stone-500 font-medium">
            {roster.waitlist.length} waiting
          </span>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="px-4 py-3">Queue Rank</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Waitlist Status</th>
                    <th className="px-4 py-3">Joined Time</th>
                    {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {roster.waitlist.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        No students currently on the waitlist.
                      </td>
                    </tr>
                  ) : (
                    roster.waitlist.map((w) => (
                      <tr key={w.id} className="hover:bg-stone-50/50">
                        <td className="px-4 py-3 font-bold text-stone-900">
                          #{w.priorityRank}
                        </td>
                        <td className="px-4 py-3 font-medium text-stone-900">
                          <Link
                            href={`/students/${w.studentId}`}
                            className="text-emerald-700 hover:underline"
                          >
                            {w.studentName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-stone-600">{w.studentPhone}</td>
                        <td className="px-4 py-3">
                          <Badge variant={w.status === 'WAITING' ? 'warning' : 'outline'}>
                            {w.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-stone-500">
                          {new Date(w.createdAt).toLocaleString()}
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 text-right">
                            {w.status === 'WAITING' && (
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handlePromoteWaitlist(w.id)}
                                >
                                  Promote to Spot
                                </Button>
                                <button
                                  onClick={() => handleCancelWaitlist(w.id)}
                                  className="text-xs text-red-600 hover:underline"
                                >
                                  Remove
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* BOOK / WAITLIST MODAL */}
      {showBookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="mb-1 text-lg font-bold text-stone-900">
              {isWaitlistMode ? 'Add Student to Waitlist' : 'Book Student into Session'}
            </h2>
            <p className="mb-4 text-xs text-stone-600">
              {isWaitlistMode
                ? 'Session is full. Student will be queued in FIFO order.'
                : `Reserving spot in ${roster.className} (${roster.availableCapacity} spots remaining).`}
            </p>

            <form onSubmit={handleBookingSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Search Active Student (by Name or Mobile) *
                </label>
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Type student name or phone..."
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />

                {/* Search Results Dropdown */}
                {searchResults.length > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-md border border-stone-200 bg-white shadow-lg divide-y divide-stone-100">
                    {searchResults.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => {
                          setSelectedStudent(s);
                          setStudentSearch(`${s.fullName} (${s.mobilePhone})`);
                          setSearchResults([]);
                        }}
                        className="cursor-pointer p-2.5 text-xs hover:bg-emerald-50 flex justify-between items-center"
                      >
                        <div>
                          <div className="font-semibold text-stone-900">{s.fullName}</div>
                          <div className="text-stone-500">{s.mobilePhone}</div>
                        </div>
                        {s.hasHealthAlert && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            ⚠️ CAUTION
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {selectedStudent && (
                  <div className="mt-2 rounded-md bg-stone-50 p-2.5 text-xs border border-stone-200 flex justify-between items-center">
                    <div>
                      <span className="font-bold text-stone-900">Selected: </span>
                      <span>{selectedStudent.fullName}</span> ({selectedStudent.mobilePhone})
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudent(null);
                        setStudentSearch('');
                      }}
                      className="text-stone-400 hover:text-stone-600 font-bold"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>

              {roster?.deliveryMode === 'HYBRID' && !isWaitlistMode && (
                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Attendance Mode *
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    {(['OFFLINE', 'ONLINE'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setBookingMode(m)}
                        className={`rounded-md border px-3 py-2 text-xs font-semibold cursor-pointer ${
                          bookingMode === m
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-stone-200 bg-white text-stone-600'
                        }`}
                      >
                        {m === 'OFFLINE' ? '🏢 Studio (Check-In/Out)' : '🎥 Online (Live Room)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Staff Notes (Optional)
                </label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="e.g. Drop-in payment received, Mat requested"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="mt-6 flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowBookModal(false);
                    setSelectedStudent(null);
                    setStudentSearch('');
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submittingBooking || !selectedStudent}>
                  {submittingBooking
                    ? 'Processing...'
                    : isWaitlistMode
                    ? 'Confirm Waitlist Queue'
                    : 'Confirm Booking'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CANCELLATION REASON MODAL */}
      {cancelBookingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-lg font-bold text-stone-900">Cancel Booking</h2>
            <p className="mb-4 text-xs text-stone-600">
              Cancel booking for <strong className="text-stone-900">{cancelBookingItem.studentName}</strong>. You can confirm a waitlisted student from the roster.
            </p>
            <form onSubmit={handleCancelBooking} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Cancellation Reason (Optional)
                </label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Student requested, Travel, unwell"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="mt-6 flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCancelBookingItem(null);
                    setCancelReason('');
                  }}
                >
                  Keep Booking
                </Button>
                <Button type="submit" variant="danger">
                  Confirm Cancellation
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
