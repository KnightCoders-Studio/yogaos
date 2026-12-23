'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Camera, CheckCircle2, ScanFace, Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/auth-context';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../../lib/institute-api';

type Student = { id: string; name: string; phone: string; registeredAt: string | null };
type Staff = { id: string; name: string; role: string; registeredAt: string | null };
type Person = { id: string; name: string; detail: string; registeredAt: string | null };
type Overview = { ready: boolean; canRegister: boolean; canRegisterStaff: boolean; branches: { id: string; name: string }[]; students: Student[]; staff: Staff[] };
type Mark = { title: string; startsAt: string; outcome: 'MARKED' | 'ALREADY' | 'TOO_LATE'; status: string | null };
type Scan = { result: 'NO_FACE' | 'RETRY' | 'PHOTO' | 'UNKNOWN' } | { result: 'RECOGNISED'; name: string; teacher: boolean; teacherLogin: boolean; classes: Mark[] };
type Notice = { tone: 'ok' | 'warn' | 'idle'; title: string; lines: string[] };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function cameraError(e: unknown) {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'Camera permission is blocked. Allow the camera for this site in the browser, then start again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found. Connect a webcam, then start again.';
  if (name === 'NotReadableError') return 'The camera is being used by another app. Close it, then start again.';
  return errorText(e, 'The camera could not be started.');
}

/** Opens the camera while `on` is true and always switches it off again. */
function useCamera(on: boolean, deviceId: string, onError: (message: string) => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null, closed = false;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser allows the camera only on a secure (https) address.');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }) } });
        if (closed || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (!closed) onError('The camera was disconnected.'); });
        video.current.srcObject = stream;
        await video.current.play();
        const all = await navigator.mediaDevices.enumerateDevices();
        if (!closed) { setDevices(all.filter((d) => d.kind === 'videoinput')); setLive(true); }
      } catch (e) { if (!closed) onError(cameraError(e)); }
    })();
    return () => { closed = true; stream?.getTracks().forEach((t) => t.stop()); setLive(false); };
  }, [on, deviceId, onError]);
  return { video, live, devices };
}

/** Takes `count` photos (at most 640 px wide) from the running camera. Nothing is saved on this device. */
async function takeFrames(video: HTMLVideoElement, count: number, gapMs: number) {
  const canvas = document.createElement('canvas'), scale = Math.min(1, 640 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d')!, frames: string[] = [], timestamps: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i) await wait(gapMs);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL('image/jpeg', 0.85));
    timestamps.push(performance.now() / 1000);
  }
  return { frames, timestamps };
}

function Preview({ video, live }: { video: RefObject<HTMLVideoElement | null>; live: boolean }) {
  return <div className="relative aspect-video overflow-hidden rounded-2xl bg-stone-900">
    <video ref={video} muted playsInline aria-label="Camera" className="h-full w-full -scale-x-100 object-cover" />
    {!live && <p className="absolute inset-0 grid place-items-center text-sm text-stone-300">Starting the camera…</p>}
  </div>;
}

export default function FaceAttendancePage() {
  const { token, activeTenantId } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'camera' | 'faces'>('camera');
  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    try { setData(await instituteRequest<Overview>('/face-attendance', token, activeTenantId)); setError(''); }
    catch (e) { setError(errorText(e, 'Could not load face attendance')); }
  }, [token, activeTenantId]);
  useEffect(() => { void load(); }, [load]);

  return <div className="mx-auto max-w-5xl space-y-5 pb-16">
    <div>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><ScanFace className="h-6 w-6 text-emerald-600" aria-hidden />Face attendance</h1>
      <p className="text-sm text-stone-500">Teachers and offline students look at the camera when they come for class and are marked present. Online students are marked when they join the online class.</p>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button></p>}
    {!data && !error && <div className="h-64 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-800" />}
    {data && !data.ready && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Face recognition is not set up on this server yet. Teachers can still mark attendance by hand.</p>}
    {data?.ready && token && activeTenantId && <>
      {data.canRegister && <div role="group" aria-label="View" className="flex gap-2">
        <button type="button" aria-pressed={tab === 'camera'} onClick={() => setTab('camera')} className={tab === 'camera' ? buttonStyle : secondaryStyle}><Camera className="h-4 w-4" aria-hidden />Camera</button>
        <button type="button" aria-pressed={tab === 'faces'} onClick={() => setTab('faces')} className={tab === 'faces' ? buttonStyle : secondaryStyle}><UserPlus className="h-4 w-4" aria-hidden />Register faces</button>
      </div>}
      {tab === 'camera'
        ? <AttendanceCamera data={data} token={token} tenantId={activeTenantId} />
        : <Faces data={data} token={token} tenantId={activeTenantId} reload={load} />}
    </>}
  </div>;
}

