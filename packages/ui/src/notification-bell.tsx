'use client';

import * as React from 'react';
import { cn } from './utils.js';

const KINDS = {
  class: { color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300', path: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2' },
  money: { color: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300', path: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6.5 12h.01M17.5 12h.01' },
  shop: { color: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300', path: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0' },
  person: { color: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300', path: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8' },
  certificate: { color: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300', path: 'M12 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12M8.5 13 7 22l5-3 5 3-1.5-9' },
  task: { color: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300', path: 'M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 10v4l2 2M5 3 2 6M22 6l-3-3' },
};
function KindIcon({ kind }: { kind: keyof typeof KINDS }) {
  const { color, path } = KINDS[kind] ?? KINDS.class;
  return <span aria-hidden="true" className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', color)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg></span>;
}

/** Same shape as NotificationFeed in @yogaos/contracts, which this package does not depend on. */
type NotificationItem = { id: string; kind: keyof typeof KINDS; title: string; body: string; href: string; read: boolean; createdAt: string };
type NotificationFeed = { unread: number; items: NotificationItem[]; pushKey: string };

const OFF = 'yogaos_alerts_off';
const POLL_MS = 30_000;
/** `install`: an iPhone shows alerts only for a site that was added to the Home Screen. */
type Alerts = 'checking' | 'unsupported' | 'install' | 'blocked' | 'off' | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const base64url = (buffer: ArrayBuffer | null | undefined) => (buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Call on sign-out, so that the next person on this device does not see the alerts of the last one. */
export async function stopAlertsOnThisDevice() {
  if (typeof window === 'undefined' || !supported()) return;
  try { await (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription())?.unsubscribe(); } catch { /* nothing was set up */ }
}

/** A browser cannot tell that the phone or computer itself hides its alerts, so say where that switch is. */
const systemHelp = () => {
  const ua = navigator.userAgent;
  const browser = /Edg/.test(ua) ? 'Microsoft Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Google Chrome' : 'your browser';
  if (/iPhone|iPad/.test(ua)) return 'open iPhone Settings > Notifications, choose this app and turn on Allow Notifications.';
  if (/Android/.test(ua)) return `open phone Settings > Apps > ${browser} > Notifications and turn them on.`;
  if (/Windows/.test(ua)) return `open Windows Settings > System > Notifications, turn on ${browser}, and turn off Do not disturb.`;
  if (/Mac/.test(ua)) return `open System Settings > Notifications > ${browser} and allow notifications.`;
  return `turn on notifications for ${browser} in your device settings.`;
};

const ago = (iso: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export interface NotificationBellProps {
  apiBase: string;
  token: string;
  tenantId?: string | null;
  onOpen: (href: string) => void;
}

/** Bell of the signed-in person: their alerts, and the switch that also sends them to this phone or computer. */
export function NotificationBell({ apiBase, token, tenantId, onOpen }: NotificationBellProps) {
  const [feed, setFeed] = React.useState<NotificationFeed | null>(null);
  const [open, setOpen] = React.useState(false);
  const [alerts, setAlerts] = React.useState<Alerts>('checking');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [tested, setTested] = React.useState(false);
  const [popup, setPopup] = React.useState<NotificationItem | null>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const newest = React.useRef<string | null>(null);

  const call = React.useCallback((path: string, body?: unknown) => fetch(`${apiBase}/notifications${path}`, {
    method: path ? 'POST' : 'GET', cache: 'no-store', body: path ? JSON.stringify(body ?? {}) : undefined,
    headers: { Authorization: `Bearer ${token}`, ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}), ...(path ? { 'Content-Type': 'application/json' } : {}) },
  }), [apiBase, token, tenantId]);

  React.useEffect(() => {
    let alive = true;
    newest.current = null;
    setFeed(null); setPopup(null);
    const load = async () => {
      const res = await call('').catch(() => null);
      if (!alive || !res) return;
      if (!res.ok) { if (res.status === 401 || res.status === 403) setFeed(null); return; }
      const { data } = (await res.json()) as { data: NotificationFeed };
      if (!alive) return;
      const first = data.items[0];
      if (newest.current !== null && first && !first.read && first.createdAt > newest.current) setPopup(first);
      newest.current = first?.createdAt ?? '';
      setFeed(data);
    };
    void load();
    const id = setInterval(() => void load(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [call]);

  /** Signs this browser up. The server is told every time, because it forgets devices that stopped answering. */
  const connect = React.useCallback(async (pushKey: string) => {
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    let device = await pushManager.getSubscription();
    if (device && base64url(device.options.applicationServerKey) !== pushKey) { await device.unsubscribe(); device = null; }
    device ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey });
    const res = await call('/devices', device.toJSON());
    if (!res.ok) throw new Error('This browser cannot receive alerts.');
  }, [call]);

  /** Goes through the server and the push service, the same way as a real alert. */
  const sendTest = React.useCallback(async () => {
    const device = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    const res = await call('/devices/test', { endpoint: device?.endpoint });
    if (!res.ok || !((await res.json()) as { data: { sent: boolean } }).data.sent) throw new Error('not sent');
    setTested(true);
  }, [call]);

  const testAlerts = async () => {
    setBusy(true); setError(''); setTested(false);
    try { await sendTest(); } catch { setError('The test alert could not be sent. Turn alerts off and on again.'); } finally { setBusy(false); }
  };

  const pushKey = feed?.pushKey;
  React.useEffect(() => {
    if (!pushKey) return;
    if (!supported()) { setAlerts(/iPhone|iPad/.test(navigator.userAgent) ? 'install' : 'unsupported'); return; }
    if (Notification.permission === 'denied') { setAlerts('blocked'); return; }
    if (Notification.permission !== 'granted' || localStorage.getItem(OFF)) { setAlerts('off'); return; }
    let alive = true;
    connect(pushKey).then(() => { if (alive) setAlerts('on'); }, () => { if (alive) setAlerts('off'); });
    return () => { alive = false; };
  }, [pushKey, connect]);

  const toggleAlerts = async () => {
    setBusy(true); setError(''); setTested(false);
    try {
      if (alerts === 'on') {
        localStorage.setItem(OFF, '1');
        await stopAlertsOnThisDevice();
        setAlerts('off');
      } else {
        const answer = await Notification.requestPermission();
        if (answer !== 'granted') { setAlerts(answer === 'denied' ? 'blocked' : 'off'); return; }
        localStorage.removeItem(OFF);
        await connect(pushKey!);
        setAlerts('on');
        await sendTest().catch(() => {});
      }
    } catch { setError('Alerts could not be turned on in this browser. Try again, or use Chrome.'); } finally { setBusy(false); }
  };

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onPointer = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer); };
  }, [open]);
  React.useEffect(() => {
    if (!popup) return;
    const id = setTimeout(() => setPopup(null), 10_000);
    return () => clearTimeout(id);
  }, [popup]);

  if (!feed) return null;
  const toggle = () => {
    setPopup(null);
    if (!open && feed.unread) void call('/read').catch(() => {});
    // Unread alerts keep their mark while the list is open.
    if (open) setFeed({ ...feed, unread: 0, items: feed.items.map((i) => ({ ...i, read: true })) });
    else setFeed({ ...feed, unread: 0 });
    setOpen(!open);
  };
  const go = (item: NotificationItem) => { setOpen(false); setPopup(null); onOpen(item.href); };
  const panel = 'fixed inset-x-3 top-14 z-50 rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96';

  return <div ref={root} className="shrink-0 sm:relative">
    <button type="button" aria-label={feed.unread ? `Notifications, ${feed.unread} new` : 'Notifications'} aria-expanded={open} onClick={toggle}
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
      {feed.unread > 0 && <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{feed.unread > 9 ? '9+' : feed.unread}</span>}
    </button>

    {popup && !open && <button type="button" role="status" onClick={() => go(popup)} className={cn(panel, 'flex gap-3 p-4 text-left')}>
      <KindIcon kind={popup.kind} /><span className="min-w-0"><span className="block text-sm font-bold text-stone-900 dark:text-stone-100">{popup.title}</span><span className="mt-0.5 block text-sm text-stone-600 dark:text-stone-300">{popup.body}</span></span>
    </button>}

    {open && <div role="dialog" aria-label="Notifications" className={cn(panel, 'overflow-hidden')}>
      <h2 className="border-b border-stone-100 px-4 py-3 text-sm font-bold text-stone-900 dark:border-stone-800 dark:text-stone-100">Notifications</h2>
      {alerts !== 'checking' && alerts !== 'unsupported' && <div className="border-b border-stone-100 bg-emerald-50/70 px-4 py-3 dark:border-stone-800 dark:bg-emerald-950/30">
        <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-stone-700 dark:text-stone-300">{error || (alerts === 'on' ? 'Alerts are on for this device.' : alerts === 'blocked' ? 'Alerts are blocked. Allow notifications for this site in your browser settings.' : alerts === 'install' ? 'To get alerts on iPhone: tap Share, then Add to Home Screen, and open the app from there.' : 'Get alerts on this device, even when the app is closed.')}</p>
        {(alerts === 'on' || alerts === 'off') && <button type="button" disabled={busy} onClick={() => void toggleAlerts()}
          className={cn('shrink-0 rounded-xl px-3 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60', alerts === 'on' ? 'border border-stone-300 text-stone-700 hover:bg-white dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800' : 'bg-emerald-700 text-white hover:bg-emerald-800')}>{alerts === 'on' ? 'Turn off' : 'Turn on'}</button>}
        </div>
        {alerts === 'on' && <p aria-live="polite" className="mt-2 text-xs text-stone-600 dark:text-stone-400">
          {tested && <>Test alert sent. Not on your screen? Then {systemHelp()} </>}
          <button type="button" disabled={busy} onClick={() => void testAlerts()} className="rounded font-bold text-emerald-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60 dark:text-emerald-300">{tested ? 'Send again' : 'Send a test alert'}</button>
        </p>}
      </div>}
      {feed.items.length ? <ul className="max-h-[60vh] divide-y divide-stone-100 overflow-y-auto dark:divide-stone-800">{feed.items.map((i) => <li key={i.id}>
        <button type="button" onClick={() => go(i)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none dark:hover:bg-stone-800/60 dark:focus-visible:bg-stone-800/60">
          <KindIcon kind={i.kind} />
          <span className="min-w-0 flex-1"><span className={cn('block text-sm text-stone-900 dark:text-stone-100', i.read ? 'font-medium' : 'font-bold')}>{i.title}</span><span className="mt-0.5 block break-words text-xs text-stone-600 dark:text-stone-400">{i.body}</span></span>
          <span className="flex shrink-0 flex-col items-end gap-2"><time dateTime={i.createdAt} className="text-[11px] text-stone-500 dark:text-stone-400">{ago(i.createdAt)}</time>{!i.read && <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400"><span className="sr-only">New</span></span>}</span>
        </button>
      </li>)}</ul> : <p className="px-4 py-8 text-center text-sm text-stone-500 dark:text-stone-400">Nothing yet. Class reminders and updates will show here.</p>}
    </div>}
  </div>;
}
