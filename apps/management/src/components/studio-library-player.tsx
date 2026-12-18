'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {LoaderCircle} from 'lucide-react';
import {getApiClient} from '@yogaos/api-client';
import type {TimelineDocumentV2} from '@yogaos/timeline-engine';
import {loadStudioComposition} from '../lib/studio-library-composition';
import {useAuth} from '../context/auth-context';
import {UniversalTimelineEditor} from './universal-timeline-editor';
import {shouldClosePlayerOnEscape} from '../lib/studio-player-state';

type PlaybackSource =
  | { id: string; kind: 'SEQUENCE' | 'ASANA'; assigned?: never }
  | { assigned: { title: string; versionNumber: number; timeline: TimelineDocumentV2 }; id?: never; kind?: 'SEQUENCE' };

export function StudioLibraryPlayer({id,kind='SEQUENCE',assigned,onClose}:PlaybackSource & {onClose:()=>void}){
 const {token,activeTenantId}=useAuth();const [timeline,setTimeline]=useState<TimelineDocumentV2|null>(null);const [title,setTitle]=useState('');const [status,setStatus]=useState('');const [error,setError]=useState('');const [mounted,setMounted]=useState(false);const root=useRef<HTMLDivElement>(null);const previousFullscreen=useRef(false);const lastFullscreenExit=useRef(0);
 const close=()=>{if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});onClose()};
 useEffect(()=>{if(assigned)return;let cancelled=false;if(!token||!id){setError('Sign in to load this saved composition.');return}const c=getApiClient();c.setAuthToken(token);if(activeTenantId)c.setTenantId(activeTenantId);void (kind==='SEQUENCE'?c.getSequenceV2(id):c.getPracticeActivity(id)).then(r=>{if(cancelled)return;const loaded=loadStudioComposition(kind,r.data??r);setTimeline(loaded.timeline);setTitle(loaded.title);setStatus(loaded.status)}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:'The saved composition could not be loaded.')});return()=>{cancelled=true}},[id,kind,assigned,token,activeTenantId]);
 useEffect(()=>{setMounted(true);const previous=document.activeElement as HTMLElement;const overflow=document.body.style.overflow;document.body.style.overflow='hidden';const handleFullscreen=()=>{const active=Boolean(document.fullscreenElement);if(previousFullscreen.current&&!active)lastFullscreenExit.current=Date.now();previousFullscreen.current=active};document.addEventListener('fullscreenchange',handleFullscreen);return()=>{document.removeEventListener('fullscreenchange',handleFullscreen);document.body.style.overflow=overflow;previous?.focus()}},[]);
 useEffect(()=>{if(mounted)root.current?.focus()},[mounted]);
 if(!mounted)return null;
 return createPortal(<div ref={root} role="dialog" aria-modal="true" aria-label={`${kind==='SEQUENCE'?'Sequence':'Asana'} playback`} tabIndex={-1} className="fixed inset-0 z-[100] h-dvh w-screen overflow-hidden bg-neutral-950 text-white" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();if(document.fullscreenElement){lastFullscreenExit.current=Date.now();void document.exitFullscreen().catch(()=>{});return}if(!shouldClosePlayerOnEscape(false,lastFullscreenExit.current,Date.now()))return;close()}if(e.key==='Tab'){const controls=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')??[]);const first=controls[0],last=controls.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}}}>
 {assigned||timeline?<UniversalTimelineEditor initialTimeline={assigned?.timeline??timeline!} playbackOnly playbackTitle={assigned?.title??title} playbackStatus={assigned?`Assigned · v${assigned.versionNumber}`:status} playerRoot={root} onClosePlayback={close}/>:<div className="flex h-full flex-col items-center justify-center gap-4 text-center"><div role={error?'alert':'status'} className="flex flex-col items-center gap-3 text-white/75">{!error&&<LoaderCircle className="animate-spin text-emerald-300" size={28}/>}<span>{error||`Preparing ${kind==='SEQUENCE'?'sequence':'Asana'}…`}</span></div><button autoFocus type="button" className="rounded-lg border border-white/25 px-4 py-2 hover:bg-white/10" onClick={close}>Close</button></div>}
 </div>,document.body);
}
