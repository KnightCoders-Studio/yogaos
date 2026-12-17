'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {MoreHorizontal,FolderInput,Loader2} from 'lucide-react';
import {getApiClient} from '@yogaos/api-client';
import type {LibraryCategory} from '../../lib/media-library-folders';
import {mediaMenuPosition} from '../../lib/media-menu-position';

export function MediaItemFolderMenu({itemId,title,folderId,category,kind,token,tenantId,onMoved}:{itemId:string;title:string;folderId?:string|null;category:LibraryCategory;kind:'media'|'element';token:string;tenantId:string|null;onMoved:()=>void}){
 const [open,setOpen]=useState(false);const [folders,setFolders]=useState<any[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(false);
 const [position,setPosition]=useState<ReturnType<typeof mediaMenuPosition>|null>(null);
 const trigger=useRef<HTMLButtonElement>(null);const popup=useRef<HTMLDivElement>(null);const select=useRef<HTMLSelectElement>(null);
 const client=()=>{const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);return c};
 const close=()=>{setOpen(false);trigger.current?.focus()};
 useEffect(()=>{if(!open)return;let cancelled=false;setLoading(true);setError('');const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);void c.getMediaFolders(category).then(r=>{if(!cancelled)setFolders(Array.isArray(r)?r:(r as any).data??[])}).catch(err=>{if(!cancelled)setError(err.message??'Folders could not be loaded')}).finally(()=>{if(!cancelled)setLoading(false)});return()=>{cancelled=true}},[open,token,tenantId,category]);
 useLayoutEffect(()=>{
  if(!open)return;
  const update=()=>{const anchor=trigger.current?.getBoundingClientRect();if(anchor)setPosition(mediaMenuPosition(anchor,{width:window.innerWidth,height:window.innerHeight},popup.current?.offsetHeight??180))};
  update();const observer=new ResizeObserver(update);if(popup.current)observer.observe(popup.current);
  window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
  return()=>{observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true)};
 },[open]);
 useEffect(()=>{
  if(!open)return;
  popup.current?.focus();
  const outside=(e:PointerEvent)=>{if(!popup.current?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))setOpen(false)};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)};
 },[open]);
 return <span className="inline-flex shrink-0" onClick={e=>e.stopPropagation()}>
  <button ref={trigger} type="button" aria-label={`Actions for ${title}`} title="Asset actions" aria-haspopup="dialog" aria-expanded={open} disabled={busy} className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-500 transition hover:border-stone-300 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-40 ${open?'bg-stone-100 text-stone-900':'bg-white'}`} onClick={()=>{setPosition(null);setOpen(!open)}}><MoreHorizontal size={18}/></button>
  {open&&createPortal(<div ref={popup} role="dialog" aria-label={`Move ${title} to folder`} tabIndex={-1} style={{...position,position:'fixed',visibility:position?'visible':'hidden'}} className="z-[120] overflow-y-auto rounded-xl border border-stone-200 bg-white p-3 text-left font-normal text-stone-800 shadow-xl shadow-stone-900/15 outline-none" onClick={e=>e.stopPropagation()} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node)&&e.relatedTarget!==trigger.current)setOpen(false)}} onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();if(!e.shiftKey&&document.activeElement!==select.current&&!loading&&!busy)select.current?.focus();else close()}}}>
   <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><FolderInput size={16} className="shrink-0 text-stone-500"/>Move to Folder{(busy||loading)&&<Loader2 size={14} className="ml-auto animate-spin text-emerald-700"/>}</div>
   <label className="block text-xs font-medium text-stone-500">Destination folder
    <select ref={select} aria-label={`Folder for ${title}`} disabled={busy||loading} className="mt-1.5 block h-9 w-full min-w-0 rounded-lg border border-stone-200 bg-stone-50 px-2 text-sm font-normal text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-50" value={folderId??''} onChange={async e=>{setBusy(true);setError('');try{await client().moveMediaLibraryItem({kind,itemId,category,folderId:e.target.value||null});close();onMoved()}catch(err:any){setError(err.message??'Unable to move asset')}finally{setBusy(false)}}}>
     <option value="">Unfiled</option>{folderId&&!folders.some(f=>f.id===folderId)&&<option value={folderId}>Current folder</option>}{folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
   </label>
   {error&&<p role="alert" className="mt-2 break-words text-xs leading-relaxed text-rose-700">{error}</p>}
  </div>,document.body)}
 </span>;
}
