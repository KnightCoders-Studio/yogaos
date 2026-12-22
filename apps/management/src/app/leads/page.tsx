'use client';

import React, { useState, useEffect } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, Button, Badge, SkeletonTable } from '@yogaos/ui';
import type { LeadDetails, BranchDetails, LeadActivity, LeadStatusType } from '@yogaos/contracts';
import { instituteRequest } from '../../lib/institute-api';

/** A lead that enquired about teacher training. */
const isYttcInterest = (interest?: string | null) => /yttc|teacher training/i.test(interest || '');

const STAGES: { value: LeadStatusType; label: string }[] = [
  { value: 'NEW', label: 'New enquiry' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'TRIAL_BOOKED', label: 'Trial booked' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'LOST', label: 'Lost' },
];

function activityLabel(event: LeadActivity): string {
  const details = event.details ?? {};
  if (event.action === 'LEAD_CREATE') return 'Enquiry created';
  if (event.action === 'LEAD_EMAIL_SENT') return `Email sent to ${String(details.to ?? 'lead')} · ${String(details.subject ?? '')}`;
  if (event.action === 'LEAD_CALL_LOGGED') return `Call logged · ${String(details.note ?? '')}`;
  if (event.action === 'LEAD_CONVERTED') return 'Converted to student';
  if (event.action === 'LEAD_UPDATE') {
    const changes: string[] = [];
    if (details.status) changes.push(`Status: ${String(details.status).replaceAll('_', ' ')}`);
    if (details.phone) changes.push('Phone updated');
    if ('email' in details) changes.push('Email updated');
    if ('followUpDate' in details) changes.push('Follow-up updated');
    if ('notes' in details) changes.push('Notes updated');
    if ('fullName' in details) changes.push('Name updated');
    if ('interestedProgram' in details) changes.push('Program updated');
    if ('source' in details) changes.push('Source updated');
    if ('branchId' in details) changes.push('Branch updated');
    return changes.join(' · ') || 'Lead updated';
  }
  return event.action.replaceAll('_', ' ').toLowerCase();
}