function noticeFor(scan: Scan): Notice {
  if (scan.result === 'RECOGNISED') {
    if (!scan.classes.length) return { tone: 'warn', title: scan.name, lines: [scan.teacherLogin ? 'Teacher attendance works only when the studio (owner, manager or reception) opens this camera.' : `No class for you right now. Attendance opens ${scan.teacher ? '1 hour' : '30 minutes'} before a class.`] };
    return {
      tone: scan.classes.some((c) => c.status === 'PRESENT' || c.status === 'LATE') ? 'ok' : 'warn', title: scan.name,
      lines: scan.classes.map((c) => `${c.title}, ${time(c.startsAt)}: ${c.outcome === 'TOO_LATE' ? 'more than half is over, ask your teacher' : c.outcome === 'MARKED' ? c.status!.toLowerCase() : `already marked ${c.status!.toLowerCase()}`}`),
    };
  }
  if (scan.result === 'NO_FACE') return { tone: 'idle', title: 'Ready', lines: ['Look at the camera.'] };
  if (scan.result === 'RETRY') return { tone: 'idle', title: 'Hold still', lines: ['Come a little closer and look at the camera.'] };
  if (scan.result === 'PHOTO') return { tone: 'warn', title: 'Real face needed', lines: ['Photos and phone screens are not accepted.'] };
  return { tone: 'warn', title: 'Not recognised', lines: ['Ask the studio to register your face, or tell your teacher.'] };
}

