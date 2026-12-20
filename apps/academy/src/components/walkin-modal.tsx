'use client';

import React, { useState, useEffect } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type { BranchDetails, SessionDetails, StudentSummary } from '@yogaos/contracts';
import { Button } from '@yogaos/ui';
import { Zap, X } from 'lucide-react';

interface WalkInModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (summary: string) => void;
  defaultSessionId?: string;
}

export function WalkInModal({ open, onClose, onSuccess, defaultSessionId }: WalkInModalProps) {
  const [mode, setMode] = useState<'existing' | 'new'>('new');
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [sessions, setSessions] = useState<SessionDetails[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState(defaultSessionId || '');
  const [checkInNow, setCheckInNow] = useState(true);

  // New student fields
  const [fullName, setFullName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [email, setEmail] = useState('');
  const [homeBranchId, setHomeBranchId] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('Self / Front Desk');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [emergencyContactRelation, setEmergencyContactRelation] = useState('Family');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      try {
        const client = getApiClient();
        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
        const sevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

        const [branchList, sessionList, studentRes] = await Promise.all([
          client.getBranches(),
          client.getSessions({ startDate: startOfDay, endDate: sevenDays }),
          client.getStudents({ limit: 50 }),
        ]);

        setBranches(branchList);
        if (branchList.length > 0 && !homeBranchId) {
          setHomeBranchId(branchList[0].id);
        }
        const activeSessions = sessionList.filter((s) => s.status === 'SCHEDULED' || s.status === 'IN_PROGRESS');
        setSessions(activeSessions);
        if (!selectedSessionId && activeSessions.length > 0) {
          setSelectedSessionId(activeSessions[0].id);
        }
        setStudents(studentRes.students || []);
      } catch (err: any) {
        setError(err?.message || 'Failed to load walk-in data');
      }
    };
    load();
  }, [open]);

  if (!open) return null;

  const filteredStudents = students.filter((s) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      s.fullName.toLowerCase().includes(q) ||
      s.mobilePhone.toLowerCase().includes(q) ||
      (s.email || '').toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) {
      setError('Please select a class session.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const client = getApiClient();
      let studentId = selectedStudentId;
      let studentName = '';

      if (mode === 'new') {
        if (!homeBranchId) {
          setError('Create a studio branch first before registering walk-in students.');
          setSubmitting(false);
          return;
        }
        const createdStudent = await client.createStudent({
          homeBranchId,
          fullName: fullName.trim(),
          mobilePhone: mobilePhone.trim(),
          email: email.trim() || null,
          emergencyContactName: emergencyContactName.trim() || 'Front Desk Contact',
          emergencyContactPhone: (emergencyContactPhone || mobilePhone).trim(),
          emergencyContactRelation: emergencyContactRelation.trim() || 'Family',
          status: 'ACTIVE',
          initialConsent: {
            consentType: 'GENERAL_TERMS',
            version: '1.0',
            isAgreed: true,
          },
        });
        studentId = createdStudent.id;
        studentName = createdStudent.fullName;
      } else {
        if (!studentId) {
          setError('Please select an existing student.');
          setSubmitting(false);
          return;
        }
        studentName = students.find((s) => s.id === studentId)?.fullName || 'Student';
      }

      const booking = await client.createBooking({
        sessionInstanceId: selectedSessionId,
        studentId,
        source: 'FRONT_DESK',
        notes: 'Walk-in rapid desk booking',
      });

      if (checkInNow) {
        await client.markAttendance(booking.id, {
          status: 'ATTENDED',
          checkInMethod: 'FRONT_DESK_ROSTER',
        });
      }

      onSuccess(
        `${studentName} ${checkInNow ? 'registered, booked & checked in' : 'registered & booked'} successfully.`
      );
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Walk-in flow failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3 mb-4 dark:border-stone-800">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
              <Zap className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">60-Second Walk-In Desk</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">Register or pick student, book class &amp; check in.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-stone-800 dark:hover:text-stone-200 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="animate-fade-in mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1 dark:bg-stone-800">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`rounded-md py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer ${
              mode === 'new'
                ? 'bg-white text-emerald-800 shadow-xs dark:bg-stone-900 dark:text-emerald-300'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
            }`}
          >
            New Walk-In Student
          </button>
          <button
            type="button"
            onClick={() => setMode('existing')}
            className={`rounded-md py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer ${
              mode === 'existing'
                ? 'bg-white text-emerald-800 shadow-xs dark:bg-stone-900 dark:text-emerald-300'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
            }`}
          >
            Existing Student
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'new' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Priya Sharma"
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Mobile Phone</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    required
                    value={mobilePhone}
                    onChange={(e) => setMobilePhone(e.target.value)}
                    placeholder="+91 9876543210"
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="priya@example.com"
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Home Branch</label>
                  <select
                    value={homeBranchId}
                    onChange={(e) => setHomeBranchId(e.target.value)}
                    required
                    className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.city})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Emergency Contact</label>
                  <input
                    type="text"
                    required
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Emergency Phone</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={emergencyContactPhone}
                    onChange={(e) => setEmergencyContactPhone(e.target.value)}
                    placeholder="Same if omitted"
                    className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Relation</label>
                  <input
                    type="text"
                    required
                    value={emergencyContactRelation}
                    onChange={(e) => setEmergencyContactRelation(e.target.value)}
                    className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-stone-700">Search Student</label>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by name or phone..."
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              />
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                required
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="">-- Select Student --</option>
                {filteredStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.mobilePhone})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-stone-700">Select Class Session</label>
            {sessions.length === 0 ? (
              <p className="mt-1 text-xs text-amber-700 bg-amber-50 p-2 rounded border border-amber-200">
                No upcoming scheduled sessions found in the next 7 days. Schedule a batch first in Classes.
              </p>
            ) : (
              <select
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                required
                className="mt-1 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.classTypeName} — {new Date(s.startTimestamp).toLocaleString()} ({s.roomName})
                  </option>
                ))}
              </select>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-stone-700 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={checkInNow}
              onChange={(e) => setCheckInNow(e.target.checked)}
              className="rounded border-stone-300 text-emerald-600"
            />
            Mark as ATTENDED immediately upon booking
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={submitting || sessions.length === 0}>
              {submitting ? 'Processing...' : checkInNow ? 'Book & Check In' : 'Book Class'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
