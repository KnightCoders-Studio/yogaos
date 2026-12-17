'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,ChevronRight,MoreHorizontal,FolderPlus,Pencil,FolderInput,Folder} from 'lucide-react';
import {getApiClient} from '@yogaos/api-client';
import {folderBreadcrumb,type LibraryCategory} from '../../lib/media-library-folders';
export type {LibraryCategory} from '../../lib/media-library-folders';

export function MediaFolderNavigator({category,token,tenantId,canManage,onFolderChange,onChanged,onUnfiled}:{category:LibraryCategory;token:string;tenantId:string|null;canManage:boolean;onFolderChange:(id:string|null)=>void;onChanged:()=>void;onUnfiled?:()=>void}){
 const [folders,setFolders]=useState<any[]>([]);const [active,setActive]=useState<string|null>(null);const [error,setError]=useState('');
 const client=useCallback(()=>{const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);return c},[token,tenantId]);
 const refresh=useCallback(async()=>{if(!tenantId)return;try{const r=await client().getMediaFolders(category);setFolders(Array.isArray(r)?r:(r as any).data??[]);setError('')}catch(e:any){setError(e.message)}},[category,tenantId,client]);
 useEffect(()=>{setActive(null);setFolders([]);onFolderChange(null)},[category,tenantId]);
 useEffect(()=>{void refresh()},[refresh]);
 const choose=(id:string|null)=>{setActive(id);onFolderChange(id)};
 const create=async()=>{const name=window.prompt('Folder name');if(!name?.trim())return;try{const r=await client().createMediaFolder({category,name:name.trim(),parentId:active});const folder=r.data??r;await refresh();choose(folder.id);onChanged()}catch(e:any){setError(e.message)}};
 const current=folders.find(f=>f.id===active);
 const rename=async()=>{if(!current)return;const name=window.prompt('Rename folder',current.name);if(!name?.trim())return;try{await client().updateMediaFolder(current.id,{name:name.trim()});await refresh()}catch(e:any){setError(e.message)}};
 const menuRef=useRef<HTMLDivElement>(null);const triggerRef=useRef<HTMLButtonElement>(null);
 const [menuOpen,setMenuOpen]=useState(false);const [showMove,setShowMove]=useState(false);
 const closeMenu=()=>{setMenuOpen(false);setShowMove(false)};
 useEffect(()=>{if(!menuOpen)return;const outside=(e:PointerEvent)=>{if(!menuRef.current?.contains(e.target as Node)){setMenuOpen(false);setShowMove(false)}};document.addEventListener('pointerdown',outside);menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();return()=>document.removeEventListener('pointerdown',outside)},[menuOpen]);
 const children=folders.filter(f=>(f.parentId??null)===active);
 const control='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-30';
 const itemClass='flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 focus:bg-emerald-50 focus:text-emerald-900 focus:outline-none';
 return <section className="rounded-xl border border-stone-200 bg-white text-sm">
 <div className="flex h-12 min-w-0 items-center gap-2 px-3">
  <button type="button" aria-label="Back to parent folder" title="Back" disabled={!active} className={control} onClick={()=>choose(current?.parentId??null)}><ArrowLeft size={17}/></button>
  <div className="mx-1 h-4 w-px shrink-0 bg-stone-200" aria-hidden="true"/>
  <nav aria-label="Media folder breadcrumb" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-xs">
   <button type="button" className="shrink-0 rounded px-1.5 py-1 text-stone-500 hover:bg-stone-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" onClick={()=>choose(null)}>All Folders</button>
   {folderBreadcrumb(folders,active).map(f=><span key={f.id} className="flex min-w-0 items-center gap-1"><ChevronRight size={12} className="shrink-0 text-stone-300"/><button type="button" title={f.name} aria-current={f.id===active?'page':undefined} onClick={()=>choose(f.id)} className={`truncate rounded px-1.5 py-1 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${f.id===active?'font-semibold text-stone-900':'text-stone-500'}`}>{f.name}</button></span>)}
  </nav>
  {canManage&&<div ref={menuRef} className="relative shrink-0" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))closeMenu()}} onKeyDown={e=>{
   if(e.key==='Escape'){e.preventDefault();closeMenu();triggerRef.current?.focus()}
   if(e.target instanceof HTMLSelectElement)return;
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!menuOpen){setMenuOpen(true);return}const items=Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')??[]);const index=items.indexOf(document.activeElement as HTMLButtonElement);items[(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()}
  }}>
   <button ref={triggerRef} type="button" aria-label="Folder actions" title="Folder actions" aria-haspopup="menu" aria-expanded={menuOpen} className={`${control} ${menuOpen?'bg-stone-100 text-stone-900':''}`} onClick={()=>{setMenuOpen(!menuOpen);setShowMove(false)}}><MoreHorizontal size={19}/></button>
   {menuOpen&&<div role="menu" aria-label="Folder actions" className="absolute right-0 top-full z-50 mt-1 w-60 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg shadow-stone-900/10">
    <button type="button" role="menuitem" className={itemClass} onClick={()=>{closeMenu();void create()}}><FolderPlus size={16} className="text-stone-400"/>Create Folder</button>
    {current&&<><button type="button" role="menuitem" className={itemClass} onClick={()=>{closeMenu();void rename()}}><Pencil size={15} className="text-stone-400"/>Rename Folder</button>
    <div role="separator" className="my-1 border-t border-stone-100"/>
    <button type="button" role="menuitem" aria-expanded={showMove} className={itemClass} onClick={()=>setShowMove(!showMove)}><FolderInput size={16} className="text-stone-400"/>Move to Folder<ChevronRight size={13} className="ml-auto text-stone-400"/></button>
    {showMove&&<label className="block px-3 pb-2 pt-1 text-xs text-stone-500">Destination<select autoFocus aria-label="Folder parent" className="mt-2 w-full rounded-lg border border-stone-200 bg-stone-50 p-2 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600" value={current.parentId??''} onChange={async e=>{try{await client().updateMediaFolder(current.id,{parentId:e.target.value||null});await refresh();closeMenu();triggerRef.current?.focus()}catch(err:any){setError(err.message)}}}><option value="">All Folders</option>{folders.filter(f=>f.id!==active&&!folderBreadcrumb(folders,f.id).some(ancestor=>ancestor.id===active)).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
    </>}
   </div>}
  </div>}
 </div>
 {error&&<p role="alert" className="border-t border-stone-100 px-4 py-2 text-xs text-rose-700">{error}</p>}
 {(children.length>0||(!active&&onUnfiled))&&<div className="flex flex-wrap gap-2 border-t border-stone-100 p-3">{children.map(f=><button key={f.id} onClick={()=>choose(f.id)} className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-left text-xs font-medium text-stone-700 transition hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><Folder size={16} className="text-emerald-700"/>{f.name}</button>)}{!active&&onUnfiled&&<button className="rounded-lg border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" onClick={()=>{setActive(null);onFolderChange(null);onUnfiled()}}>Unfiled assets</button>}</div>}
 </section>;
}
