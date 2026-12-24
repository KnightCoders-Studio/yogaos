'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DisconnectReason, Room, RoomEvent, Track, type LocalParticipant, type Participant, type TrackPublication } from 'livekit-client';
import { cn } from './utils.js';

type VideoAccess = { serverUrl: string; token: string; endsAt: string; serverTime: string };
/** The teacher's button that starts or closes the sequence player for the whole class. */
export type ClassPlayerControl = { on: boolean; busy: boolean; toggle: () => void };

type Tile = { id: string; participant: Participant; publication?: TrackPublication; screen: boolean };

const isTeacher = (p: Participant) => p.identity.startsWith('staff-');
const initials = (name: string) => name.trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() || '?';

/** One shared screen (when there is one) and one tile per person: teachers first, and a teacher's own picture last so the students lead. */
function tilesOf(room: Room | null, host: boolean): Tile[] {
  if (!room) return [];
  const place = (p: Participant) => (host && p === room.localParticipant ? 2 : isTeacher(p) ? 0 : 1);
  const people: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()].sort((a, b) => place(a) - place(b));
  const shared = people.flatMap((p) => {
    const publication = p.getTrackPublication(Track.Source.ScreenShare);
    return publication?.track ? [{ id: `${p.identity}:screen`, participant: p, publication, screen: true }] : [];
  });
  return [...shared, ...people.map((p) => ({ id: p.identity, participant: p, publication: p.getTrackPublication(Track.Source.Camera), screen: false }))];
}

