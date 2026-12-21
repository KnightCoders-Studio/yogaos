'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  ReminderCategory,
  ReminderItem,
  ReminderPriority,
  ReminderTemplateItem,
} from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, SkeletonCard } from '@yogaos/ui';
import {
  AlarmClock,
  Bell,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/auth-context';

const CATEGORIES: ReminderCategory[] = [
  'GENERAL',
  'CLASS',
  'FEE',
  'LEAD',
  'REGISTRATION',
  'FOLLOW_UP',
  'TASK',
  'PERSONAL',
];
const PRIORITIES: ReminderPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

async function reminderFetch<T>(
  token: string,
  tenantId: string,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
  const res = await fetch(`${base}${path}`, {
    ...options,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Tenant-Id': tenantId,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...((options.headers as Record<string, string>) || {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `Request failed (${res.status})`;
    throw new Error(Array.isArray(msg) ? msg.join(', ') : String(msg));
  }
  return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
}

function defaultDueLocal(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function RemindersPage() {
  const { token, activeTenantId, activeRole, isLoading } = useAuth();
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'due' | 'team' | 'completed'>('all');
  const [items, setItems] = useState<ReminderItem[]>([]);
  const [templates, setTemplates] = useState<ReminderTemplateItem[]>([]);
  const [channels, setChannels] = useState<
    Array<{ channel: string; label: string; configured: boolean; provider: string; requiredEnv: string[]; note: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ReminderCategory>('GENERAL');
  const [priority, setPriority] = useState<ReminderPriority>('MEDIUM');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'TEAM'>('PRIVATE');
  const [dueAtLocal, setDueAtLocal] = useState(defaultDueLocal);
  const [recurrence, setRecurrence] = useState<'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY'>('NONE');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const loadData = useCallback(async () => {
    if (!token || !activeTenantId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [rows, tpls, chs] = await Promise.all([
        reminderFetch<ReminderItem[]>(token, activeTenantId, `/reminders?filter=${filter}`),
        reminderFetch<ReminderTemplateItem[]>(token, activeTenantId, '/reminders/templates').catch(() => []),
        reminderFetch<any[]>(token, activeTenantId, '/reminders/channels').catch(() => []),
      ]);
      setItems(Array.isArray(rows) ? rows : []);
      setTemplates(Array.isArray(tpls) ? tpls : []);
      setChannels(Array.isArray(chs) ? chs : []);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('yogaos-reminders-changed'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load reminders.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, filter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !activeTenantId || title.trim().length < 2) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await reminderFetch(token, activeTenantId, '/reminders', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          category,
          priority,
          visibility,
          dueAt: new Date(dueAtLocal).toISOString(),
          advanceMinutes: [15],
          recurrenceRule: recurrence,
        }),
      });
      setTitle('');
      setDescription('');
      setDueAtLocal(defaultDueLocal());
      setShowCreate(false);
      setMessage('Reminder scheduled.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not create reminder.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (
    id: string,
    action: 'ACKNOWLEDGE' | 'SNOOZE' | 'COMPLETE' | 'CANCEL',
    snoozeMinutes = 15
  ) => {
    if (!token || !activeTenantId) return;
    setError(null);
    try {
      await reminderFetch(token, activeTenantId, `/reminders/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, snoozeMinutes }),
      });
      setMessage(`Reminder updated (${action.toLowerCase()}).`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not update reminder.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!token || !activeTenantId) return;
    setError(null);
    try {
      await reminderFetch(token, activeTenantId, `/reminders/${id}`, { method: 'DELETE' });
      setMessage('Reminder deleted.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not delete reminder.');
    }
  };

  const handleSync = async () => {
    if (!token || !activeTenantId || syncing) return;
    setSyncing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await reminderFetch<{
        created: { classes: number; leads: number; finance: number; registrations: number; total: number };
        skippedExisting: number;
      }>(token, activeTenantId, '/reminders/sync', { method: 'POST' });
      setMessage(
        `Sync complete: ${res.created.total} new reminder(s) added (Classes: ${res.created.classes}, Leads: ${res.created.leads}, Finance: ${res.created.finance}, Registrations: ${res.created.registrations}; skipped ${res.skippedExisting} existing).`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not sync studio reminders.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDispatch = async (id: string, channel: 'EMAIL' | 'WHATSAPP' | 'TELEGRAM') => {
    if (!token || !activeTenantId) return;
    const label = channel === 'EMAIL' ? 'email address' : channel === 'WHATSAPP' ? 'E.164 phone number (+91...)' : 'Telegram chat ID';
    const target = window.prompt(`Enter destination ${label}:`);
    if (target === null) return;
    setError(null);
    setMessage(null);
    try {
      const res = await reminderFetch<{ sent: boolean; message: string }>(
        token,
        activeTenantId,
        `/reminders/${id}/dispatch`,
        { method: 'POST', body: JSON.stringify({ channel, target }) }
      );
      if (res.sent) setMessage(res.message);
      else setError(res.message);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Dispatch failed.');
    }
  };

  const applyTemplate = (t: ReminderTemplateItem) => {
    setTitle(t.title);
    setDescription(t.description || '');
    setCategory(t.category);
    setPriority(t.priority);
    setRecurrence((t.recurrenceRule as any) || 'NONE');
    setShowCreate(true);
  };

  if (isLoading) return <p className="p-6 text-sm text-stone-500">Loading reminders…</p>;
  if (!token || !activeTenantId) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <CardHeader>
          <CardTitle>Sign in required</CardTitle>
          <CardDescription>Sign in to manage your studio reminders.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const overdueCount = items.filter((r) => r.effectiveStatus === 'OVERDUE').length;
  const activeCount = items.filter((r) => !['COMPLETED', 'CANCELLED'].includes(r.status)).length;
  const completedCount = items.filter((r) => r.status === 'COMPLETED').length;

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 dark:border-stone-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            <Bell className="h-6 w-6 text-emerald-700" />
            Reminders
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Stage 1 In-App Reminders · Connected with Leo AI lookup. External WhatsApp/Email/Telegram channels can be added in Stage 3.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void handleSync()} disabled={syncing}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync Studio Triggers'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New Reminder
          </Button>
        </div>
      </div>

      {/* Summary Counters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-stone-500">Active</p>
              <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">{activeCount}</p>
            </div>
            <Clock className="h-6 w-6 text-emerald-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-stone-500">Overdue</p>
              <p className="text-2xl font-bold text-rose-600">{overdueCount}</p>
            </div>
            <AlarmClock className="h-6 w-6 text-rose-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-stone-500">Completed</p>
              <p className="text-2xl font-bold text-emerald-700">{completedCount}</p>
            </div>
            <CheckCircle2 className="h-6 w-6 text-emerald-700" />
          </CardContent>
        </Card>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {/* External Channels (Stage 3) */}
      {channels.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Delivery Channels (Stage 3)</CardTitle>
            <CardDescription className="text-xs">
              Live provider configuration status. External sends are never simulated when credentials are missing.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {channels.map((ch) => (
              <div
                key={ch.channel}
                className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs dark:border-stone-800 dark:bg-stone-900/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">{ch.label}</span>
                  <Badge variant={ch.configured ? 'success' : 'outline'} className="text-[10px]">
                    {ch.configured ? 'Configured' : 'Setup Required'}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] text-stone-500">{ch.provider}</p>
                <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">{ch.note}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5 text-xs font-medium">
        {(['all', 'upcoming', 'due', 'team', 'completed'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1.5 capitalize transition-colors ${
              filter === f
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-stone-200 bg-white text-stone-700 hover:border-emerald-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {templates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-stone-500">Templates:</span>
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyTemplate(t)}
              className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
            >
              + {t.name}
            </button>
          ))}
        </div>
      )}

      {/* Reminders List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => <SkeletonCard key={k} lines={2} />)}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <Bell className="mx-auto h-8 w-8 text-stone-300 dark:text-stone-700" />
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">No reminders here yet</p>
            <p className="text-xs text-stone-500">Create a reminder for a class, fee follow-up, lead call, or personal task.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((r) => {
            const isOverdue = r.effectiveStatus === 'OVERDUE';
            const isClosed = r.status === 'COMPLETED' || r.status === 'CANCELLED';
            return (
              <Card
                key={r.id}
                className={isOverdue ? 'border-rose-300 dark:border-rose-900' : ''}
              >
                <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-sm font-semibold ${isClosed ? 'line-through text-stone-400' : 'text-stone-900 dark:text-stone-100'}`}>
                        {r.title}
                      </span>
                      <Badge variant={isOverdue ? 'destructive' : r.status === 'COMPLETED' ? 'success' : 'outline'} className="text-[10px]">
                        {r.effectiveStatus}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">{r.category}</Badge>
                      <Badge
                        variant={r.priority === 'URGENT' || r.priority === 'HIGH' ? 'destructive' : 'outline'}
                        className="text-[10px]"
                      >
                        {r.priority}
                      </Badge>
                      {r.visibility === 'TEAM' && (
                        <Badge variant="default" className="text-[10px]">TEAM</Badge>
                      )}
                    </div>
                    {r.description && (
                      <p className="text-xs text-stone-600 dark:text-stone-400">{r.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-500">
                      <span>Due: {new Date(r.snoozedUntil || r.dueAt).toLocaleString()}</span>
                      {r.recipientName && <span>For: {r.recipientName}</span>}
                      {r.recurrenceRule && <span>Repeats: {r.recurrenceRule}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isClosed && (
                      <>
                        {r.status !== 'ACKNOWLEDGED' && (
                          <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleAction(r.id, 'ACKNOWLEDGE')}>
                            Acknowledge
                          </Button>
                        )}
                        <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleAction(r.id, 'SNOOZE', 15)}>
                          Snooze 15m
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleDispatch(r.id, 'WHATSAPP')}>
                          WhatsApp
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleDispatch(r.id, 'EMAIL')}>
                          Email
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleDispatch(r.id, 'TELEGRAM')}>
                          Telegram
                        </Button>
                        <Button variant="primary" size="sm" className="h-7 text-[11px]" onClick={() => void handleAction(r.id, 'COMPLETE')}>
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Done
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleAction(r.id, 'CANCEL')}>
                          <XCircle className="mr-1 h-3 w-3" />
                          Cancel
                        </Button>
                      </>
                    )}
                    {(activeRole === 'OWNER' || isClosed) && (
                      <Button variant="outline" size="sm" className="h-7 px-2 text-rose-600" onClick={() => void handleDelete(r.id)} title="Delete reminder">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Reminder Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-stone-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">New Reminder</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded p-1 text-stone-500 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Follow up with evening batch students"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Notes (optional)</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Due Date &amp; Time *</label>
                  <input
                    type="datetime-local"
                    required
                    value={dueAtLocal}
                    onChange={(e) => setDueAtLocal(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ReminderCategory)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  >
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as ReminderPriority)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  >
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Visibility</label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as 'PRIVATE' | 'TEAM')}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                  >
                    <option value="PRIVATE">Private (Only me &amp; Owner)</option>
                    <option value="TEAM">Team (All studio staff)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Repeat</label>
                <select
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value as any)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950"
                >
                  <option value="NONE">One-time</option>
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 border-t border-stone-200 pt-3 dark:border-stone-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowCreate(false)}>Cancel</Button>
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  {saving ? 'Saving…' : 'Schedule Reminder'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
