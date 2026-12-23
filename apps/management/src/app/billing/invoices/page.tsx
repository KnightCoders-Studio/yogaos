'use client';

import React, { useState, useEffect } from 'react';
import { staffAccess } from '../../../lib/staff-access';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../context/auth-context';
import { JoinRequestsCard } from '../../../components/join-requests-card';
import { CoursePurchasesCard } from '../../../components/course-purchases-card';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, Button, Badge } from '@yogaos/ui';
import type {
  TaxInvoiceDetails,
  StudentSummary,
  InvoiceStatus,
  CreateInvoiceLineItem,
} from '@yogaos/contracts';

export default function InvoicesDirectoryPage() {
  return <React.Suspense fallback={<p>Loading invoices…</p>}><InvoiceList /></React.Suspense>;
}

function InvoiceList() {
  const searchParams = useSearchParams();
  const due = searchParams.get('status') === 'due';
  const [page, setPage] = useState(1);
  const [revision, refresh] = React.useReducer(n => n + 1, 0);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentError, setStudentError] = useState('');
  const limit = 25;
  const { activeTenantId, memberships, token, activeRole } = useAuth();
  const [invoices, setInvoices] = useState<TaxInvoiceDetails[]>([]);
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'ALL' | 'DUE'>(due ? 'DUE' : 'ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create Invoice Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<CreateInvoiceLineItem[]>([
    { description: '', sacCode: '9992', quantity: 1, unitPrice: 0, discountAmount: 0 },
  ]);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const access = staffAccess(memberships.find(m => m.tenantId === activeTenantId));
  const canOperate = access.collect;
  useEffect(() => {
    setStatusFilter(due ? 'DUE' : 'ALL');
    setPage(1);
  }, [due]);

  useEffect(() => {
    if (!activeTenantId) return;
    let current = true;
    setLoading(true);
    setError(null);
    setInvoices([]);
    const timer = setTimeout(() => {
      client.getInvoices({
        page, limit, search: searchTerm.trim() || undefined,
        ...(statusFilter === 'DUE' ? { outstanding: 'true' } : statusFilter === 'ALL' ? {} : { status: statusFilter }),
      }).then(rows => { if (current) setInvoices(rows); })
        .catch(err => { if (current) setError(err.message || 'Could not load invoices'); })
        .finally(() => { if (current) setLoading(false); });
    }, searchTerm ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [activeTenantId, client, statusFilter, searchTerm, page, revision]);

  useEffect(() => {
    if (!showCreateModal) return;
    let current = true;
    setStudentError('');
    setStudents([]);
    const timer = setTimeout(() => {
      client.getStudents({ search: studentSearch.trim() || undefined, limit: 50 })
        .then(result => { if (current) setStudents(result.students); })
        .catch(err => { if (current) setStudentError(err.message || 'Could not load students'); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [client, studentSearch, showCreateModal]);

  const handleAddLineItem = () => {
    setLineItems([
      ...lineItems,
      { description: '', sacCode: '9992', quantity: 1, unitPrice: 0, discountAmount: 0 },
    ]);
  };

  const handleRemoveLineItem = (index: number) => {
    if (lineItems.length === 1) return;
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const handleLineItemChange = (index: number, field: keyof CreateInvoiceLineItem, value: any) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (!selectedStudentId) {
      setCreateError('Please select a student');
      return;
    }
    for (const item of lineItems) {
      if (!item.description || item.unitPrice < 0 || (item.quantity ?? 1) <= 0) {
        setCreateError('Check the description, price and quantity for each item.');
        return;
      }
    }

    try {
      setCreating(true);
      setCreateError('');
      const res = await client.createInvoice({
        studentId: selectedStudentId,
        customerGstin: customerGstin || undefined,
        dueDate: dueDate || undefined,
        notes: notes || undefined,
        lineItems,
      });

      if (res) {
        setSuccessMsg(`Invoice created successfully: ${res.invoiceNumber}`);
        setShowCreateModal(false);
        setSelectedStudentId('');
        setCustomerGstin('');
        setDueDate('');
        setNotes('');
        setLineItems([
          { description: '', sacCode: '9992', quantity: 1, unitPrice: 0, discountAmount: 0 },
        ]);
        setPage(1);
        refresh();
      }
    } catch (err: any) {
      setCreateError(err?.message || 'Failed to create tax invoice');
    } finally {
      setCreating(false);
    }
  };

  const filteredInvoices = invoices;
  return (
    <div className="container mx-auto max-w-7xl py-3 sm:px-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link href={access.financials ? "/billing" : "/dashboard"} className="text-xs text-stone-500 hover:text-emerald-700">
              ← {access.financials ? "Refunds & payment setup" : "Dashboard"}
            </Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Payments & invoices</h1>
          <p className="text-sm text-stone-500">
            Open the existing invoice to record money received. Full payment activates a linked membership.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={refresh} disabled={loading} className="rounded-lg border px-3 py-2 text-sm">Refresh</button>
          {canOperate && (
            <Button
              variant="primary"
              size="sm"
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
              onClick={() => { setCreateError(''); setShowCreateModal(true); }}
            >
              + Create Tax Invoice
            </Button>
          )}
        </div>
      </div>

      {/* Class join requests (website) waiting for the owner to confirm payment */}
      {activeRole === 'OWNER' && <div className="mb-6"><JoinRequestsCard /></div>}
      {activeRole === 'OWNER' && <div className="mb-6"><CoursePurchasesCard /></div>}

      {/* Notifications */}
      {error && (
        <div className="mb-6 rounded-md bg-rose-50 p-4 border border-rose-200 text-sm text-rose-800 flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="font-semibold text-rose-600 hover:text-rose-800">×</button>
        </div>
      )}
      {successMsg && (
        <div className="mb-6 rounded-md bg-emerald-50 p-4 border border-emerald-200 text-sm text-emerald-800 flex justify-between">
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg(null)} className="font-semibold text-emerald-600 hover:text-emerald-800">×</button>
        </div>
      )}

      {/* Filters & Search */}
      <Card className="mb-6">
        <CardContent className="pt-4 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="w-full md:w-72">
            <input
              type="text"
              aria-label="Search invoices" placeholder="Invoice number, student or phone"
              value={searchTerm}
              onChange={(e) => { setPage(1); setSearchTerm(e.target.value); }}
              className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {(['DUE', 'ALL', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const).map((st) => (
              <button
                key={st}
                aria-pressed={statusFilter === st} onClick={() => { setPage(1); setStatusFilter(st); }}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === st
                    ? 'bg-emerald-700 text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                {st === 'DUE' ? 'Pending fees' : st.replaceAll('_',' ')}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {loading ? <p role="status">Loading invoices…</p> : !error && <Card>
        <div className="divide-y md:hidden">
          {!invoices.length && <p className="p-5 text-sm">No invoices match these filters.</p>}
          {invoices.map(inv => <Link key={inv.id} href={`/billing/invoices/${inv.id}`}
            className="block space-y-2 break-words p-4 text-sm">
            <p className="font-semibold">{inv.customerName}</p>
            <p className="text-xs">{inv.invoiceNumber} · {new Date(inv.issueDate).toLocaleDateString('en-IN')}</p>
            <p>{inv.lineItems[0]?.description}</p>
            <p>{inv.status.replaceAll('_',' ')} · {inv.currency} {inv.balanceDue.toLocaleString('en-IN')} due</p>
            <span className="inline-block font-semibold text-emerald-700 dark:text-emerald-300">{canOperate && inv.balanceDue > 0 && !inv.gatewayReserved && ['ISSUED','PARTIALLY_PAID'].includes(inv.status) ? 'Review & collect' : 'View invoice'} →</span>
          </Link>)}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm text-stone-600">
            <thead className="bg-stone-50 text-xs uppercase text-stone-400 border-b border-stone-200">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Customer / Student</th>
                <th className="px-4 py-3">Issue Date</th>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-4 py-3">Taxable Value</th>
                <th className="px-4 py-3">GST Tax</th>
                <th className="px-4 py-3">Total Amount</th>
                <th className="px-4 py-3">Balance Due</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-stone-400">
                    No tax invoices match current filters.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-stone-50/50">
                    <td className="px-4 py-3 font-semibold text-stone-900">
                      <Link href={`/billing/invoices/${inv.id}`} className="text-emerald-700 hover:underline">
                        {inv.invoiceNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-stone-900">{inv.customerName}</span>
                      {inv.customerStateCode && (
                        <div className="text-xs text-stone-400">State: {inv.customerStateCode}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-500">
                      {new Date(inv.issueDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-500">
                      {inv.dueDate ? new Date(inv.dueDate).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3">₹{inv.taxableAmount.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-xs text-stone-500">
                      ₹{inv.totalTax.toLocaleString('en-IN')}
                      {inv.totalTax > 0 && (
                        <div className="text-[10px] text-stone-400">
                          {inv.igstAmount > 0 ? 'IGST' : 'CGST+SGST'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold text-stone-900">
                      ₹{inv.totalAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {inv.balanceDue > 0 ? (
                        <span className="text-rose-600">₹{inv.balanceDue.toLocaleString('en-IN')}</span>
                      ) : (
                        <span className="text-emerald-700">₹0</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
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
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/billing/invoices/${inv.id}`}>
                        <Button variant="outline" size="sm" className="text-xs">
                          {canOperate && inv.balanceDue > 0 && !inv.gatewayReserved && ['ISSUED', 'PARTIALLY_PAID'].includes(inv.status) ? 'Review & collect' : 'View & download'}
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>}
      {(page > 1 || invoices.length === limit) && <div className="mt-4 flex justify-center gap-4 text-sm">
        <button disabled={loading || page === 1} onClick={() => setPage(page - 1)}>← Previous</button>
        <span>Page {page}</span>
        <button disabled={loading || invoices.length < limit} onClick={() => setPage(page + 1)}>Next →</button>
      </div>}

      {/* Create Invoice Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900 mb-1">Create Tax Invoice</h3>
            <p className="text-xs text-stone-500 mb-4">
              Generate a sequential GST tax invoice with auto place-of-supply tax calculation.
            </p>
            <form onSubmit={handleCreateInvoice} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Search students
                    <input type="search" className="my-2 w-full rounded-lg border p-2" value={studentSearch}
                      onChange={e => { setSelectedStudentId(''); setStudentSearch(e.target.value); }} placeholder="Name or phone" />
                    Student *
                  </label>
                  {studentError && <p role="alert">{studentError}</p>}
                  <select aria-label="Student"
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    required
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">Select a student...</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} {s.mobilePhone ? `(${s.mobilePhone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Customer GSTIN (Optional B2B)
                  </label>
                  <input pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]" title="Enter a valid 15-character GSTIN, e.g. 29ABCDE1234F1Z5"
                    type="text"
                    maxLength={15}
                    value={customerGstin}
                    onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                    placeholder="15-char GSTIN for B2B input tax credit"
                    className="w-full font-mono uppercase rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. 10 Classes Pass + Workshop"
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-semibold text-stone-700 uppercase">
                    Invoice Line Items
                  </label>
                  <button
                    type="button"
                    onClick={handleAddLineItem}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    + Add Line Item
                  </button>
                </div>

                <div className="space-y-3">
                  {lineItems.map((item, idx) => (
                    <div key={idx} className="rounded-md border border-stone-200 bg-stone-50 p-3">
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2 mb-2">
                        <div className="md:col-span-6">
                          <label className="block text-[10px] text-stone-500 uppercase">Description</label>
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)}
                            required
                            placeholder="Item description"
                            className="w-full rounded border border-stone-300 px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[10px] text-stone-500 uppercase">SAC Code</label>
                          <input
                            type="text"
                            value={item.sacCode}
                            onChange={(e) => handleLineItemChange(idx, 'sacCode', e.target.value)}
                            className="w-full rounded border border-stone-300 px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[10px] text-stone-500 uppercase">Qty</label>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => handleLineItemChange(idx, 'quantity', Number(e.target.value))}
                            className="w-full rounded border border-stone-300 px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[10px] text-stone-500 uppercase">Price (₹)</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) => handleLineItemChange(idx, 'unitPrice', Number(e.target.value))}
                            className="w-full rounded border border-stone-300 px-2 py-1 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1 border-t border-stone-200">
                        <div className="flex items-center gap-2">
                          <span className="text-stone-500">Discount (₹):</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.discountAmount}
                            onChange={(e) => handleLineItemChange(idx, 'discountAmount', Number(e.target.value))}
                            className="w-20 rounded border border-stone-300 px-1 py-0.5 text-xs"
                          />
                        </div>
                        {lineItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveLineItem(idx)}
                            className="text-xs text-rose-600 hover:text-rose-800"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {createError && <p role="alert" className="text-sm text-red-700">{createError}</p>}
              <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-stone-200">
                <Button
                  type="button"
                  variant="outline"
                  disabled={creating} onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={creating} variant="primary" className="bg-emerald-700 text-white">
                  {creating ? 'Creating…' : 'Generate Tax Invoice'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