export default function LeadsPipelinePage() {
  const { activeTenantId, token, activeRole } = useAuth();
  const canEnrollYttc = ['OWNER', 'MANAGER'].includes(activeRole || '');
  const [leads, setLeads] = useState<LeadDetails[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedSource, setSelectedSource] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedLead, setSelectedLead] = useState<LeadDetails | null>(null);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [detailPhone, setDetailPhone] = useState('');
  const [detailEmail, setDetailEmail] = useState('');
  const [detailStatus, setDetailStatus] = useState<LeadStatusType>('NEW');
  const [detailFollowUp, setDetailFollowUp] = useState('');
  const [detailNotes, setDetailNotes] = useState('');
  const [callNote, setCallNote] = useState('');
  const [customEmail, setCustomEmail] = useState(false);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailText, setEmailText] = useState('');
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailSuccess, setDetailSuccess] = useState<string | null>(null);

  // New Lead Modal state
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [leadBranchId, setLeadBranchId] = useState('');
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadSource, setLeadSource] = useState<any>('WALK_IN');
  const [leadProgram, setLeadProgram] = useState('');
  const [leadFollowUp, setLeadFollowUp] = useState('');
  const [leadNotes, setLeadNotes] = useState('');

  // Convert Lead Modal state
  const [convertingLead, setConvertingLead] = useState<LeadDetails | null>(null);
  const [convertBranchId, setConvertBranchId] = useState('');
  const [convertAs, setConvertAs] = useState<'REGULAR' | 'YTTC'>('REGULAR');
  const [yttcCourses, setYttcCourses] = useState<{ id: string; name: string; feeMinor: number }[]>([]);
  const [yttcCourseId, setYttcCourseId] = useState('');
  useEffect(() => {
    if (!convertingLead) return;
    setConvertAs(canEnrollYttc && isYttcInterest(convertingLead.interestedProgram) ? 'YTTC' : 'REGULAR');
    if (!canEnrollYttc || !token || !activeTenantId) return;
    instituteRequest<{ id: string; name: string; kind: string; status: string; feeMinor: number }[]>('/institute/courses?page=1', token, activeTenantId)
      .then((rows) => {
        const open = rows.filter((c) => c.kind === 'YTTC' && c.status === 'OPEN');
        setYttcCourses(open);
        setYttcCourseId((cur) => (open.some((c) => c.id === cur) ? cur : ''));
      })
      .catch(() => setYttcCourses([]));
  }, [convertingLead, canEnrollYttc, token, activeTenantId]);
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const loadLeads = async () => {
    if (!activeTenantId) return;
    try {
      setLoading(true);
      setError(null);
      const res = await client.getLeads({
        search: search || undefined,
        status: (selectedStatus as any) || undefined,
        source: (selectedSource as any) || undefined,
        page,
        limit: 20,
      });
      setLeads(res.leads);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load leads');
    } finally {
      setLoading(false);
    }
  };

  const loadBranches = async () => {
    if (!activeTenantId) return;
    try {
      const branchList = await client.getBranches();
      setBranches(branchList);
      if (branchList.length > 0) {
        if (!leadBranchId) setLeadBranchId(branchList[0].id);
        if (!convertBranchId) setConvertBranchId(branchList[0].id);
      }
    } catch (err: any) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadBranches();
  }, [activeTenantId]);

  useEffect(() => {
    loadLeads();
  }, [activeTenantId, page, selectedStatus, selectedSource]);
  useLeoRefresh(() => loadLeads());

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await client.createLead({
        branchId: leadBranchId || null,
        fullName: leadName,
        phone: leadPhone,
        email: leadEmail || null,
        source: leadSource,
        interestedProgram: leadProgram || null,
        followUpDate: leadFollowUp ? new Date(leadFollowUp).toISOString() : null,
        notes: leadNotes || null,
      });

      setShowLeadModal(false);
      setLeadName('');
      setLeadPhone('');
      setLeadEmail('');
      setLeadProgram('');
      setLeadFollowUp('');
      setLeadNotes('');
      setMessage('New lead enquiry successfully logged');
      loadLeads();
    } catch (err: any) {
      setError(err.message || 'Failed to create lead');
    }
  };

  const handleUpdateStatus = async (leadId: string, newStatus: any) => {
    try {
      setError(null);
      await client.updateLead(leadId, { status: newStatus });
      setMessage(`Lead status updated to ${newStatus}`);
      loadLeads();
    } catch (err: any) {
      setError(err.message || 'Failed to update lead status');
    }
  };

  const openLead = async (lead: LeadDetails) => {
    setSelectedLead(lead);
    setDetailPhone(lead.phone);
    setDetailEmail(lead.email ?? '');
    setDetailStatus(lead.status);
    setDetailFollowUp(lead.followUpDate ? lead.followUpDate.slice(0, 10) : '');
    setDetailNotes(lead.notes ?? '');
    setCallNote('');
    setCustomEmail(false);
    setEmailSubject('');
    setEmailText('');
    setDetailError(null);
    setDetailSuccess(null);
    try {
      setActivities(await client.getLeadActivities(lead.id));
    } catch (err: any) {
      setDetailError(err.message || 'Could not load lead history');
    }
  };

  const refreshSelectedLead = async (leadId: string) => {
    const [fresh, history] = await Promise.all([client.getLead(leadId), client.getLeadActivities(leadId)]);
    setSelectedLead(fresh);
    setDetailStatus(fresh.status);
    setActivities(history);
    await loadLeads();
  };

  const saveLeadDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    setDetailBusy(true);
    setDetailError(null);
    setDetailSuccess(null);
    try {
      await client.updateLead(selectedLead.id, {
        phone: detailPhone.trim(),
        email: detailEmail.trim() || null,
        status: detailStatus,
        followUpDate: detailFollowUp ? new Date(`${detailFollowUp}T12:00:00`).toISOString() : null,
        notes: detailNotes.trim() || null,
      });
      setMessage('Lead details saved');
      setDetailSuccess('Lead details saved');
      try { await refreshSelectedLead(selectedLead.id); } catch { setDetailError('Saved, but the lead history could not refresh. Reopen this lead to reload it.'); }
    } catch (err: any) {
      setDetailError(err.message || 'Could not save lead');
    } finally {
      setDetailBusy(false);
    }
  };

  const sendLeadEmail = async (useCustomMessage: boolean) => {
    if (!selectedLead) return;
    if (!selectedLead.email || detailEmail.trim().toLowerCase() !== selectedLead.email.toLowerCase()) {
      setDetailError('Save the lead email address first, then send.');
      return;
    }
    setDetailBusy(true);
    setDetailError(null);
    setDetailSuccess(null);
    try {
      const result = await client.sendLeadEmail(selectedLead.id, useCustomMessage ? { subject: emailSubject, text: emailText } : {});
      setMessage(result.message);
      setDetailSuccess(result.message);
      try { await refreshSelectedLead(selectedLead.id); } catch { setDetailError('Email sent, but the lead history could not refresh. Reopen this lead to reload it.'); }
    } catch (err: any) {
      setDetailError(err.message || 'Email could not be sent');
    } finally {
      setDetailBusy(false);
    }
  };

  const logCall = async () => {
    if (!selectedLead || !callNote.trim()) return;
    setDetailBusy(true);
    setDetailError(null);
    setDetailSuccess(null);
    try {
      await client.logLeadCall(selectedLead.id, { note: callNote.trim() });
      setCallNote('');
      setMessage('Call logged in lead history');
      setDetailSuccess('Call logged in lead history');
      try { await refreshSelectedLead(selectedLead.id); } catch { setDetailError('Call logged, but the lead history could not refresh. Reopen this lead to reload it.'); }
    } catch (err: any) {
      setDetailError(err.message || 'Could not log call');
    } finally {
      setDetailBusy(false);
    }
  };

  const handleConvertLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingLead) return;
    try {
      setError(null);
      const res = await client.convertLead(convertingLead.id, {
        homeBranchId: convertBranchId,
        emergencyContactName: emergencyName,
        emergencyContactPhone: emergencyPhone,
        emergencyContactRelation: emergencyRelation,
      });
      let doneMessage = res.message;
      if (convertAs === 'YTTC') {
        try {
          if (yttcCourseId) {
            const r = await instituteRequest<{ invoiceId: string | null }>(`/institute/academics/courses/${yttcCourseId}/trainees`, token, activeTenantId, 'POST', { studentId: res.studentId });
            doneMessage = `${convertingLead.fullName} is now a YTTC trainee.${r.invoiceId ? ' The course fee invoice is created — collect it in Billing.' : ''} Set a login PIN on their student page.`;
          } else {
            await instituteRequest(`/institute/trainees/${res.studentId}/mark`, token, activeTenantId, 'POST');
            doneMessage = `${convertingLead.fullName} is now a YTTC trainee. Set a login PIN on their student page — they buy a course on their dashboard and you confirm the payment.`;
          }
        } catch (enrollErr: any) {
          setError(`Converted to a student, but YTTC enrollment failed: ${enrollErr.message}. Open the student and use "Make YTTC trainee".`);
        }
      }

      setConvertingLead(null);
      setEmergencyName('');
      setEmergencyPhone('');
      setEmergencyRelation('');
      setMessage(doneMessage);
      loadLeads();
    } catch (err: any) {
      setError(err.message || 'Failed to convert lead to student');
    }
  };

  return (
    <div className="w-full py-2 sm:py-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Leads & Enquiries Pipeline</h1>
          <p className="text-sm text-stone-500">
            Track prospective students from initial trial inquiry to paid practitioner.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setShowLeadModal(true)}>
          + New Enquiry
        </Button>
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

      {/* Filter Bar */}
      <Card className="mb-6">
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <div className="flex gap-2">
                <input
                  type="search"
                  aria-label="Search leads"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); void loadLeads(); } }}
                  placeholder="Search name, phone or email"
                  className="min-w-0 flex-1 rounded border border-stone-300 px-3 py-1.5 text-sm"
                />
                <Button type="button" variant="outline" size="sm" onClick={() => { setPage(1); loadLeads(); }}>Search</Button>
              </div>
            </div>
            <div>
              <select
                value={selectedStatus}
                onChange={(e) => {
                  setSelectedStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="">All Pipeline Stages</option>
                {STAGES.map((stage) => <option key={stage.value} value={stage.value}>{stage.label}</option>)}
              </select>
            </div>
            <div>
              <select
                value={selectedSource}
                onChange={(e) => {
                  setSelectedSource(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="">All Sources</option>
                <option value="WALK_IN">WALK_IN</option>
                <option value="WEBSITE">WEBSITE</option>
                <option value="INSTAGRAM">INSTAGRAM</option>
                <option value="REFERRAL">REFERRAL</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Leads Table */}
      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <SkeletonTable rows={5} cols={6} />
          ) : leads.length === 0 ? (
            <div className="py-12 text-center text-sm text-stone-500">
              No enquiries found. Click "+ New Enquiry" to log a lead.
            </div>
          ) : (
            <div>
              <div className="space-y-3 md:hidden">
                {leads.map((lead) => <article key={lead.id} className="rounded-xl border border-stone-200 p-4">
                  <div className="flex items-start justify-between gap-3"><button type="button" onClick={() => openLead(lead)} className="text-left font-semibold text-emerald-700">{lead.fullName}</button><span className="rounded-full bg-stone-100 px-2 py-1 text-xs text-stone-700">{STAGES.find((stage) => stage.value === lead.status)?.label}</span></div>
                  <p className="mt-1 text-xs text-stone-500">{lead.interestedProgram || 'General yoga'} · {lead.source.replaceAll('_', ' ')}</p>
                  <p className="mt-2 text-xs text-stone-600">Follow-up: {lead.followUpDate ? new Date(lead.followUpDate).toLocaleDateString() : 'Not set'}</p>
                  <div className="mt-3 flex gap-2"><a href={`tel:${lead.phone.replace(/[^+\d]/g, '')}`} className="flex-1 rounded-md border border-emerald-700 px-3 py-2 text-center text-sm text-emerald-800">Call</a><button type="button" onClick={() => openLead(lead)} className="flex-1 rounded-md bg-emerald-700 px-3 py-2 text-sm text-white">Open CRM</button></div>
                </article>)}
              </div>
              <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs font-semibold text-stone-600 uppercase">
                    <th className="py-3 px-4">Prospective Student</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Source / Program</th>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4">Follow-up</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {leads.map((l) => (
                    <tr key={l.id} className="hover:bg-stone-50 transition-colors">
                      <td className="py-3 px-4">
                        <button type="button" onClick={() => openLead(l)} className="font-medium text-emerald-700 hover:underline text-left">{l.fullName}</button>
                        {l.notes && <p className="text-xs text-stone-500 line-clamp-1 mt-0.5">{l.notes}</p>}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        <div><a href={`tel:${l.phone.replace(/[^+\d]/g, '')}`} className="text-emerald-700 hover:underline">Call {l.phone}</a></div>
                        {l.email && <button type="button" onClick={() => openLead(l)} className="text-stone-500 hover:underline">✉ {l.email}</button>}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        <span className="font-medium text-stone-800">{l.interestedProgram || 'General Yoga'}</span>
                        <div className="text-[11px] text-stone-400">via {l.source}</div>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={l.status}
                          onChange={(e) => handleUpdateStatus(l.id, e.target.value)}
                          className="rounded border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium text-stone-800 focus:outline-none"
                        >
                          {STAGES.filter((stage) => stage.value !== 'CONVERTED' || l.status === 'CONVERTED').map((stage) => <option key={stage.value} value={stage.value}>{stage.label}</option>)}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        {l.followUpDate ? (
                          <span
                            className={
                              new Date(l.followUpDate) < new Date() && l.status !== 'CONVERTED'
                                ? 'font-semibold text-rose-600'
                                : 'text-stone-600'
                            }
                          >
                            📅 {new Date(l.followUpDate).toLocaleDateString()}
                          </span>
                        ) : (
                          <span className="text-stone-400">None</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button type="button" onClick={() => openLead(l)} className="mr-3 text-emerald-700 font-medium hover:underline">Open CRM</button>
                        {l.status === 'CONVERTED' && l.convertedStudentId ? (
                          <Link href={`/students/${l.convertedStudentId}`}>
                            <Badge variant="success">View Student →</Badge>
                          </Link>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setConvertingLead(l);
                              if (l.branchId) setConvertBranchId(l.branchId);
                            }}
                          >
                            Convert to Student
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-stone-200 pt-4 mt-4 text-xs text-stone-500">
                <span>
                  Showing {leads.length} of {total} enquiries
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={leads.length < 20 || page * 20 >= total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedLead && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedLead(null); }}>
          <section role="dialog" aria-modal="true" aria-label={`Lead details for ${selectedLead.fullName}`} className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-stone-200 p-4 sm:p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Lead CRM</p>
                <h2 className="text-xl font-bold text-stone-900">{selectedLead.fullName}</h2>
                <p className="text-sm text-stone-500">{selectedLead.interestedProgram || 'General yoga'} · {selectedLead.branchName || 'Any branch'}</p>
              </div>
              <button type="button" aria-label="Close lead details" onClick={() => setSelectedLead(null)} className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700">Close</button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
              {detailError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{detailError}</div>}
              {detailSuccess && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{detailSuccess}</div>}
              <div className="grid grid-cols-2 gap-2">
                <a href={`tel:${selectedLead.phone.replace(/[^+\d]/g, '')}`} className="rounded-lg bg-emerald-700 px-3 py-3 text-center text-sm font-semibold text-white">Call lead</a>
                <button type="button" disabled={detailBusy || !selectedLead.email} onClick={() => sendLeadEmail(false)} className="rounded-lg border border-emerald-700 px-3 py-3 text-sm font-semibold text-emerald-800 disabled:opacity-50">Send follow-up email</button>
              </div>
              {!selectedLead.email && <p className="text-xs text-amber-700">Add and save an email address to enable one-click email.</p>}
              <form onSubmit={saveLeadDetails} className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
                <div className="flex items-center justify-between"><h3 className="font-semibold text-stone-900">Contact & follow-up</h3><span className="text-xs text-stone-500">Edit and save</span></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-stone-700">Phone number<input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code" type="tel" required minLength={6} value={detailPhone} onChange={(e) => setDetailPhone(e.target.value)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" /></label>
                  <label className="text-xs font-medium text-stone-700">Email<input type="email" value={detailEmail} onChange={(e) => setDetailEmail(e.target.value)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" /></label>
                  <label className="text-xs font-medium text-stone-700">Status<select value={detailStatus} onChange={(e) => setDetailStatus(e.target.value as LeadStatusType)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm">{STAGES.filter((stage) => stage.value !== 'CONVERTED' || selectedLead.status === 'CONVERTED').map((stage) => <option key={stage.value} value={stage.value}>{stage.label}</option>)}</select></label>
                  <label className="text-xs font-medium text-stone-700">Next follow-up<input type="date" value={detailFollowUp} onChange={(e) => setDetailFollowUp(e.target.value)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" /></label>
                </div>
                <label className="block text-xs font-medium text-stone-700">Notes<textarea rows={3} maxLength={2000} value={detailNotes} onChange={(e) => setDetailNotes(e.target.value)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" /></label>
                <Button type="submit" variant="primary" size="sm" disabled={detailBusy}>Save lead details</Button>
              </form>
              <div className="rounded-xl border border-stone-200 p-4">
                <h3 className="font-semibold text-stone-900">After a phone call</h3>
                <p className="mt-1 text-xs text-stone-500">Opening the dialer does not confirm a call. Add the outcome here.</p>
                <textarea rows={2} maxLength={1000} value={callNote} onChange={(e) => setCallNote(e.target.value)} placeholder="Spoke about trial class, call back Friday…" className="mt-3 w-full rounded-md border border-stone-300 px-3 py-2 text-sm" />
                <Button type="button" variant="outline" size="sm" disabled={detailBusy || callNote.trim().length < 2} onClick={logCall}>Log call</Button>
              </div>
              <div className="rounded-xl border border-stone-200 p-4">
                <label className="flex items-center gap-2 text-sm font-medium text-stone-800"><input type="checkbox" checked={customEmail} onChange={(e) => setCustomEmail(e.target.checked)} /> Write a custom email</label>
                {customEmail ? <div className="mt-3 space-y-3"><input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} maxLength={160} placeholder="Subject" className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm" /><textarea value={emailText} onChange={(e) => setEmailText(e.target.value)} maxLength={5000} rows={5} placeholder="Email message" className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm" /><Button type="button" variant="primary" size="sm" disabled={detailBusy || emailSubject.trim().length < 3 || emailText.trim().length < 10 || !selectedLead.email} onClick={() => sendLeadEmail(true)}>Send custom email</Button></div> : <p className="mt-1 text-xs text-stone-500">The one-click button sends a personalised enquiry follow-up from your configured studio email.</p>}
              </div>
              <div className="rounded-xl border border-stone-200 p-4">
                <h3 className="font-semibold text-stone-900">Activity history</h3>
                {activities.length === 0 ? <p className="mt-3 text-sm text-stone-500">No activity recorded yet.</p> : <ol className="mt-3 space-y-3">{activities.map((event) => <li key={event.id} className="border-l-2 border-emerald-200 pl-3"><p className="text-sm text-stone-800">{activityLabel(event)}</p><p className="text-xs text-stone-500">{new Date(event.createdAt).toLocaleString()} {event.actorName ? `· ${event.actorName}` : ''}</p></li>)}</ol>}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* New Enquiry Modal */}
      {showLeadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900 mb-4">Log New Enquiry / Lead</h2>
            <form onSubmit={handleCreateLead} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700">Target Branch</label>
                <select
                  value={leadBranchId}
                  onChange={(e) => setLeadBranchId(e.target.value)}
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                >
                  <option value="">Any Branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Full Name</label>
                  <input
                    type="text"
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                    placeholder="e.g. Rahul Verma"
                    required
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Phone Number</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder="+91 98765 11111"
                    required
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Email Address (Optional)</label>
                  <input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="rahul@example.in"
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Lead Source</label>
                  <select
                    value={leadSource}
                    onChange={(e) => setLeadSource(e.target.value)}
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  >
                    <option value="WALK_IN">Walk In</option>
                    <option value="WEBSITE">Website</option>
                    <option value="INSTAGRAM">Instagram</option>
                    <option value="REFERRAL">Referral</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Interested Program</label>
                  <input
                    type="text"
                    value={leadProgram}
                    onChange={(e) => setLeadProgram(e.target.value)}
                    placeholder="e.g. Morning Vinyasa Flow"
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Follow-Up Date</label>
                  <input
                    type="date"
                    value={leadFollowUp}
                    onChange={(e) => setLeadFollowUp(e.target.value)}
                    className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">Enquiry Notes</label>
                <textarea
                  value={leadNotes}
                  onChange={(e) => setLeadNotes(e.target.value)}
                  placeholder="Practitioner looking for beginner batches, interested in weekend trial."
                  rows={2}
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-stone-200">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowLeadModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Log Enquiry
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Convert Lead to Student Modal */}
      {convertingLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900 mb-2">Convert Lead to Student</h2>
            <p className="text-xs text-stone-500 mb-4">
              Converting <strong>{convertingLead.fullName}</strong> ({convertingLead.phone}) into an active student.
            </p>
            <form onSubmit={handleConvertLead} className="space-y-3">
              {canEnrollYttc && (
                <div>
                  <label className="block text-xs font-medium text-stone-700">Convert as</label>
                  <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Convert as">
                    {([['REGULAR', 'Student'], ['YTTC', 'YTTC trainee']] as const).map(([v, label]) => (
                      <button key={v} type="button" role="radio" aria-checked={convertAs === v} onClick={() => setConvertAs(v)}
                        className={`rounded-lg border px-3 py-2 text-sm font-semibold ${convertAs === v ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-stone-300 text-stone-600'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {isYttcInterest(convertingLead.interestedProgram) && <p className="mt-1 text-[11px] text-violet-700">This lead enquired about teacher training (YTTC).</p>}
                  {convertAs === 'YTTC' && (
                    <select value={yttcCourseId} onChange={(e) => setYttcCourseId(e.target.value)} aria-label="YTTC course" className="mt-2 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm">
                      <option value="">Trainee chooses & buys a course on their dashboard</option>
                      {yttcCourses.map((c) => <option key={c.id} value={c.id}>Enroll now: {c.name}{c.feeMinor ? ` · ₹${(c.feeMinor / 100).toLocaleString('en-IN')}` : ' · Free'}</option>)}
                    </select>
                  )}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-stone-700">Home Branch</label>
                <select
                  value={convertBranchId}
                  onChange={(e) => setConvertBranchId(e.target.value)}
                  required
                  className="mt-1 block w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-md border border-stone-200 bg-stone-50 p-3 space-y-2">
                <span className="text-xs font-semibold text-stone-700 uppercase">Emergency Contact</span>
                <div>
                  <input
                    type="text"
                    value={emergencyName}
                    onChange={(e) => setEmergencyName(e.target.value)}
                    placeholder="Contact Name"
                    required
                    className="block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs mb-2"
                  />
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    placeholder="Contact Phone"
                    required
                    className="block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs mb-2"
                  />
                  <input
                    type="text"
                    value={emergencyRelation}
                    onChange={(e) => setEmergencyRelation(e.target.value)}
                    placeholder="Relation (e.g. Spouse / Parent)"
                    required
                    className="block w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-stone-200">
                <Button type="button" variant="outline" size="sm" onClick={() => setConvertingLead(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Confirm Conversion
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