function AttendanceCamera({ data, token, tenantId }: { data: Overview; token: string; tenantId: string }) {
  const [branchId, setBranchId] = useState(data.branches[0]?.id ?? '');
  const [deviceId, setDeviceId] = useState('');
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice>(noticeFor({ result: 'NO_FACE' }));
  const [marked, setMarked] = useState<{ key: string; name: string; text: string }[]>([]);
  const fail = useCallback((message: string) => { setError(message); setOn(false); }, []);
  const { video, live, devices } = useCamera(on, deviceId, fail);

  useEffect(() => {
    if (!live) return;
    let stopped = false, failures = 0;
    let lock: WakeLockSentinel | undefined;
    // A tablet at the door must not go to sleep.
    navigator.wakeLock?.request('screen').then((l) => { if (stopped) void l.release(); else lock = l; }).catch(() => undefined);
    void (async () => {
      while (!stopped && video.current) {
        let pause = 500;
        try {
          const shots = await takeFrames(video.current, 6, 150);
          if (stopped) return;
          const scan = await instituteRequest<Scan>('/face-attendance/scan', token, tenantId, 'POST', { branchId, ...shots });
          if (stopped) return;
          failures = 0;
          setError(''); setNotice(noticeFor(scan));
          if (scan.result === 'RECOGNISED') {
            const fresh = scan.classes.filter((c) => c.outcome === 'MARKED').map((c) => ({ key: `${scan.name}-${c.title}-${c.startsAt}`, name: scan.name, text: `${c.title}, ${time(c.startsAt)}` }));
            if (fresh.length) setMarked((rows) => [...fresh, ...rows]);
          }
          if (scan.result === 'RECOGNISED' || scan.result === 'UNKNOWN' || scan.result === 'PHOTO') pause = 3000;
        } catch (e) {
          if (stopped) return;
          setError(errorText(e, 'The photo could not be checked.'));
          pause = Math.min(30_000, 3000 * 2 ** failures++);
        }
        await wait(pause);
      }
    })();
    return () => { stopped = true; void lock?.release(); };
  }, [live, video, branchId, token, tenantId]);

  const tones = { ok: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100', warn: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100', idle: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200' };
  if (!data.branches.length) return <p className="text-sm text-stone-500">Add a branch in Studio Settings first.</p>;
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <section aria-label="Attendance camera" className={`${cardStyle} space-y-4`}>
      <div className="flex flex-wrap items-end gap-3">
        {data.branches.length > 1 && <label className="text-sm font-medium">Branch<select value={branchId} disabled={on} onChange={(e) => setBranchId(e.target.value)} className={`${inputStyle} mt-1`}>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
        {devices.length > 1 && <label className="text-sm font-medium">Camera<select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className={`${inputStyle} mt-1`}><option value="">Default camera</option>{devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}</select></label>}
        <button type="button" className={on ? secondaryStyle : buttonStyle} onClick={() => { setError(''); setNotice(noticeFor({ result: 'NO_FACE' })); setOn(!on); }}><Camera className="h-4 w-4" aria-hidden />{on ? 'Stop camera' : 'Start camera'}</button>
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {on ? <>
        <Preview video={video} live={live} />
        <div role="status" className={`rounded-2xl p-4 ${tones[notice.tone]}`}>
          <p className="flex items-center gap-2 text-xl font-bold">{notice.tone === 'ok' && <CheckCircle2 className="h-6 w-6" aria-hidden />}{notice.title}</p>
          {notice.lines.map((l) => <p key={l} className="text-sm">{l}</p>)}
        </div>
      </> : <p className="text-sm text-stone-500">Place a laptop, tablet or webcam at the studio entrance, start the camera at least 10 minutes before the first class and keep this page open until the last class ends. Registered teachers and students the camera has not seen by the end of a class are marked absent. If the camera was not running for the whole class, nobody is marked absent.</p>}
    </section>
    <section aria-label="Marked by this camera" className={`${cardStyle} space-y-3`}>
      <h2 className="font-bold">Marked by this camera ({marked.length})</h2>
      {marked.length ? <ul className="divide-y divide-stone-200 dark:divide-stone-800">{marked.map((m) => <li key={m.key} className="py-2 text-sm"><p className="font-semibold">{m.name}</p><p className="text-stone-500">{m.text}</p></li>)}</ul> : <p className="text-sm text-stone-500">Nobody yet since this page was opened. Students are listed on the Attendance page, teachers under Teacher attendance.</p>}
    </section>
  </div>;
}

const ROLE: Record<string, string> = { OWNER: 'Owner', MANAGER: 'Manager', INSTRUCTOR: 'Teacher', THERAPIST: 'Therapist' };

function Faces({ data, token, tenantId, reload }: { data: Overview; token: string; tenantId: string; reload: () => Promise<void> }) {
  const [group, setGroup] = useState<'students' | 'staff'>('students');
  const [search, setSearch] = useState('');
  const [chosenId, setChosenId] = useState('');
  const [message, setMessage] = useState('');
  const people = useMemo<Person[]>(() => group === 'students' ? data.students.map((s) => ({ ...s, detail: s.phone })) : data.staff.map((s) => ({ ...s, detail: ROLE[s.role] ?? s.role })), [group, data]);
  const chosen = people.find((s) => s.id === chosenId);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter((s) => !q || s.name.toLowerCase().includes(q) || s.detail.toLowerCase().includes(q));
  }, [people, search]);
  const done = async (text: string) => { setChosenId(''); setMessage(text); await reload(); };
  return <div className="grid gap-5 lg:grid-cols-2">
    <section aria-label="People" className={`${cardStyle} space-y-3`}>
      {data.canRegisterStaff && <div role="group" aria-label="Whose faces" className="flex gap-2">{(['students', 'staff'] as const).map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => { setGroup(g); setChosenId(''); setSearch(''); setMessage(''); }} className={group === g ? buttonStyle : secondaryStyle}>{g === 'students' ? 'Students' : 'Teachers'}</button>)}</div>}
      <h2 className="font-bold">{group === 'students' ? 'Students' : 'Teachers'} ({people.filter((s) => s.registeredAt).length} of {people.length} registered)</h2>
      <input aria-label="Search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputStyle} />
      <ul className="max-h-[28rem] divide-y divide-stone-200 overflow-y-auto dark:divide-stone-800">{shown.map((s) => <li key={s.id}>
        <button type="button" aria-pressed={s.id === chosenId} onClick={() => { setMessage(''); setChosenId(s.id); }} className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800 ${s.id === chosenId ? 'bg-emerald-50 dark:bg-emerald-950/40' : ''}`}>
          <span className="min-w-0"><span className="block truncate font-semibold">{s.name}</span><span className="text-stone-500">{s.detail}</span></span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${s.registeredAt ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'}`}>{s.registeredAt ? 'Registered' : 'Not registered'}</span>
        </button></li>)}</ul>
      {!shown.length && <p className="text-sm text-stone-500">Nobody found.</p>}
    </section>
    <section aria-label="Register face" className={`${cardStyle} space-y-3`}>
      {message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      {chosen ? <RegisterFace key={chosen.id} person={chosen} group={group} token={token} tenantId={tenantId} done={done} /> : <p className="text-sm text-stone-500">Choose a person to register their face. It takes a few seconds and is needed only once.</p>}
    </section>
  </div>;
}

