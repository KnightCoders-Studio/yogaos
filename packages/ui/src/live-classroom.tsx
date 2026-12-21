'use client';

import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type Track as MediaTrack } from 'livekit-client';
import { Button } from './button.js';

type VideoAccess = { serverUrl: string; token: string; endsAt: string; serverTime: string };
export type LivePosePresentation = {
  key: string;
  name: string;
  phase: string;
  progress: string;
  status: string;
  cues?: string | null;
  imageUrl?: string | null;
  videoUrl?: string | null;
  audioUrl?: string | null;
};

export function LiveClassroom({ access, host = false, presentation, onConnected, onLeave, onClosed, onError }: {
  access: VideoAccess;
  host?: boolean;
  presentation?: LivePosePresentation | null;
  onConnected?: () => Promise<void>;
  onLeave?: () => Promise<void>;
  onClosed: () => void;
  onError: (message: string) => void;
}) {
  const room = useRef<Room | null>(null);
  const remoteVideo = useRef<HTMLDivElement>(null);
  const remoteAudio = useRef<HTMLDivElement>(null);
  const localVideo = useRef<HTMLDivElement>(null);
  const poseVideo = useRef<HTMLVideoElement>(null);
  const poseAudio = useRef<HTMLAudioElement>(null);
  const callbacks = useRef({ onConnected, onLeave, onClosed, onError });
  callbacks.current = { onConnected, onLeave, onClosed, onError };
  const [status, setStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [microphone, setMicrophone] = useState(false);
  const [camera, setCamera] = useState(false);
  const [enableSound, setEnableSound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waitingForVideo, setWaitingForVideo] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const media = [poseVideo.current, poseAudio.current];
    for (const element of media) {
      if (!element) continue;
      if (presentation?.status === 'RUNNING') void element.play().catch(() => {});
      else element.pause();
    }
  }, [presentation?.key, presentation?.status]);

  useEffect(() => {
    const connection = new Room({ adaptiveStream: true, dynacast: true });
    room.current = connection;
    let current = true;
    let closing = false;
    const tracks = new Map<MediaTrack, HTMLMediaElement>();
    const videoTiles = new Map<MediaTrack, HTMLDivElement>();
    const refresh = () => { if (current) setRevision(value => value + 1); };
    const attach = (track: MediaTrack, isLocal: boolean, name?: string) => {
      const thumbnail = isLocal && track.source !== Track.Source.ScreenShare;
      const container = track.kind === Track.Kind.Audio ? remoteAudio.current : thumbnail ? localVideo.current : remoteVideo.current;
      if (!container || (isLocal && track.kind !== Track.Kind.Video) || tracks.has(track)) return;
      const element = track.attach();
      element.className = 'h-full w-full bg-stone-950 object-contain';
      if (isLocal) element.muted = true;
      if (track.kind === Track.Kind.Video) {
        const tile = document.createElement('div');
        tile.className = 'relative aspect-video min-w-0 overflow-hidden rounded-lg border border-stone-700 bg-stone-950';
        const label = document.createElement('span');
        label.className = 'absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded bg-black/75 px-2 py-1 text-xs text-white';
        label.textContent = `${name || (isLocal ? 'You' : 'Participant')}${track.source === Track.Source.ScreenShare ? ' · Screen' : ''}`;
        tile.appendChild(element);
        tile.appendChild(label);
        container.appendChild(tile);
        videoTiles.set(track, tile);
      } else {
        container.appendChild(element);
      }
      tracks.set(track, element);
      setWaitingForVideo(!remoteVideo.current?.childElementCount);
      refresh();
    };
    const detach = (track: MediaTrack) => {
      const element = tracks.get(track);
      if (!element) return;
      track.detach(element);
      (videoTiles.get(track) || element).remove();
      videoTiles.delete(track);
      tracks.delete(track);
      setWaitingForVideo(!remoteVideo.current?.childElementCount);
      refresh();
    };
    connection
      .on(RoomEvent.TrackSubscribed, (track, _publication, participant) => attach(track, false, participant.name))
      .on(RoomEvent.TrackUnsubscribed, detach)
      .on(RoomEvent.LocalTrackPublished, publication => { if (publication.track) attach(publication.track, true, connection.localParticipant.name || 'You'); })
      .on(RoomEvent.LocalTrackUnpublished, publication => { if (publication.track) detach(publication.track); })
      .on(RoomEvent.ParticipantConnected, refresh)
      .on(RoomEvent.ParticipantDisconnected, refresh)
      .on(RoomEvent.TrackMuted, refresh)
      .on(RoomEvent.TrackUnmuted, refresh)
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setEnableSound(!connection.canPlaybackAudio))
      .on(RoomEvent.Reconnecting, () => setStatus('reconnecting'))
      .on(RoomEvent.Reconnected, () => setStatus('connected'))
      .on(RoomEvent.Disconnected, () => { if (current && !closing) callbacks.current.onClosed(); });

    const endAfterMs = Math.max(0, Date.parse(access.endsAt) - Date.parse(access.serverTime));
    const timer = window.setTimeout(() => { if (current) callbacks.current.onClosed(); }, endAfterMs);
    let connected = false;
    void connection.connect(access.serverUrl, access.token, { autoSubscribe: true })
      .then(async () => {
        if (!current) return;
        connected = true;
        await callbacks.current.onConnected?.();
        if (current) { setStatus('connected'); refresh(); }
      })
      .catch(error => {
        if (!current) return;
        closing = true;
        callbacks.current.onError(connected && error instanceof Error ? error.message : 'Could not connect to the video room. Try joining again.');
        callbacks.current.onClosed();
      });

    return () => {
      current = false;
      clearTimeout(timer);
      connection.removeAllListeners();
      tracks.forEach((element, track) => { track.detach(element); (videoTiles.get(track) || element).remove(); });
      void connection.disconnect();
      room.current = null;
    };
  }, [access]);

  async function setMedia(kind: 'camera' | 'microphone' | 'screen') {
    const participant = room.current?.localParticipant;
    if (!participant) return;
    setBusy(true);
    try {
      if (kind === 'screen') {
        await participant.setScreenShareEnabled(!participant.isScreenShareEnabled);
      } else if (kind === 'camera') {
        await participant.setCameraEnabled(!camera);
        setCamera(!camera);
      } else {
        await participant.setMicrophoneEnabled(!microphone);
        setMicrophone(!microphone);
      }
      setRevision(value => value + 1);
    } catch {
      callbacks.current.onError(kind === 'screen'
        ? 'Screen sharing was cancelled or is unavailable in this browser.'
        : 'Allow access to your camera or microphone in the browser and retry.');
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    try {
      await callbacks.current.onLeave?.();
      callbacks.current.onClosed();
    } catch (error) {
      callbacks.current.onError(error instanceof Error ? error.message : 'Unable to record check-out');
      setBusy(false);
    }
  }

  const connection = room.current;
  const participants = connection ? [connection.localParticipant, ...connection.remoteParticipants.values()] : [];
  void revision;

  return (
    <section aria-label="Online classroom" className="overflow-hidden rounded-2xl border border-stone-700/90 bg-stone-950 text-stone-100 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/90 bg-stone-900/50 p-3.5">
        <div>
          <p aria-live="polite" className="inline-flex items-center gap-2 text-sm font-medium">
            <span className={`h-2 w-2 rounded-full ${status === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-pulse'}`} />
            {status === 'connected' ? 'In the classroom' : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting to class…'}
          </p>
          {status === 'connected' && <p className="text-xs text-stone-400 mt-0.5">{participants.length} {participants.length === 1 ? 'participant' : 'participants'} · Camera and mic start off</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy || status !== 'connected'} aria-pressed={camera} onClick={() => void setMedia('camera')}>Camera {camera ? 'on' : 'off'}</Button>
          <Button size="sm" variant="secondary" disabled={busy || status !== 'connected'} aria-pressed={microphone} onClick={() => void setMedia('microphone')}>Mic {microphone ? 'on' : 'off'}</Button>
          {host && <Button size="sm" variant="secondary" disabled={busy || status !== 'connected'} aria-pressed={Boolean(connection?.localParticipant.isScreenShareEnabled)} onClick={() => void setMedia('screen')}>{connection?.localParticipant.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}</Button>}
          {enableSound && <Button size="sm" variant="secondary" onClick={() => void room.current?.startAudio()}>Enable sound</Button>}
          <Button size="sm" variant="danger" disabled={busy || status === 'connecting'} onClick={() => void leave()}>Leave class</Button>
        </div>
      </div>
      <div className="relative min-h-52 space-y-3 p-3 sm:min-h-72">
        {presentation && <div className="animate-section-enter overflow-hidden rounded-2xl border border-emerald-600/45 bg-stone-900/95 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-700 px-4 py-2 text-xs">
            <span className="font-semibold text-emerald-300">Guided pose · {presentation.progress}</span>
            <span className="text-stone-300">{presentation.status.replaceAll('_', ' ')} · {presentation.phase.replaceAll('_', ' ')}</span>
          </div>
          <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,0.45fr)]">
            <div className="flex min-h-44 items-center justify-center overflow-hidden rounded-lg bg-black sm:min-h-72">
              {presentation.videoUrl ? <video ref={poseVideo} key={presentation.key + ':video'} src={presentation.videoUrl} autoPlay={presentation.status === 'RUNNING'} muted loop controls playsInline className="max-h-[50vh] w-full object-contain" /> :
                presentation.imageUrl ? <img src={presentation.imageUrl} alt={presentation.name} className="max-h-[50vh] w-full object-contain" /> :
                <p className="px-4 text-center text-sm text-stone-400">Follow the instructor for this pose.</p>}
            </div>
            <div className="space-y-3 p-1"><h3 className="text-xl font-bold">{presentation.name}</h3>
              {presentation.cues && <p className="whitespace-pre-wrap text-sm text-stone-300">{presentation.cues}</p>}
              {presentation.audioUrl && <div><p className="mb-1 text-xs text-stone-400">Voice instruction</p><audio ref={poseAudio} key={presentation.key + ':audio'} src={presentation.audioUrl} controls autoPlay={presentation.status === 'RUNNING'} className="w-full" /></div>}
            </div>
          </div>
        </div>}
        <div className="grid gap-2 md:grid-cols-2" ref={remoteVideo} />
        <div ref={remoteAudio} className="hidden" />
        <div className="absolute bottom-3 right-3 w-24 overflow-hidden rounded-lg sm:w-40" ref={localVideo} />
        {waitingForVideo && !presentation && <p className="flex min-h-48 items-center justify-center px-4 text-center text-sm text-stone-300">{status === 'connecting' ? 'Connecting to the video room…' : 'Waiting for a camera or shared screen'}</p>}
        {status === 'connected' && (
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Meeting participants">
            {participants.map(participant => (
              <span key={participant.identity} className={`rounded-full border px-2 py-1 text-xs ${participant.isSpeaking ? 'border-emerald-400 text-emerald-300' : 'border-stone-700 text-stone-300'}`}>
                {participant.name || (participant.isLocal ? 'You' : 'Participant')}{participant.isLocal ? ' (You)' : ''} · {participant.isMicrophoneEnabled ? 'Mic on' : 'Mic off'}{participant.isScreenShareEnabled ? ' · Sharing screen' : ''}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
