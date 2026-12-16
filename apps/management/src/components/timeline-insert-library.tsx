'use client';
import { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type { TimelineTrack } from '@yogaos/timeline-engine';

type Category='ELEMENTS'|'VISUALS'|'VOICEOVERS';
const categories:Category[]=['ELEMENTS','VISUALS','VOICEOVERS'];
export function TimelineInsertLibrary({assets,templates,activities,allowAsanaImports,token,tenantId,onAsset,onTemplate,onActivity,onError,onMoved}:{
 assets:any[];templates:any[];activities:any[];allowAsanaImports:boolean;token:string|null;tenantId:string|null;
 onAsset:(asset:any,track:TimelineTrack)=>void;onTemplate:(template:any)=>void;onActivity:(activity:any)=>void;onError:(message:string)=>void;onMoved:()=>void;
}){
 const [tab,setTab]=useState<Category>('ELEMENTS');const [filter,setFilter]=useState('');const [folders,setFolders]=useState<any[]>([]);const [folderId,setFolderId]=useState<string|null>(null);const [preview,setPreview]=useState<string|null>(null);
 const client=()=>{const c=getApiClient();if(token)c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);return c};
 const refresh=()=>{if(!token||!tenantId)return;client().getMediaFolders(tab).then((r:any)=>setFolders(Array.isArray(r)?r:r.data??[])).catch(e=>onError(e.message||'Folders could not load'))};
 useEffect(()=>{setFolderId(null);setPreview(null);refresh()},[tab,token,tenantId]);
 const visible=useMemo(()=>{
   const q=filter.toLowerCase();const source=tab==='ELEMENTS'?templates:assets.filter(a=>tab==='VISUALS'?['IMAGE','VIDEO'].includes(a.mediaType):a.mediaType==='AUDIO'&&(a.sourceKind==='TTS_GENERATED'||a.ttsConfig||a.folderId));
   return source.filter(x=>(!folderId?true:x.folderId===folderId)&&x.title.toLowerCase().includes(q));
 },[tab,templates,assets,filter,folderId]);
 const current=folders.find(f=>f.id===folderId);
 const saveFolder=async()=>{const name=window.prompt('Folder name');if(!name?.trim())return;try{await client().createMediaFolder({category:tab,name:name.trim(),parentId:folderId});refresh()}catch(e:any){onError(e.message)}};
 const rename=async()=>{if(!current)return;const name=window.prompt('Rename folder',current.name);if(!name?.trim())return;try{await client().updateMediaFolder(current.id,{name:name.trim()});refresh()}catch(e:any){onError(e.message)}};
 return <aside className="rounded-xl border bg-white p-3 text-sm"><div className="flex items-center justify-between"><h2 className="font-semibold">Library</h2><a href="/media-library" className="text-xs text-emerald-700 underline">Manage media</a></div>
 <div className="mt-2 flex gap-1" role="tablist">{categories.map(c=><button role="tab" aria-selected={tab===c} key={c} onClick={()=>setTab(c)} className={`rounded px-2 py-1 text-xs ${tab===c?'bg-emerald-700 text-white':'bg-stone-100'}`}>{c==='ELEMENTS'?'Elements':c==='VISUALS'?'Visuals':'Voiceovers'}</button>)}</div>
 <input aria-label="Search library" className="my-2 w-full rounded border p-2 text-sm" placeholder={`Search ${tab.toLowerCase()}`} value={filter} onChange={e=>setFilter(e.target.value)}/>
 <div className="flex flex-wrap items-center gap-2 text-xs"><button onClick={()=>setFolderId(current?.parentId??null)} disabled={!folderId} className="underline disabled:opacity-40">← Up</button><span className="truncate">{current?.name??'All folders'}</span><button onClick={saveFolder} className="ml-auto underline">+ Folder</button>{current&&<button onClick={rename} className="underline">Rename</button>}</div>
 <div className="my-2 max-h-28 overflow-auto">{folders.filter(f=>f.parentId===folderId).map(f=><button key={f.id} className="block w-full rounded p-1 text-left hover:bg-emerald-50" onClick={()=>setFolderId(f.id)}>📁 {f.name}</button>)}</div>
 <div className="max-h-[40vh] overflow-auto">{visible.map(x=><div key={x.id} draggable onDragStart={e=>e.dataTransfer.setData('application/yogaos',JSON.stringify({kind:tab==='ELEMENTS'?'template':'asset',id:x.id}))} className="my-1 cursor-grab rounded border p-2"><div className="font-medium">{x.title}</div><small>{tab==='ELEMENTS'?x.elementType:x.mediaType}</small><div className="flex gap-2 text-xs text-emerald-700"><button onClick={()=>tab==='ELEMENTS'?onTemplate(x):onAsset(x,tab==='VISUALS'?'visuals':'voiceover')}>Insert</button>{tab!=='ELEMENTS'&&<button onClick={()=>setPreview(preview===x.id?null:x.id)}>Preview</button>}{tenantId&&<select aria-label={'Folder for '+x.title} className='min-w-0 max-w-24 rounded border text-stone-700' value={x.folderId??''} onChange={async e=>{try{await client().moveMediaLibraryItem({kind:tab==='ELEMENTS'?'element':'media',itemId:x.id,folderId:e.target.value||null,category:tab});refresh();onMoved()}catch(error:any){onError(error.message)}}}><option value=''>Root</option>{folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>}</div>{preview===x.id&&(x.mediaType==='IMAGE'?<img src={x.url} alt={x.title} className="mt-2 max-h-40 w-full object-contain"/>:x.mediaType==='VIDEO'?<video src={x.url} controls className="mt-2 w-full"/>:<audio src={x.url} controls className="mt-2 w-full"/>)}</div>)}</div>
 {allowAsanaImports&&tab==='ELEMENTS'&&<div className="mt-3 border-t pt-2"><strong>Asana timelines</strong>{activities.filter(a=>a.asanaId&&a.title.toLowerCase().includes(filter.toLowerCase())).map(a=><button key={a.id} className="block w-full p-1 text-left text-emerald-700" onClick={()=>onActivity(a)}>+ {a.title}</button>)}</div>}</aside>;
}