function VideoTile({ tile, local, big, pinned, onPin }: { tile: Tile; local: boolean; big: boolean; pinned: boolean; onPin: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const { participant, publication, screen } = tile;
  const track = publication && !publication.isMuted ? publication.videoTrack : undefined;
  useEffect(() => {
    const element = video.current;
    if (!track || !element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  const name = participant.name || 'Participant';
  const label = screen ? `${name} is sharing the screen` : `${name}${local ? ' (You)' : isTeacher(participant) ? ' · Teacher' : ''}`;
  return (
    <button type="button" onClick={onPin} aria-pressed={pinned} aria-label={`${label}. ${pinned ? 'Show everyone' : 'Make bigger'}`}
      className={cn('relative block h-full min-h-0 w-full min-w-0 cursor-pointer overflow-hidden rounded-xl bg-stone-800 text-left ring-2 ring-inset focus-visible:outline-none focus-visible:ring-white',
        participant.isSpeaking && !screen ? 'ring-emerald-400' : 'ring-transparent')}>
      {track
        ? <video ref={video} autoPlay playsInline muted className={cn('absolute inset-0 h-full w-full object-contain', local && !screen && '-scale-x-100')} />
        : <span className="absolute inset-0 flex items-center justify-center"><span className={cn('flex items-center justify-center rounded-full bg-emerald-700 font-semibold text-white', big ? 'h-24 w-24 text-3xl' : 'h-12 w-12 text-base')}>{initials(name)}</span></span>}
      <span className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-black/70 px-2 py-1 text-xs text-white">
        {!screen && !participant.isMicrophoneEnabled && <span aria-label="Mic off" className="mr-1.5 text-rose-300">Mic off</span>}{label}
      </span>
    </button>
  );
}

/** Turns on camera and mic together (one question from the browser); without one of them the other still comes on. */
async function turnOnMedia(me: LocalParticipant): Promise<string> {
  try {
    await me.enableCameraAndMicrophone();
    return '';
  } catch {
    const camera = await me.setCameraEnabled(true).then(() => true, () => false);
    const mic = await me.setMicrophoneEnabled(true).then(() => true, () => false);
    if (camera && mic) return '';
    return `Your ${!camera && !mic ? 'camera and mic are' : !camera ? 'camera is' : 'mic is'} off. Allow it for this site in the browser (lock icon near the address), check that no other app is using it, then press the button below.`;
  }
}

function RemoteAudio({ publication }: { publication: TrackPublication }) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = publication.audioTrack;
  useEffect(() => {
    const element = audio.current;
    if (!track || !element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return <audio ref={audio} autoPlay />;
}

const ICONS = {
  mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" /></>,
  camera: <><rect x="2" y="6" width="13" height="12" rx="2" /><path d="m15 11 7-4v10l-7-4" /></>,
  screen: <><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 14V8m-3 3 3-3 3 3" /></>,
  player: <><circle cx="12" cy="12" r="10" /><path d="m10 8 6 4-6 4z" /></>,
  sound: <><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></>,
  grow: <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />,
  shrink: <path d="M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5" />,
  leave: <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />,
};

function Control({ icon, label, onClick, disabled, tone = 'plain', pressed }: { icon: keyof typeof ICONS; label: string; onClick: () => void; disabled?: boolean; tone?: 'plain' | 'off' | 'leave' | 'attention'; pressed?: boolean }) {
  const crossed = tone === 'off' && (icon === 'mic' || icon === 'camera');
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={pressed}
      className={cn('flex min-w-14 cursor-pointer flex-col items-center gap-1 rounded-xl px-2 py-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-20 sm:text-xs',
        tone === 'leave' ? 'bg-rose-600 text-white hover:bg-rose-700' : tone === 'attention' ? 'bg-amber-400 text-stone-950 hover:bg-amber-300' : tone === 'off' ? 'text-rose-300 hover:bg-stone-800' : 'text-white hover:bg-stone-800')}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[icon]}{crossed && <path d="M3 3l18 18" />}</svg>
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

/**
 * The video class, inside YogaOS. It opens over the whole window like a meeting app; "Small view" puts it
 * back in the page, so a teacher can mark attendance next to it. The connection stays open either way.
 */
export function LiveClassroom({ access, title = 'Online class', host = false, player, playerControl, alert, onConnected, onLeave, onClosed, onError }: {
  access: VideoAccess;
  title?: string;
  host?: boolean;
  /** The sequence player, shown next to the cameras while it is on. */
  player?: ReactNode;
  playerControl?: ClassPlayerControl;
  /** A problem from the page behind the class, e.g. the player did not start. */
  alert?: string | null;
  onConnected?: () => Promise<void>;
  onLeave?: () => Promise<void>;
  onClosed: () => void;
  onError: (message: string) => void;
}) {
  const room = useRef<Room | null>(null);
  const section = useRef<HTMLElement>(null);
  const callbacks = useRef({ onConnected, onLeave, onClosed, onError });
  callbacks.current = { onConnected, onLeave, onClosed, onError };
  const [status, setStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [enableSound, setEnableSound] = useState(false);
  const [busy, setBusy] = useState(true);
  const [large, setLarge] = useState(true);
  const [pinned, setPinned] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [, setRevision] = useState(0);

  // The browser's top layer keeps the class above the site header and every other floating part of the page.
  useLayoutEffect(() => {
    const element = section.current;
    if (!large || !element?.showPopover) return;
    element.popover = 'manual';
    element.showPopover();
    return () => {
      if (element.isConnected) element.hidePopover();
      element.removeAttribute('popover');
    };
  }, [large]);

  // The page behind a full-window class must not scroll.
  useEffect(() => {
    if (!large) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, [large]);

  useEffect(() => {
    const connection = new Room({ adaptiveStream: true, dynacast: true });
    room.current = connection;
    let current = true;
    let closing = false;
    const refresh = () => { if (current) setRevision((value) => value + 1); };
    const close = (message?: string) => {
      if (!current || closing) return;
      closing = true;
      if (message) callbacks.current.onError(message);
      callbacks.current.onClosed();
    };
    for (const event of [
      RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished,
      RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged,
    ] as const) connection.on(event, refresh);
    connection
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setEnableSound(!connection.canPlaybackAudio))
      .on(RoomEvent.Reconnecting, () => setStatus('reconnecting'))
      .on(RoomEvent.Reconnected, () => setStatus('connected'))
      .on(RoomEvent.Disconnected, (reason) => close(
        reason === DisconnectReason.DUPLICATE_IDENTITY ? 'You joined this class from another tab or device, so it closed here.'
          : reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.CLIENT_INITIATED ? undefined
            : 'The connection to the class was lost. Join again.'));

    const timer = window.setTimeout(() => close(), Math.min(2 ** 31 - 1, Math.max(0, Date.parse(access.endsAt) - Date.parse(access.serverTime))));
    void connection.connect(access.serverUrl, access.token, { autoSubscribe: true })
      .then(async () => {
        if (!current) return;
        setStatus('connected');
        refresh();
        // Like any meeting: camera and mic come on by themselves. The browser asks the person first.
        void turnOnMedia(connection.localParticipant).then((problem) => {
          if (!current) return;
          if (problem) setNotice(problem);
          setBusy(false);
          refresh();
        });
        // Recording the arrival can fail while the video works: the person stays in the class.
        await callbacks.current.onConnected?.().catch((error) => {
          if (current) setNotice(`You are in the class, but attendance was not recorded${error instanceof Error && error.message ? `: ${error.message}` : '.'} Tell your teacher.`);
        });
      })
      .catch(() => close('Could not connect to the video class. Check your internet and join again. If it keeps happening, tell the studio.'));

    return () => {
      current = false;
      clearTimeout(timer);
      connection.removeAllListeners();
      void connection.disconnect();
      room.current = null;
    };
  }, [access]);

  async function setMedia(kind: 'camera' | 'microphone' | 'screen') {
    const me = room.current?.localParticipant;
    if (!me) return;
    setBusy(true);
    setNotice('');
    try {
      if (kind === 'screen') await me.setScreenShareEnabled(!me.isScreenShareEnabled, { audio: true });
      else if (kind === 'camera') await me.setCameraEnabled(!me.isCameraEnabled);
      else await me.setMicrophoneEnabled(!me.isMicrophoneEnabled);
    } catch {
      setNotice(kind === 'screen'
        ? 'Screen sharing was cancelled or is not available in this browser.'
        : `The ${kind} could not start. Allow it for this site in the browser (lock icon near the address) and check that no other app is using it.`);
    } finally {
      setBusy(false);
      setRevision((value) => value + 1);
    }
  }

  async function leave() {
    setBusy(true);
    try {
      await callbacks.current.onLeave?.();
      callbacks.current.onClosed();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Your check-out could not be recorded. Try again.');
      setBusy(false);
    }
  }

  const connection = room.current;
  const me = connection?.localParticipant;
  const ready = status === 'connected';
  const tiles = status === 'connecting' ? [] : tilesOf(connection, host);
  const teacherHere = tiles.some((t) => isTeacher(t.participant));
  // The big picture: what the person picked, else a shared screen, else (for students) the teacher.
  const main = tiles.find((t) => t.id === pinned) ?? tiles.find((t) => t.screen) ?? (host ? undefined : tiles.find((t) => isTeacher(t.participant)));
  const rest = tiles.filter((t) => t !== main);
  const people = tiles.filter((t) => !t.screen).length;
  const audio = connection ? [...connection.remoteParticipants.values()].flatMap((p) => [...p.audioTrackPublications.values()].filter((x) => x.audioTrack)) : [];
  const tile = (t: Tile, big: boolean): ReactNode => <VideoTile key={t.id} tile={t} local={t.participant === me} big={big} pinned={pinned === t.id} onPin={() => setPinned(pinned === t.id ? null : t.id)} />;
  const columns = rest.length <= 1 ? '' : rest.length <= 4 ? 'sm:grid-cols-2' : 'grid-cols-2 lg:grid-cols-3';

  return (
    <section ref={section} aria-label="Online classroom" className={cn('flex flex-col overflow-hidden bg-stone-950 text-stone-100', large ? 'fixed inset-0 z-[100] m-0 h-dvh max-h-none w-full max-w-none border-0 p-0' : 'relative h-[70vh] min-h-96 rounded-2xl border border-stone-700')}>
      <div className="flex items-center justify-between gap-3 px-3 py-2 sm:px-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold sm:text-base">{title}</h2>
          <p aria-live="polite" className="flex items-center gap-1.5 text-xs text-stone-300">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', ready ? 'bg-emerald-400' : 'bg-amber-400')} />
            {ready ? `In the class · ${people} ${people === 1 ? 'person' : 'people'}` : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting to the class…'}
          </p>
        </div>
        <button type="button" onClick={() => setLarge(!large)} className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-stone-700 px-3 py-1.5 text-xs font-medium hover:bg-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">{large ? ICONS.shrink : ICONS.grow}</svg>{large ? 'Small view' : 'Full view'}
        </button>
      </div>
      {alert && <p role="alert" className="mx-3 mb-2 rounded-lg bg-rose-100 px-3 py-2 text-xs text-rose-950 sm:mx-4">{alert}</p>}
      {notice && <p role="alert" className="mx-3 mb-2 flex items-start justify-between gap-3 rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-950 sm:mx-4"><span>{notice}</span><button type="button" onClick={() => setNotice('')} className="cursor-pointer font-semibold underline">Close</button></p>}
      {ready && !host && !teacherHere && <p role="status" className="mx-3 mb-2 rounded-lg bg-stone-800 px-3 py-2 text-center text-xs text-stone-200 sm:mx-4">Your teacher has not joined yet. Stay here, the class starts when they come in.</p>}

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 sm:px-4">
        {tiles.length === 0 ? <p className="flex flex-1 items-center justify-center text-center text-sm text-stone-300">Connecting to the class…</p>
          : player ? <div className={cn('flex min-h-0 flex-1 flex-col gap-2 lg:grid', host ? 'lg:grid-cols-2' : 'lg:grid-cols-[3fr_2fr]')}>
            <div className="h-[48%] min-h-0 shrink-0 lg:h-full">{player}</div>
            <div className={cn('grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-start gap-2 overflow-y-auto', !main && rest.length <= 2 && 'lg:grid-cols-1')}>
              {main && <div className="col-span-2 aspect-video">{tile(main, true)}</div>}
              {rest.map((t) => <div key={t.id} className="aspect-video">{tile(t, false)}</div>)}
            </div>
          </div>
          : main ? <>
            <div className="min-h-0 flex-1">{tile(main, true)}</div>
            {rest.length > 0 && <div className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-32">{rest.map((t) => <div key={t.id} className="h-full w-36 shrink-0 sm:w-52">{tile(t, false)}</div>)}</div>}
          </> : <div className={cn('grid min-h-0 flex-1 auto-rows-fr gap-2 overflow-y-auto', columns)}>{rest.map((t) => <div key={t.id} className="min-h-32">{tile(t, true)}</div>)}</div>}
      </div>
      {audio.map((publication) => <RemoteAudio key={publication.trackSid} publication={publication} />)}

      <div className="flex flex-wrap items-center justify-center gap-1 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:gap-2">
        <Control icon="mic" label={me?.isMicrophoneEnabled ? 'Mic on' : 'Mic off'} tone={me?.isMicrophoneEnabled ? 'plain' : 'off'} pressed={!!me?.isMicrophoneEnabled} disabled={busy || !ready} onClick={() => void setMedia('microphone')} />
        <Control icon="camera" label={me?.isCameraEnabled ? 'Camera on' : 'Camera off'} tone={me?.isCameraEnabled ? 'plain' : 'off'} pressed={!!me?.isCameraEnabled} disabled={busy || !ready} onClick={() => void setMedia('camera')} />
        {host && <Control icon="screen" label={me?.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'} tone={me?.isScreenShareEnabled ? 'attention' : 'plain'} pressed={!!me?.isScreenShareEnabled} disabled={busy || !ready} onClick={() => void setMedia('screen')} />}
        {playerControl && <Control icon="player" label={playerControl.on ? 'Close player' : 'Play sequence'} tone={playerControl.on ? 'attention' : 'plain'} pressed={playerControl.on} disabled={playerControl.busy || !ready} onClick={playerControl.toggle} />}
        {enableSound && <Control icon="sound" label="Turn on sound" tone="attention" onClick={() => void room.current?.startAudio()} />}
        <Control icon="leave" label="Leave" tone="leave" disabled={busy} onClick={() => void leave()} />
      </div>
    </section>
  );
}
