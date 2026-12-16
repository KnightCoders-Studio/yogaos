'use client';
import { useCallback, useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';

export type LibraryCategory='VISUALS'|'VOICEOVERS'|'ELEMENTS'|'SUPPORTING_AUDIO';
export function MediaFolderNavigator({category,token,tenantId,canManage,onFolderChange,onChanged}:{category:LibraryCategory;token:string;tenantId:string|null;canManage:boolean;onFolderChange:(id:string|null)=>void;onChanged:()=>void}){
 const [folders,setFolders]=useState<any[]>([]);const [active,setActive]=useState<string|null>(null);const [items,setItems]=useState<any[]>([]);const [search,setSearch]=useState('');const [error,setError]=useState('');
 const client=useCallback(()=>{const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);return c},[token,tenantId]);
 const refresh=useCallback(async()=>{if(!tenantId)return;try{const c=client();const [f,r]=await Promise.all([c.getMediaFolders(category),category==='ELEMENTS'?c.getElementTemplates({limit:100,search:search||undefined}):c.getMediaAssets({limit:100,search:search||undefined,mediaType:category==='VISUALS'?undefined:'AUDIO'})]);setFolders(Array.isArray(f)?f:(f as any).data??[]);const data=(r as any).data??r;setItems((data.items??[]).filter((x:any)=>category!=='VISUALS'||['IMAGE','VIDEO'].includes(x.mediaType)))}catch(e:any){setError(e.message)}},[category,tenantId,search,client]);
 useEffect(()=>{setActive(null);onFolderChange(null)},[category]);
 useEffect(()=>{void refresh()},[refresh]);
 const choose=(id:string|null)=>{setActive(id);onFolderChange(id)};
 const create=async()=>{const name=window.prompt('Folder name');if(!name?.trim())return;try{await client().createMediaFolder({category,name:name.trim(),parentId:active});await refresh()}catch(e:any){setError(e.message)}};
 const rename=async()=>{const folder=folders.find(f=>f.id===active);if(!folder)return;const name=window.prompt('Rename folder',folder.name);if(!name?.trim())return;try{await client().updateMediaFolder(folder.id,{name:name.trim()});await refresh()}catch(e:any){setError(e.message)}};
 const moveFolder=async(id:string,parentId:string|null)=>{try{await client().updateMediaFolder(id,{parentId});await refresh()}catch(e:any){setError(e.message)}};
 const moveItem=async(item:any,folderId:string|null)=>{try{await client().moveMediaLibraryItem({kind:category==='ELEMENTS'?'element':'media',itemId:item.id,folderId,category});await refresh();onChanged()}catch(e:any){setError(e.message)}};
 const current=folders.find(f=>f.id===active);
 return <section className="rounded-xl border bg-white p-3 text-sm"><div className="flex flex-wrap items-center gap-2"><strong>Folders</strong><button disabled={!active} onClick={()=>choose(current?.parentId??null)} className="underline disabled:opacity-40">Up</button><span>{current?.name??'All'}</span>{canManage&&<><button className="ml-auto text-emerald-700 underline" onClick={create}>New folder</button><button disabled={!active} onClick={rename} className="underline disabled:opacity-40">Rename</button></>}</div>
 {error&&<p role="alert" className="text-rose-700">{error}</p>}<div className="mt-2 flex flex-wrap gap-2">{folders.filter(f=>f.parentId===active).map(f=><button key={f.id} onClick={()=>choose(f.id)} className="rounded bg-stone-100 px-2 py-1">📁 {f.name}</button>)}</div>
 {canManage&&current&&<label className="mt-2 block text-xs">Move folder to <select aria-label="Folder parent" className="ml-2 rounded border p-1" value={current.parentId??''} onChange={e=>moveFolder(current.id,e.target.value||null)}><option value="">Root</option>{folders.filter(f=>f.id!==current.id).map(f=><option value={f.id} key={f.id}>{f.name}</option>)}</select></label>}
 {canManage&&<details className="mt-2"><summary className="cursor-pointer">Organize items</summary><input aria-label="Search items to organize" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search" className="my-2 rounded border p-1"/><div className="max-h-48 overflow-auto">{items.map(item=><div key={item.id} className="flex items-center gap-2 border-b py-1"><span className="min-w-0 flex-1 truncate">{item.title}</span><select aria-label={`Folder for ${item.title}`} className="min-w-0 max-w-36 rounded border p-1" value={item.folderId??''} onChange={e=>moveItem(item,e.target.value||null)}><option value="">Root</option>{folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></div>)}</div></details>}
 </section>;
}