function RegisterFace({ person, group, token, tenantId, done }: { person: Person; group: 'students' | 'staff'; token: string; tenantId: string; done: (text: string) => Promise<void> }) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const fail = useCallback((message: string) => { setError(message); setConsent(false); }, []);
  const { video, live } = useCamera(consent, '', fail);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(errorText(e, 'Could not save. Try again.')); setBusy(false); }
  };
  const register = () => run(async () => {
    const { frames } = await takeFrames(video.current!, 3, 700);
    await instituteRequest(`/face-attendance/${group}/${person.id}`, token, tenantId, 'POST', { frames, consent: true });
    await done(`${person.name} is registered. The camera will recognise them at class time.`);
  });
  const remove = () => run(async () => {
    await instituteRequest(`/face-attendance/${group}/${person.id}`, token, tenantId, 'DELETE');
    await done(`The face of ${person.name} was deleted.`);
  });
  return <>
    <h2 className="font-bold">{person.name}</h2>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy} onChange={(e) => { setError(''); setConsent(e.target.checked); }} className="mt-0.5 h-4 w-4 accent-emerald-700" /><span>{group === 'students' ? 'The student (or a parent, if under 18)' : 'The teacher'} agrees to face attendance. No photo is saved, only encrypted face measurements, and they can ask to delete them at any time.</span></label>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {consent && <><Preview video={video} live={live} /><p className="text-sm text-stone-500">Only this person in view, face towards the light, looking at the camera.</p></>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !consent || !live} onClick={() => void register()} className={buttonStyle}><Camera className="h-4 w-4" aria-hidden />{busy ? 'Saving…' : person.registeredAt ? 'Register again' : 'Register face'}</button>
      {person.registeredAt && !confirmRemove && <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className={secondaryStyle}><Trash2 className="h-4 w-4" aria-hidden />Delete face</button>}
      {confirmRemove && <><button type="button" disabled={busy} onClick={() => void remove()} className={`${secondaryStyle} text-rose-700`}>Yes, delete</button><button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className={secondaryStyle}>Keep</button></>}
    </div>
  </>;
}
