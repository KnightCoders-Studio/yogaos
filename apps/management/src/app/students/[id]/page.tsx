'use client';

import { YttcEnrollCard } from '../../../components/yttc-enroll-card';
import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import { StudentLoginAccessModal } from '../../../components/student-login-access-modal';
import type {
  StudentDetails,
  StudentActivityDetails,
  BookingDetails,
  TaxInvoiceDetails,
  PaymentTransactionDetails,
  StudentTrackingResponse,
  BatchEnrollmentDetails,
  SessionAttendanceRecordDetails,
} from '@yogaos/contracts';

export default function StudentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const studentId = params?.id as string;
  const { activeTenantId, activeRole, token } = useAuth();

  const [student, setStudent] = useState<StudentDetails | null>(null);
  const [timeline, setTimeline] = useState<StudentActivityDetails[]>([]);
  const [bookings, setBookings] = useState<BookingDetails[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollmentDetails[]>([]);
  const [sessionAttendance, setSessionAttendance] = useState<SessionAttendanceRecordDetails[]>([]);
  const [trackingData, setTrackingData] = useState<StudentTrackingResponse | null>(null);
  const [trackingFilter, setTrackingFilter] = useState<'ALL' | 'ATTEMPTED' | 'MISSED' | 'UPCOMING'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showLoginAccessModal, setShowLoginAccessModal] = useState(false);

  // Billing & Payment state
  const [studentInvoices, setStudentInvoices] = useState<TaxInvoiceDetails[]>([]);
  const [studentPayments, setStudentPayments] = useState<PaymentTransactionDetails[]>([]);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedPaymentInvoiceId, setSelectedPaymentInvoiceId] = useState('');
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMode, setPayMode] = useState<any>('UPI');
  const [payUtr, setPayUtr] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const payableInvoices = studentInvoices.filter(
    (invoice) => ['ISSUED', 'PARTIALLY_PAID'].includes(invoice.status) && invoice.balanceDue > 0,
  );

  // Edit contact info state
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editEmergencyName, setEditEmergencyName] = useState('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState('');
  const [editEmergencyRelation, setEditEmergencyRelation] = useState('');
  const [editStatus, setEditStatus] = useState<any>('ACTIVE');

  // Health disclaimer update state (for authorized roles)
  const [showHealthModal, setShowHealthModal] = useState(false);
  const [injurySummary, setInjurySummary] = useState('');
  const [healthNotes, setHealthNotes] = useState('');
  const [pregnancyAlert, setPregnancyAlert] = useState(false);

  // Staff note state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const loadData = async () => {
    if (!activeTenantId || !studentId) return;
    try {
      setLoading(true);
      setError(null);
      const [studentData, timelineData, bookingsData, trackingRes, invoicesRes, paymentsRes, enrollmentsRes, attendanceRes] = await Promise.all([
        client.getStudent(studentId),
        client.getStudentTimeline(studentId),
        client.getStudentBookings(studentId).catch(() => []),
        client.getStudentTracking(studentId).catch(() => null),
        client.getInvoices({ studentId }).catch(() => []),
        client.getStudentPayments(studentId).catch(() => []),
        client.getStudentBatchEnrollments(studentId).catch(() => []),
        client.getStudentSessionAttendanceHistory(studentId).catch(() => []),
      ]);

      setStudent(studentData);
      setTimeline(timelineData);
      setBookings(bookingsData);
      setTrackingData(trackingRes);
      setBatchEnrollments(enrollmentsRes);
      setSessionAttendance(attendanceRes);
      if (invoicesRes) {
        setStudentInvoices(invoicesRes);
      }
      if (paymentsRes) {
        setStudentPayments(paymentsRes);
      }

      setEditPhone(studentData.mobilePhone || '');
      setEditEmail(studentData.email || '');
      setEditEmergencyName(studentData.emergencyContactName || '');
      setEditEmergencyPhone(studentData.emergencyContactPhone || '');
      setEditEmergencyRelation(studentData.emergencyContactRelation || '');
      setEditStatus(studentData.status || 'ACTIVE');

      if (studentData.healthDisclaimer) {
        setInjurySummary(studentData.healthDisclaimer.injurySummary || '');
        setHealthNotes(studentData.healthDisclaimer.healthNotes || '');
        setPregnancyAlert(studentData.healthDisclaimer.hasPregnancyAlert || false);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load student record');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTenantId, studentId]);

  const handleUpdateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await client.updateStudent(studentId, {
        mobilePhone: editPhone,
        email: editEmail || null,
        emergencyContactName: editEmergencyName,
        emergencyContactPhone: editEmergencyPhone,
        emergencyContactRelation: editEmergencyRelation,
        status: editStatus,
      });
      setIsEditingContact(false);
      setMessage('Contact and profile information successfully updated');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update contact info');
    }
  };

  const handleSaveHealth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await client.updateStudentHealth(studentId, {
        injurySummary: injurySummary || null,
        healthNotes,
        hasPregnancyAlert: pregnancyAlert,
        consentSigned: true,
      });
      setShowHealthModal(false);
      setMessage('Health disclaimer encrypted and securely updated');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update health disclaimer');
    }
  };

  const handleAddStaffNote = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await client.addStudentNote(studentId, {
        title: noteTitle,
        description: noteText,
      });
      setNoteTitle('');
      setNoteText('');
      setMessage('Staff note added to timeline');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to add staff note');
    }
  };

  const openPaymentModal = (invoice?: TaxInvoiceDetails) => {
    const selected = invoice ?? payableInvoices[0];
    setSelectedPaymentInvoiceId(selected?.id ?? '');
    setPayAmount(selected?.balanceDue ?? 0);
    setError(null);
    setShowPaymentModal(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payAmount <= 0) {
      setError('Please provide a positive payment amount');
      return;
    }
    const selectedInvoice = payableInvoices.find((invoice) => invoice.id === selectedPaymentInvoiceId);
    if (payableInvoices.length > 0 && !selectedInvoice) {
      setError('Select the invoice this payment settles. An unlinked receipt will not activate a plan.');
      return;
    }
    if (selectedInvoice && payAmount > selectedInvoice.balanceDue) {
      setError('Payment amount cannot exceed the selected invoice balance.');
      return;
    }
    try {
      setError(null);
      const res = await client.recordPayment({
        studentId,
        invoiceId: selectedInvoice?.id,
        amount: Number(payAmount),
        paymentMode: payMode,
        utrReference: payUtr || undefined,
        notes: payNotes || undefined,
        idempotencyKey: `pay-${studentId}-${Date.now()}`,
      });
      if (res) {
        setMessage(`Payment recorded successfully: Receipt #${res.receiptNumber || res.id}`);
        setShowPaymentModal(false);
        setSelectedPaymentInvoiceId('');
        setPayAmount(0);
        setPayUtr('');
        setPayNotes('');
        loadData();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to record payment');
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-12 text-center text-sm text-stone-500">
        Loading student record...
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-12 text-center">
        <h2 className="text-xl font-bold text-stone-900">Student Not Found</h2>
        <p className="mt-2 text-sm text-stone-600">{error || 'Could not find the requested student.'}</p>
        <Link href="/students" className="mt-4 inline-block">
          <Button variant="outline" size="sm">
            ← Back to Student Directory
          </Button>
        </Link>
      </div>
    );
  }

  const isFrontDesk = activeRole === 'RECEPTIONIST';

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8">
      {/* Breadcrumb & Navigation */}
      {showLoginAccessModal && (
        <StudentLoginAccessModal
          studentId={student.id}
          studentName={student.fullName}
          onClose={() => setShowLoginAccessModal(false)}
        />
      )}
      <div className="mb-4">
        <Link href="/students" className="text-xs font-medium text-emerald-700 hover:underline">
          ← Back to Students Directory
        </Link>
      </div>

      {message && (
        <div className="mb-6 rounded-md bg-emerald-50 p-4 text-sm text-emerald-800 border border-emerald-200">
          {message}
        </div>
      )}

      {error && (
        <div className="mb-6 rounded-md bg-rose-50 p-4 text-sm text-rose-800 border border-rose-200">
          {error}
        </div>
      )}

      {/* Student Profile Header */}
      <div className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-stone-900">{student.fullName}</h1>
              <Badge variant={student.status === 'ACTIVE' ? 'success' : 'default'}>
                {student.status}
              </Badge>
              <span className="text-xs text-stone-400 font-mono">ID: {student.id}</span>
            </div>
            <p className="text-xs text-stone-500 mt-1">
              Home Branch: <span className="font-medium text-stone-800">{student.homeBranchName}</span> | Registered on{' '}
              {new Date(student.createdAt).toLocaleDateString()}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeRole === 'OWNER' && (
              <Link href={`/students/${student.id}/dashboard`}>
                <Button variant="primary" size="sm">
                  Open Dashboard
                </Button>
              </Link>
            )}
            {activeRole === 'OWNER' && (
              <Button variant="outline" size="sm" onClick={() => setShowLoginAccessModal(true)}>
                Manage Login Access
              </Button>
            )}
            {!isEditingContact && (
              <Button variant="outline" size="sm" onClick={() => setIsEditingContact(true)}>
                Edit Contact Details
              </Button>
            )}
          </div>
        </div>

        {/* Health Alert Caution Banner (Non-clinical caution indicator) */}
        {student.hasHealthAlert && (
          <div className="mt-4 rounded-md bg-amber-50 border border-amber-200 p-3 flex items-start gap-3">
            <span className="text-lg">⚠️</span>
            <div>
              <span className="font-semibold text-xs text-amber-900 uppercase">
                Safety & Health Alert Flagged
              </span>
              <p className="text-xs text-amber-800 mt-0.5">
                {isFrontDesk
                  ? 'Caution: Physical restriction or injury has been flagged for this student. Notify the batch instructor prior to intense practice.'
                  : `Condition flagged: ${student.healthDisclaimer?.injurySummary || 'Physical restrictions noted'}. See detailed clinical narrative below.`}
              </p>
            </div>
          </div>
        )}
      </div>

      <YttcEnrollCard studentId={studentId} trainee={!!student.isYttcTrainee} />

      {/* Attendance Streak & Attempted vs Missed Tracking Summary */}
      {trackingData && (
        <div className="mb-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4">
              <div className="text-[11px] font-semibold uppercase text-stone-500">Current Streak</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-600">
                🔥 {trackingData.tracking.currentStreak}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                Best streak: {trackingData.tracking.bestStreak} classes
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="text-[11px] font-semibold uppercase text-stone-500">Attempted / Attended</div>
              <div className="mt-1 text-2xl font-extrabold text-emerald-700">
                {trackingData.tracking.attendedCount}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                {trackingData.tracking.attendanceRate}% consistency
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="text-[11px] font-semibold uppercase text-stone-500">Missed Classes</div>
              <div className="mt-1 text-2xl font-extrabold text-rose-700">
                {trackingData.tracking.missedCount}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                No-shows or unchecked past sessions
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="text-[11px] font-semibold uppercase text-stone-500">Upcoming Scheduled</div>
              <div className="mt-1 text-2xl font-extrabold text-stone-900">
                {trackingData.tracking.upcomingCount}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                {trackingData.tracking.totalScheduledCount} total scheduled
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {/* Left Column: Personal Info & Emergency Contact */}
        <div className="space-y-6">
          {/* Contact Details Card */}
          <Card>
            <CardHeader>
              <CardTitle>Contact Information</CardTitle>
              <CardDescription>Mutable mobile phone and email identifiers.</CardDescription>
            </CardHeader>
            <CardContent>
              {isEditingContact ? (
                <form onSubmit={handleUpdateContact} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Mobile Phone</label>
                    <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      required
                      className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Email Address</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">Student Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="TRIAL">TRIAL</option>
                      <option value="INACTIVE">INACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </div>

                  <div className="pt-2 border-t border-stone-200">
                    <span className="text-xs font-semibold text-stone-700">Emergency Contact</span>
                    <div className="mt-2 space-y-2">
                      <input
                        type="text"
                        value={editEmergencyName}
                        onChange={(e) => setEditEmergencyName(e.target.value)}
                        placeholder="Contact Name"
                        required
                        className="block w-full rounded border border-stone-300 px-2 py-1 text-xs"
                      />
                      <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                        type="tel"
                        value={editEmergencyPhone}
                        onChange={(e) => setEditEmergencyPhone(e.target.value)}
                        placeholder="Contact Phone"
                        required
                        className="block w-full rounded border border-stone-300 px-2 py-1 text-xs"
                      />
                      <input
                        type="text"
                        value={editEmergencyRelation}
                        onChange={(e) => setEditEmergencyRelation(e.target.value)}
                        placeholder="Relation (e.g. Spouse)"
                        required
                        className="block w-full rounded border border-stone-300 px-2 py-1 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setIsEditingContact(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" variant="primary" size="sm">
                      Save Changes
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3 text-sm">
                  <div>
                    <span className="text-xs text-stone-500 block">Mobile Phone</span>
                    <span className="font-medium text-stone-900">{student.mobilePhone}</span>
                  </div>
                  <div>
                    <span className="text-xs text-stone-500 block">Email Address</span>
                    <span className="font-medium text-stone-900">{student.email || 'Not provided'}</span>
                  </div>
                  <div>
                    <span className="text-xs text-stone-500 block">Gender</span>
                    <span className="font-medium text-stone-900">{student.gender || 'Not specified'}</span>
                  </div>
                  <div className="pt-3 border-t border-stone-100">
                    <span className="text-xs text-stone-500 block uppercase font-semibold">Emergency Contact</span>
                    <div className="mt-1">
                      <span className="font-medium text-stone-900">{student.emergencyContactName}</span>
                      <span className="text-stone-500 text-xs ml-1">({student.emergencyContactRelation})</span>
                      <div className="text-stone-600 text-xs">📞 {student.emergencyContactPhone}</div>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Signed Consents */}
          <Card>
            <CardHeader>
              <CardTitle>Consent & Liability Waivers</CardTitle>
              <CardDescription>Affirmative legal agreements on record.</CardDescription>
            </CardHeader>
            <CardContent>
              {student.consents && student.consents.length > 0 ? (
                <div className="space-y-2">
                  {student.consents.map((c) => (
                    <div key={c.id} className="rounded border border-stone-200 bg-stone-50 p-2 text-xs">
                      <div className="flex items-center justify-between font-medium text-stone-900">
                        <span>{c.consentType} (v{c.version})</span>
                        <Badge variant="success">Agreed</Badge>
                      </div>
                      <div className="text-stone-500 text-[11px] mt-1">
                        Signed: {new Date(c.agreedAt).toLocaleString()}
                        {c.ipAddress && ` | IP: ${c.ipAddress}`}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-stone-500">No consent agreements recorded yet.</div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Columns: Health Disclaimer (Redacted for Front Desk) & Activity Timeline */}
        <div className="lg:col-span-2 space-y-6">
          {/* Health Disclaimer & Privacy Card */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Health, Injuries & Physical Limitations</CardTitle>
                <CardDescription>
                  {isFrontDesk
                    ? 'Front-desk privacy mode: Clinical narratives restricted to instructors and managers.'
                    : 'Encrypted at rest with AES-256-GCM. Visible to instructors for injury prevention.'}
                </CardDescription>
              </div>
              {!isFrontDesk && (
                <Button variant="outline" size="sm" onClick={() => setShowHealthModal(true)}>
                  {student.healthDisclaimer ? 'Update Health Record' : '+ Add Health Disclaimer'}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {isFrontDesk ? (
                <div className="rounded-md border border-stone-200 bg-stone-50 p-4 text-xs text-stone-600">
                  <div className="font-medium text-stone-800 mb-1">🔒 Restricted Health Narrative</div>
                  <p>
                    In compliance with the student privacy architecture, sensitive medical narratives and surgery notes
                    are available exclusively to certified Yoga Instructors and Studio Managers.
                  </p>
                  <p className="mt-2 text-amber-800 font-medium">
                    Status: {student.hasHealthAlert ? '⚠️ CAUTION flag is active for this student.' : '✅ No restriction flag.'}
                  </p>
                </div>
              ) : student.healthDisclaimer ? (
                <div className="space-y-4">
                  {student.healthDisclaimer.injurySummary && (
                    <div>
                      <span className="text-xs font-semibold text-stone-500 block uppercase">Injury Summary</span>
                      <p className="text-sm font-medium text-stone-900 mt-0.5">
                        {student.healthDisclaimer.injurySummary}
                      </p>
                    </div>
                  )}

                  <div>
                    <span className="text-xs font-semibold text-stone-500 block uppercase">
                      Instructor Guidance & Notes (Decrypted)
                    </span>
                    <div className="mt-1 rounded bg-stone-50 p-3 text-sm text-stone-800 border border-stone-200 whitespace-pre-wrap font-sans">
                      {student.healthDisclaimer.healthNotes}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-stone-500 pt-2 border-t border-stone-100">
                    {student.healthDisclaimer.hasPregnancyAlert && (
                      <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-700 border border-rose-200">
                        🤰 Pregnancy Alert Active
                      </span>
                    )}
                    <span>
                      Last updated: {new Date(student.healthDisclaimer.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-stone-500">
                  No health or injury limitations recorded for this student.
                </div>
              )}
            </CardContent>
          </Card>

          {/* V2 Batch Enrollments & Session Attendance */}
          <Card>
            <CardHeader>
              <CardTitle>Batch Enrollments &amp; Session Attendance</CardTitle>
              <CardDescription>
                Active and historical Batch enrollments and dated session attendance records.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {batchEnrollments.length === 0 ? (
                <p className="text-xs text-stone-500">No batch enrollments on record.</p>
              ) : (
                <div className="divide-y divide-stone-100 text-xs">
                  {batchEnrollments.map((enr) => (
                    <div key={enr.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Link
                          href={`/classes/batches/${enr.batchId}?tab=students`}
                          className="font-semibold text-emerald-700 hover:underline"
                        >
                          {enr.batchName}
                        </Link>
                        <span className="ml-2 text-stone-500">
                          {enr.branchName} · Enrolled {new Date(enr.enrolledAt).toLocaleDateString()}
                        </span>
                      </div>
                      <Badge
                        variant={
                          enr.status === 'ACTIVE'
                            ? 'success'
                            : enr.status === 'PAUSED'
                            ? 'warning'
                            : enr.status === 'CANCELLED'
                            ? 'destructive'
                            : 'default'
                        }
                      >
                        {enr.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              {sessionAttendance.length > 0 && (
                <div className="border-t border-stone-200 pt-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Recent Session Attendance ({sessionAttendance.length})
                  </p>
                  <div className="divide-y divide-stone-100 text-xs">
                    {sessionAttendance.slice(0, 10).map((att) => (
                      <div key={att.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-stone-900">
                            {att.sessionDate || new Date(att.recordedAt).toLocaleDateString()}
                          </span>
                          <span className="ml-2 text-stone-600">
                            {att.sessionTitle || att.batchName || 'Class Session'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              att.status === 'PRESENT'
                                ? 'success'
                                : att.status === 'ABSENT'
                                ? 'destructive'
                                : att.status === 'LATE'
                                ? 'warning'
                                : 'default'
                            }
                          >
                            {att.status}
                          </Badge>
                          <Link
                            href={`/classes/sessions/${att.sessionInstanceId}/attendance`}
                            className="text-emerald-700 hover:underline"
                          >
                            Session →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Historical Legacy Class Bookings & Tracking */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle>Class Tracking: Attempted vs Missed</CardTitle>
                <CardDescription>
                  Scheduled sessions, check-ins, missed classes &amp; magic join links.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'ATTEMPTED', 'MISSED', 'UPCOMING'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTrackingFilter(tab)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      trackingFilter === tab
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {tab === 'ALL'
                      ? `All (${trackingData?.records.length ?? bookings.length})`
                      : tab === 'ATTEMPTED'
                      ? `Attempted (${trackingData?.tracking.attendedCount ?? 0})`
                      : tab === 'MISSED'
                      ? `Missed (${trackingData?.tracking.missedCount ?? 0})`
                      : `Upcoming (${trackingData?.tracking.upcomingCount ?? 0})`}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {(() => {
                const records = trackingData?.records ?? [];
                const filteredRecords =
                  trackingFilter === 'ALL'
                    ? records
                    : records.filter((r) => r.trackingOutcome === trackingFilter);

                if (records.length === 0 && bookings.length === 0) {
                  return (
                    <div className="py-6 text-center text-xs text-stone-500">
                      No class bookings on record for this student.
                    </div>
                  );
                }

                if (filteredRecords.length === 0) {
                  return (
                    <div className="py-6 text-center text-xs text-stone-500">
                      No classes match the selected filter ({trackingFilter.toLowerCase()}).
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-stone-100">
                    {filteredRecords.map((r) => (
                      <div key={r.bookingId} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-stone-900">{r.className}</div>
                          <div className="text-stone-500 text-[11px]">
                            {new Date(r.startTimestamp).toLocaleString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            • {r.roomName} • {r.instructorName}
                          </div>
                          {r.missReason && (
                            <div className="text-rose-700 text-[11px] mt-0.5 font-medium">
                              Missed: {r.missReason}
                            </div>
                          )}
                          {r.checkedInAt && (
                            <div className="text-emerald-700 text-[10px] mt-0.5">
                              Attempted / Checked in: {new Date(r.checkedInAt).toLocaleTimeString()} ({r.checkInMethod})
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge
                            variant={
                              r.trackingOutcome === 'ATTEMPTED'
                                ? 'success'
                                : r.trackingOutcome === 'CANCELLED'
                                ? 'outline'
                                : r.trackingOutcome === 'MISSED'
                                ? 'destructive'
                                : 'default'
                            }
                          >
                            {r.trackingOutcome === 'ATTEMPTED'
                              ? 'ATTEMPTED ✓'
                              : r.trackingOutcome === 'MISSED'
                              ? 'MISSED ✗'
                              : r.trackingOutcome}
                          </Badge>
                          {r.trackingOutcome !== 'CANCELLED' && (
                            <Link
                              href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/join/${r.joinToken}`}
                              target="_blank"
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                            >
                              Join Pass ↗
                            </Link>
                          )}
                          <Link
                            href={`/classes/sessions/${r.sessionInstanceId}/attendance`}
                            className="text-stone-400 hover:text-emerald-700 font-medium"
                          >
                            Attendance →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* Billing, Invoices & Payment Receipts */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Billing, Invoices & Payment Receipts</CardTitle>
                <CardDescription>GST tax invoices and multi-mode payment transaction history.</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Link href="/billing/invoices">
                  <Button variant="outline" size="sm">
                    All Invoices
                  </Button>
                </Link>
                {(activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'ACCOUNTANT' || isFrontDesk) && (
                  <Button
                    size="sm"
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                    onClick={() => openPaymentModal()}
                  >
                    + Collect Payment
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Invoices List */}
              <div>
                <h4 className="text-xs font-semibold uppercase text-stone-500 mb-2">Issued Tax Invoices</h4>
                {studentInvoices.length === 0 ? (
                  <div className="text-xs text-stone-400 py-2">No invoices issued for this student.</div>
                ) : (
                  <div className="divide-y divide-stone-100 border rounded-md border-stone-200 overflow-hidden">
                    {studentInvoices.map((inv) => (
                      <div key={inv.id} className="p-3 flex items-center justify-between text-xs bg-white hover:bg-stone-50">
                        <div>
                          <Link href={`/billing/invoices/${inv.id}`} className="font-semibold text-emerald-700 hover:underline">
                            {inv.invoiceNumber}
                          </Link>
                          <div className="text-stone-400 text-[11px]">
                            Issued: {new Date(inv.issueDate).toLocaleDateString('en-IN')}
                            {inv.dueDate && ` • Due: ${new Date(inv.dueDate).toLocaleDateString('en-IN')}`}
                          </div>
                        </div>
                        <div className="text-right flex items-center gap-3">
                          <div>
                            <div className="font-bold text-stone-900">₹{inv.totalAmount.toLocaleString('en-IN')}</div>
                            {inv.balanceDue > 0 ? (
                              <div className="text-[10px] text-rose-600 font-semibold">
                                Due: ₹{inv.balanceDue.toLocaleString('en-IN')}
                              </div>
                            ) : (
                              <div className="text-[10px] text-emerald-600">Settled</div>
                            )}
                          </div>
                          <Badge
                            variant={
                              inv.status === 'PAID'
                                ? 'success'
                                : inv.status === 'PARTIALLY_PAID'
                                ? 'warning'
                                : 'outline'
                            }
                          >
                            {inv.status}
                          </Badge>
                          <Link href={`/billing/invoices/${inv.id}`}>
                            <Button variant="outline" size="sm" className="text-[10px] px-2 py-0.5">
                              View
                            </Button>
                          </Link>
                          {['ISSUED', 'PARTIALLY_PAID'].includes(inv.status) && inv.balanceDue > 0 && (
                            <Button variant="primary" size="sm" className="text-[10px] px-2 py-0.5" onClick={() => openPaymentModal(inv)}>
                              Collect
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payments List */}
              <div>
                <h4 className="text-xs font-semibold uppercase text-stone-500 mb-2">Payment Receipts</h4>
                {studentPayments.length === 0 ? (
                  <div className="text-xs text-stone-400 py-2">No payment transactions recorded.</div>
                ) : (
                  <div className="divide-y divide-stone-100 border rounded-md border-stone-200 overflow-hidden">
                    {studentPayments.map((p) => (
                      <div key={p.id} className="p-3 flex items-center justify-between text-xs bg-white hover:bg-stone-50">
                        <div>
                          <span className="font-semibold text-stone-900">{p.receiptNumber || 'Receipt'}</span>
                          <div className="text-stone-400 text-[11px]">
                            {new Date(p.paidAt).toLocaleDateString('en-IN')} • Mode: {p.paymentMode}
                            {p.utrReference && ` • UTR: ${p.utrReference}`}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-stone-900">₹{p.amount.toLocaleString('en-IN')}</span>
                          <Badge variant={p.status === 'COMPLETED' ? 'success' : 'outline'}>
                            {p.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Activity Timeline Foundation */}
          <Card>
            <CardHeader>
              <CardTitle>Practice & Activity Timeline</CardTitle>
              <CardDescription>Chronological log of registrations, updates, and staff notes.</CardDescription>
            </CardHeader>
            <CardContent>
              {/* Add Note Form */}
              <form onSubmit={handleAddStaffNote} className="mb-6 rounded-md border border-stone-200 bg-stone-50 p-3">
                <span className="text-xs font-semibold text-stone-700 block mb-2">Add Staff / Instructor Note</span>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note subject (e.g. Asana progression, attended trial class)"
                    required
                    className="block w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <textarea
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Details about practitioner's alignment, prop preferences, or membership discussion..."
                    rows={2}
                    required
                    className="block w-full rounded border border-stone-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm">
                      Post Note
                    </Button>
                  </div>
                </div>
              </form>

              {/* Timeline Items */}
              {timeline.length === 0 ? (
                <div className="py-6 text-center text-xs text-stone-500">No activity logged yet.</div>
              ) : (
                <div className="relative border-l-2 border-stone-200 ml-3 space-y-4">
                  {timeline.map((act) => (
                    <div key={act.id} className="ml-4">
                      <div className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-600" />
                      <div className="rounded border border-stone-200 bg-white p-3 shadow-2xs">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-stone-900">{act.title}</span>
                          <span className="text-stone-400">
                            {new Date(act.createdAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        {act.description && (
                          <p className="mt-1 text-xs text-stone-600 whitespace-pre-wrap">{act.description}</p>
                        )}
                        {act.performedByName && (
                          <div className="mt-1 text-[11px] text-stone-400">By: {act.performedByName}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Health Disclaimer Modal */}
      {showHealthModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900 mb-2">Record Health & Physical Disclaimer</h2>
            <p className="text-xs text-stone-500 mb-4">
              Detailed notes will be encrypted using AES-256-GCM before saving to the database.
            </p>
            <form onSubmit={handleSaveHealth} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Short Summary (e.g. Lower Back Herniation L4/L5)
                </label>
                <input
                  type="text"
                  value={injurySummary}
                  onChange={(e) => setInjurySummary(e.target.value)}
                  placeholder="Lower back slip disc, wrist sprain"
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Clinical / Asana Modifications Narrative (Encrypted)
                </label>
                <textarea
                  value={healthNotes}
                  onChange={(e) => setHealthNotes(e.target.value)}
                  placeholder="Avoid full wheel, forward fold with bent knees only. Use blocks under sitting bones..."
                  rows={4}
                  required
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="pregCheckModal"
                  checked={pregnancyAlert}
                  onChange={(e) => setPregnancyAlert(e.target.checked)}
                  className="rounded border-stone-300 text-emerald-600"
                />
                <label htmlFor="pregCheckModal" className="text-xs text-stone-700 cursor-pointer">
                  Student is pregnant (requires prenatal yoga posture guidelines)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-stone-200">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowHealthModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Save & Encrypt Record
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900 mb-2">Collect Payment</h3>
            <p className="text-xs text-stone-500 mb-4">
              Confirm money received for {student.fullName}, then record the receipt against the correct invoice.
            </p>
            {error && <p role="alert" className="mb-3 rounded-md bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
            <form onSubmit={handleRecordPayment} className="space-y-4">
              {payableInvoices.length > 0 ? (
                <label className="block text-xs font-semibold text-stone-700 uppercase">
                  Invoice *
                  <select
                    value={selectedPaymentInvoiceId}
                    onChange={(e) => {
                      setSelectedPaymentInvoiceId(e.target.value);
                      setPayAmount(payableInvoices.find((invoice) => invoice.id === e.target.value)?.balanceDue ?? 0);
                    }}
                    required
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm font-normal normal-case"
                  >
                    <option value="">Select invoice</option>
                    {payableInvoices.map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.invoiceNumber} · ₹{invoice.balanceDue.toLocaleString('en-IN')} due
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  No open invoice for this student. Create an invoice first before recording a payment.
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={payableInvoices.find((invoice) => invoice.id === selectedPaymentInvoiceId)?.balanceDue}
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                    required
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Mode *
                  </label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="ONLINE">Online</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                  UTR / Reference Number
                </label>
                <input
                  type="text"
                  value={payUtr}
                  onChange={(e) => setPayUtr(e.target.value)}
                  placeholder="e.g. UPI Ref / Bank Txn ID"
                  className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Optional notes or batch details"
                  className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-stone-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPaymentModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" className="bg-emerald-700 text-white">
                  Record & Issue Receipt
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
