'use client';
import { Loader, Toast } from '@yogaos/ui';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import Link from 'next/link';
import {ArrowLeft,Check,ChevronDown,MoreHorizontal,Pencil,Undo2,Redo2,RotateCcw,Save,Copy,Bookmark,Upload,SlidersHorizontal,X} from 'lucide-react';
import {useRouter} from 'next/navigation';
import {getApiClient} from '@yogaos/api-client';
import {useAuth} from '../context/auth-context';
import {UniversalTimelineEditor} from './universal-timeline-editor';
import {normalizeTimeline,type TimelineDocumentV2} from '@yogaos/timeline-engine';
import {DEFAULT_SEQUENCE_PRESETS,loadUniversalSequenceSettings,saveUniversalSequenceSettings,type SequenceStudioSettings,type UniversalPresetId,type UniversalSequenceSettingsStore} from '../lib/sequence-universal-settings';

const blank:TimelineDocumentV2={schemaVersion:2,groups:[],items:[],totalDurationMs:0};
type SaveAsKind='SEQUENCE'|'ASANA';
type SettingsTab='canvas'|'timeline'|'audio'|'live';
const EMOJI_PRESETS=['🧘','🪷','🌿','☀️','🌙','🔥','💨','✨','🕉️','📿','🌸','🌊'];
const toolbarButton='inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:pointer-events-none disabled:opacity-35 dark:text-stone-200 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer';
const menuItem='flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 focus:bg-emerald-50 focus:text-emerald-900 focus:outline-none disabled:opacity-40 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer';
function ToolbarMenu({label,open,onOpenChange,align='left',children}:{label:React.ReactNode;open:boolean;onOpenChange:(open:boolean)=>void;align?:'left'|'right';children:React.ReactNode}){
 const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(open)root.current?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus()},[open]);
 return <div ref={root} className="relative shrink-0" data-editor-menu onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))onOpenChange(false)}} onKeyDown={e=>{
  if(e.key==='Escape'){e.preventDefault();onOpenChange(false);trigger.current?.focus()}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();if(!open){onOpenChange(true);return}const items=Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')??[]);const index=items.indexOf(document.activeElement as HTMLButtonElement);const next=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next]?.focus()}
 }}><button ref={trigger} type="button" aria-label={typeof label==='string'?label:undefined} aria-haspopup="menu" aria-expanded={open} className={`${toolbarButton} ${open?'bg-stone-100 text-stone-950 dark:bg-stone-800':''}`} onClick={()=>onOpenChange(!open)}>{label}</button>{open&&<div role="menu" className={`animate-popover-enter absolute ${align==='right'?'right-0':'left-0'} top-full z-[60] mt-1 w-60 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl shadow-stone-900/10 dark:border-stone-700 dark:bg-stone-900`} onClick={e=>{if((e.target as HTMLElement).closest('[role^="menuitem"]')){onOpenChange(false);trigger.current?.focus()}}}>{children}</div>}</div>
}
export function SequenceV2Editor({id,initialFolderId}:{id:string;initialFolderId?:string}){
 const{token,activeTenantId}=useAuth();const router=useRouter();
 const[historyState,setHistoryState]=useState({canUndo:false,canRedo:false});
 const[title,setTitle]=useState('Untitled sequence');const[description,setDescription]=useState('');const[emojiLogo,setEmojiLogo]=useState('');const[timeline,setTimeline]=useState(blank);const[folderId,setFolderId]=useState(initialFolderId??'');const[folders,setFolders]=useState<any[]>([]);const[asanaFolders,setAsanaFolders]=useState<any[]>([]);const[loading,setLoading]=useState(id!=='new');const[error,setError]=useState('');const[saving,setSaving]=useState(false);const[dirty,setDirty]=useState(false);const[saveAs,setSaveAs]=useState<SaveAsKind|null>(null);const[saveTitle,setSaveTitle]=useState('');const[saveDescription,setSaveDescription]=useState('');const[saveFolder,setSaveFolder]=useState('');const[saveEmoji,setSaveEmoji]=useState('');const[status,setStatus]=useState('All changes saved');const[editMetaOpen,setEditMetaOpen]=useState(false);const[editTitle,setEditTitle]=useState('');const[editDescription,setEditDescription]=useState('');const[editEmoji,setEditEmoji]=useState('');const[publishOpen,setPublishOpen]=useState(false);const[publishFolderId,setPublishFolderId]=useState('');const[settingsOpen,setSettingsOpen]=useState(false);const[settingsTab,setSettingsTab]=useState<SettingsTab>('canvas');const[universalStore,setUniversalStore]=useState<UniversalSequenceSettingsStore>(()=>loadUniversalSequenceSettings());const[draftStore,setDraftStore]=useState<UniversalSequenceSettingsStore>(()=>loadUniversalSequenceSettings());const[docMenu,setDocMenu]=useState(false);const[windowMenu,setWindowMenu]=useState(false);const[panelState,setPanelState]=useState({libraryOpen:true,previewOpen:true,inspectorOpen:true});const savedTimeline=useRef(JSON.stringify(blank));
 const activeSettings=universalStore.presets[universalStore.activePresetId];
 const draftPreset=draftStore.presets[draftStore.activePresetId];
 const onChange=useCallback((t:TimelineDocumentV2)=>{setTimeline(t);if(JSON.stringify(t)!==savedTimeline.current){setDirty(true);setStatus('Unsaved changes')}},[]);
 const client=useCallback(()=>{const c=getApiClient();if(token)c.setAuthToken(token);if(activeTenantId)c.setTenantId(activeTenantId);return c},[token,activeTenantId]);
 useEffect(()=>{if(typeof window!=='undefined'&&id!=='new'){setEmojiLogo(localStorage.getItem(`yogaos_seq_emoji_${id}`)??'')}},[id]);
 useEffect(()=>{const loaded=loadUniversalSequenceSettings();setUniversalStore(loaded);setDraftStore(loaded)},[]);
 useEffect(()=>{if(!token)return;const c=client();void Promise.all([c.getStudioFolders('SEQUENCE'),c.getStudioFolders('ASANA')]).then(([s,a]:any[])=>{setFolders(s?.data??s??[]);setAsanaFolders(a?.data??a??[])}).catch(()=>{});},[token,client]);
 useEffect(()=>{if(id==='new'||!token)return;client().getSequenceV2(id).then((r:any)=>{const s=r.data;setTitle(s.title);setDescription(s.description??'');setFolderId(s.folderId??'');const next=normalizeTimeline(s.timelineDraft??blank);savedTimeline.current=JSON.stringify(next);setTimeline(next);setDirty(false);setStatus('All changes saved')}).catch((e:any)=>setError(e.message)).finally(()=>setLoading(false))},[id,token,client]);
 useEffect(()=>{const f=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='Unsaved sequence'}};window.addEventListener('beforeunload',f);return()=>window.removeEventListener('beforeunload',f)},[dirty]);
 useEffect(()=>{const refresh=()=>{const w=(window as any).__yogaWorkspace;if(w)setPanelState(w.getLayout())};window.addEventListener('yoga-workspace-ready',refresh);const outside=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('[data-editor-menu]')){setDocMenu(false);setWindowMenu(false)}};document.addEventListener('pointerdown',outside);refresh();return()=>{window.removeEventListener('yoga-workspace-ready',refresh);document.removeEventListener('pointerdown',outside)}},[]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)});
 const persistEmoji=(targetId:string,emoji:string)=>{if(typeof window==='undefined')return;if(emoji)localStorage.setItem(`yogaos_seq_emoji_${targetId}`,emoji);else localStorage.removeItem(`yogaos_seq_emoji_${targetId}`)};
 const save=async(override?:{title?:string;description?:string;folderId?:string;emoji?:string})=>{
  const nextTitle=(override?.title??title).trim();const nextDesc=override?.description??description;const nextFolder=override?.folderId??folderId;const nextEmoji=override?.emoji??emojiLogo;
  if(!nextFolder){setError('Choose a location folder via Save as before saving.');return null}
  if(nextTitle.length<2){setError('Sequence name must be at least two characters.');return null}
  setSaving(true);setError('');setStatus('Saving…');
  try{
   const body={title:nextTitle,description:nextDesc||null,folderId:nextFolder,timeline:normalizeTimeline(timeline)};
   const r=id==='new'?await client().createSequenceV2(body):await client().updateSequenceV2(id,body);
   const savedId=r.data?.id??id;const refreshed=await client().getSequenceV2(savedId);const persisted=refreshed.data;
   savedTimeline.current=JSON.stringify(normalizeTimeline(persisted.timelineDraft??body.timeline));
   setTitle(persisted.title);setDescription(persisted.description??'');setFolderId(persisted.folderId??nextFolder);setEmojiLogo(nextEmoji);persistEmoji(savedId,nextEmoji);
   setTimeline(normalizeTimeline(persisted.timelineDraft??body.timeline));setDirty(false);setStatus('Saved');
   if(id==='new')router.replace(`/sequences-v2/${savedId}`);
   return savedId;
  }catch(e:any){setError(e.message);setStatus('Save failed');return null}finally{setSaving(false)}
 };
 useEffect(()=>{
  if(!activeSettings.autoSaveSeconds||!dirty||saving||!folderId||id==='new')return;
  const timer=window.setTimeout(()=>{void save()},activeSettings.autoSaveSeconds*1000);
  return()=>window.clearTimeout(timer);
 },[activeSettings.autoSaveSeconds,dirty,saving,folderId,id]);
 const openUniversalSettings=()=>{
  setDocMenu(false);setError('');
  setDraftStore(loadUniversalSequenceSettings());
  setSettingsTab('canvas');
  setSettingsOpen(true);
 };
 const updateDraftPreset=(patch:Partial<SequenceStudioSettings>)=>{
  setDraftStore(prev=>({
   ...prev,
   presets:{
    ...prev.presets,
    [prev.activePresetId]:{...prev.presets[prev.activePresetId],...patch},
   },
  }));
 };
 const resetActivePreset=()=>{
  setDraftStore(prev=>({
   ...prev,
   presets:{
    ...prev.presets,
    [prev.activePresetId]:{...DEFAULT_SEQUENCE_PRESETS[prev.activePresetId]},
   },
  }));
 };
 const saveUniversalSettings=(e:React.FormEvent)=>{
  e.preventDefault();
  saveUniversalSequenceSettings(draftStore);
  setUniversalStore(draftStore);
  setSettingsOpen(false);
  setStatus('Universal settings saved');
 };
 const openPublishModal=()=>{
  setDocMenu(false);setError('');
  setPublishFolderId(folderId||folders.find(f=>f.kind==='SEQUENCE')?.id||'');
  setPublishOpen(true);
 };
 const confirmPublish=async(e:React.FormEvent)=>{
  e.preventDefault();
  const savedId=await save({folderId:publishFolderId});
  if(!savedId)return;
  if(timeline.totalDurationMs<=0){setError('Add a timed item to the timeline before publishing.');return}
  setSaving(true);
  try{await client().publishSequenceV2(savedId);setStatus('Published');setPublishOpen(false);router.refresh()}
  catch(err:any){setError(err?.message||'Failed to publish sequence.')}
  finally{setSaving(false)}
 };
 const openEditMeta=()=>{
  setDocMenu(false);setError('');
  setEditTitle(title);setEditDescription(description);setEditEmoji(emojiLogo);
  setEditMetaOpen(true);
 };
 const submitEditMeta=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(editTitle.trim().length<2){setError('Sequence name must be at least two characters.');return}
  if(folderId){
   const savedId=await save({title:editTitle,description:editDescription,emoji:editEmoji});
   if(savedId)setEditMetaOpen(false);
  }else{
   setTitle(editTitle.trim());setDescription(editDescription);setEmojiLogo(editEmoji);
   setDirty(true);setStatus('Unsaved changes');setEditMetaOpen(false);
  }
 };
 const showSaveAs=(kind:SaveAsKind)=>{setDocMenu(false);setError('');setSaveAs(kind);setSaveTitle(`${title}${kind==='SEQUENCE'?' (Copy)':''}`);setSaveDescription(description);setSaveFolder(kind==='SEQUENCE'?(folderId||folders[0]?.id||''):(asanaFolders[0]?.id??''));setSaveEmoji(emojiLogo)};
 const saveAsNow=async(e:React.FormEvent)=>{e.preventDefault();if(!saveFolder){setError(`Choose a ${saveAs==='ASANA'?'Asana':'Sequence'} folder.`);return}if(saveTitle.trim().length<2){setError('Name must be at least two characters.');return}const savedTimeline=normalizeTimeline(timeline);if(saveAs==='ASANA'&&savedTimeline.totalDurationMs<=0){setError('Add a timed item before saving an Asana.');return}setSaving(true);setError('');try{if(saveAs==='SEQUENCE'){const r=await client().createSequenceV2({title:saveTitle.trim(),description:saveDescription||null,folderId:saveFolder,timeline:savedTimeline});persistEmoji(r.data.id,saveEmoji);setSaveAs(null);router.push(`/sequences-v2/${r.data.id}`)}else{await client().createPracticeActivity({title:saveTitle.trim(),description:saveDescription||null,category:'CUSTOM',tags:[],folderId:saveFolder,timeline:savedTimeline});setSaveAs(null);setStatus('Asana saved')} }catch(e:any){setError(e.message)}finally{setSaving(false)}};
 if(loading)return <Loader label="Loading sequence…" page />;
 return <div className="min-h-[calc(100vh-58px)] w-full bg-stone-100 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
  <header aria-label="Sequence editor toolbar" className="sticky top-[57px] z-30 flex min-h-12 w-full min-w-0 flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-3 py-1.5 shadow-2xs dark:border-stone-800 dark:bg-stone-900 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:flex-nowrap">
   {/* Left Side: Back Arrow + Inline-Editable Sequence Title */}
   <div className="flex min-w-0 items-center gap-1.5">
    <Link href="/sequences-v2" aria-label="Back to sequences" title="Back to sequences" className={toolbarButton}><ArrowLeft size={16}/></Link>
    <div className="mx-0.5 h-5 w-px shrink-0 bg-stone-200 dark:bg-stone-700" aria-hidden="true"/>
    {emojiLogo&&<button type="button" onClick={openEditMeta} title="Edit sequence details" aria-label="Sequence emoji logo" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base leading-none hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer">{emojiLogo}</button>}
    <input
     type="text"
     aria-label="Sequence title"
     value={title}
     onChange={e=>{setTitle(e.target.value);setDirty(true);setStatus('Unsaved changes')}}
     onKeyDown={e=>{if(e.key==='Enter'){e.currentTarget.blur();if(folderId)void save()}}}
     placeholder="Untitled sequence"
     className="h-8 min-w-[120px] max-w-[220px] truncate rounded-lg border border-transparent bg-transparent px-2 text-sm font-semibold text-stone-900 transition-colors hover:border-stone-200 hover:bg-stone-50 focus:border-emerald-600 focus:bg-white focus:outline-none dark:text-stone-100 dark:hover:border-stone-700 dark:hover:bg-stone-800/60 dark:focus:bg-stone-950"
    />
    <button type="button" onClick={openEditMeta} title="Edit logo, name & description" aria-label="Edit sequence details" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 cursor-pointer"><Pencil size={14}/></button>
   </div>
   {/* Center: Undo, Redo */}
   <div className="flex shrink-0 items-center justify-center gap-1">
    <button type="button" aria-label="Undo" title="Undo" disabled={!historyState.canUndo} className={toolbarButton} onClick={()=>window.dispatchEvent(new Event('yoga-editor-undo'))}><Undo2 size={16}/></button>
    <button type="button" aria-label="Redo" title="Redo" disabled={!historyState.canRedo} className={toolbarButton} onClick={()=>window.dispatchEvent(new Event('yoga-editor-redo'))}><Redo2 size={16}/></button>
   </div>
   {/* Right Side: save state, panels, more options, publish, save */}
   <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:ml-0">
    <span role="status" className={`hidden items-center gap-1.5 whitespace-nowrap pr-1 text-[11px] lg:inline-flex ${dirty?'text-amber-700 dark:text-amber-400':'text-stone-500 dark:text-stone-400'}`}><span className={`h-1.5 w-1.5 rounded-full ${dirty?'bg-amber-500':'bg-emerald-500'}`}/>{status}</span>
    <ToolbarMenu align="right" label={<>Panels<ChevronDown size={12}/></>} open={windowMenu} onOpenChange={open=>{setWindowMenu(open);if(open)setDocMenu(false)}}>
     {([['libraryOpen','Library'],['previewOpen','Preview'],['inspectorOpen','Edit panel']] as const).map(([key,label])=><button key={key} role="menuitemcheckbox" aria-checked={panelState[key]} className={menuItem} onClick={()=>{(window as any).__yogaWorkspace?.toggle(key);setTimeout(()=>setPanelState((window as any).__yogaWorkspace?.getLayout()??panelState),10)}}><Check size={15} className={panelState[key]?'text-emerald-700':'invisible'}/>{label}</button>)}
     <div role="separator" className="my-1 border-t border-stone-100 dark:border-stone-800"/>
     <button role="menuitem" className={menuItem} onClick={()=>{(window as any).__yogaWorkspace?.reset();setPanelState({libraryOpen:true,previewOpen:true,inspectorOpen:true})}}><RotateCcw size={15}/>Reset panel sizes</button>
    </ToolbarMenu>
    <ToolbarMenu align="right" label={<><MoreHorizontal size={18}/><span className="sr-only">Sequence menu</span></>} open={docMenu} onOpenChange={open=>{setDocMenu(open);if(open)setWindowMenu(false)}}>
     <button role="menuitem" className={menuItem} disabled={saving} onClick={()=>{setDocMenu(false);void save()}}><Save size={15}/>Save</button>
     <div role="separator" className="my-1 border-t border-stone-100 dark:border-stone-800"/>
     <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">Save as</p>
     <button role="menuitem" className={menuItem} onClick={()=>showSaveAs('ASANA')}><Bookmark size={15}/>Asana</button>
     <button role="menuitem" className={menuItem} onClick={()=>showSaveAs('SEQUENCE')}><Copy size={15}/>Sequence</button>
     <div role="separator" className="my-1 border-t border-stone-100 dark:border-stone-800"/>
     <button role="menuitem" className={menuItem} onClick={openPublishModal}><Upload size={15}/>Publish</button>
     <button role="menuitem" className={menuItem} onClick={openUniversalSettings}><SlidersHorizontal size={15}/>Sequence Settings</button>
    </ToolbarMenu>
    <button type="button" disabled={saving} onClick={openPublishModal} title="Make it ready to use in batches" className="hidden h-8 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-700 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-600 dark:text-emerald-300 dark:hover:bg-emerald-950 sm:inline-flex cursor-pointer"><Upload size={14}/>Publish</button>
    <button type="button" disabled={saving} onClick={()=>void save()} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"><Save size={14}/>{saving?'Saving…':'Save'}</button>
   </div>
  </header>
  {error&&<Toast variant="error">{error}</Toast>}
  <div className="p-1.5 sm:p-2"><UniversalTimelineEditor initialTimeline={timeline} onChange={onChange} onHistoryAvailabilityChange={setHistoryState} universalSettings={activeSettings}/></div>

  {/* Edit Sequence Details Modal (Emoji Logo, Name, Description — stays in current folder) */}
  {editMetaOpen&&typeof document!=='undefined'&&createPortal(
   <div role="dialog" aria-modal="true" aria-label="Edit Sequence Details" className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-stone-950/45 px-4 pt-16 pb-8 backdrop-blur-xs sm:pt-20" onClick={e=>{if(e.target===e.currentTarget)setEditMetaOpen(false)}}>
    <form onSubmit={submitEditMeta} className="w-full max-w-md space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
     <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3 dark:border-stone-800">
      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Edit Sequence Details</h2>
      <button type="button" onClick={()=>setEditMetaOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"><X size={16}/></button>
     </div>
     <div>
      <span className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Emoji Logo</span>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
       {EMOJI_PRESETS.map(em=>(
        <button key={em} type="button" onClick={()=>setEditEmoji(editEmoji===em?'':em)} className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-base transition-all cursor-pointer ${editEmoji===em?'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30 dark:bg-emerald-950':'border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800'}`}>{em}</button>
       ))}
       {editEmoji&&<button type="button" onClick={()=>setEditEmoji('')} className="rounded-lg border border-stone-200 px-2 text-xs text-stone-500 hover:bg-stone-100 dark:border-stone-700 cursor-pointer">Clear</button>}
      </div>
     </div>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Sequence Name
      <input autoFocus required minLength={2} value={editTitle} onChange={e=>setEditTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"/>
     </label>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Description
      <textarea rows={3} value={editDescription} onChange={e=>setEditDescription(e.target.value)} placeholder="What is this sequence for?" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"/>
     </label>
     {error&&<Toast variant="error">{error}</Toast>}
     <div className="flex justify-end gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
      <button type="button" onClick={()=>setEditMetaOpen(false)} className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 cursor-pointer">Cancel</button>
      <button type="submit" disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer">{saving?'Saving…':'Save Changes'}</button>
     </div>
    </form>
   </div>,
   document.body
  )}

  {/* Universal Sequence Settings Modal (with 3 Editable Presets) */}
  {settingsOpen&&typeof document!=='undefined'&&createPortal(
   <div role="dialog" aria-modal="true" aria-label="Universal Sequence Settings" className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-stone-950/45 px-4 pt-16 pb-8 backdrop-blur-xs sm:pt-20" onClick={e=>{if(e.target===e.currentTarget)setSettingsOpen(false)}}>
    <form onSubmit={saveUniversalSettings} className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-stone-900">
     <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-5 py-3.5 dark:border-stone-800">
      <div>
       <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Universal Sequence Settings</h2>
       <p className="text-xs text-stone-500 dark:text-stone-400">Applies across Sequence Studio. Switch presets in one click or customize & save.</p>
      </div>
      <button type="button" onClick={()=>setSettingsOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"><X size={16}/></button>
     </div>

     {/* Preset Switcher Bar */}
     <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/70 px-5 py-3 dark:border-stone-800 dark:bg-stone-950/40">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Settings presets">
       {(['studio-class','mobile-reels','guided-calm'] as UniversalPresetId[]).map(pid=>{
        const active=draftStore.activePresetId===pid;
        const p=draftStore.presets[pid];
        return <button key={pid} type="button" onClick={()=>setDraftStore(prev=>({...prev,activePresetId:pid}))} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${active?'border-emerald-600 bg-emerald-700 text-white shadow-2xs':'border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:bg-emerald-50/50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200'}`}>{p.presetName}</button>;
       })}
      </div>
      <button type="button" onClick={resetActivePreset} className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"><RotateCcw size={12}/>Reset Preset</button>
     </div>

     {/* Category Tabs */}
     <div className="flex gap-1 border-b border-stone-100 px-5 pt-2.5 dark:border-stone-800" role="tablist">
      {([['canvas','Canvas & Visuals'],['timeline','Timeline & Editor'],['audio','Audio & Cues'],['live','Live & Playback']] as [SettingsTab,string][]).map(([key,label])=>(
       <button key={key} type="button" role="tab" aria-selected={settingsTab===key} onClick={()=>setSettingsTab(key)} className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${settingsTab===key?'border-emerald-600 text-emerald-700 dark:text-emerald-400':'border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400'}`}>{label}</button>
      ))}
     </div>

     {/* Tab Body */}
     <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
      <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Preset Name
       <input required minLength={2} value={draftPreset.presetName} onChange={e=>updateDraftPreset({presetName:e.target.value})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"/>
      </label>

      {settingsTab==='canvas'&&(
       <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Default Aspect Ratio
         <select value={draftPreset.aspectRatio} onChange={e=>updateDraftPreset({aspectRatio:e.target.value as SequenceStudioSettings['aspectRatio']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value="16:9">16:9 Landscape (1920×1080)</option>
          <option value="9:16">9:16 Portrait (1080×1920)</option>
          <option value="1:1">1:1 Square (1080×1080)</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Canvas Background
         <select value={draftPreset.canvasBackground} onChange={e=>updateDraftPreset({canvasBackground:e.target.value as SequenceStudioSettings['canvasBackground']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value="#111827">Deep Charcoal (#111827)</option>
          <option value="#000000">Pure Black (#000000)</option>
          <option value="#FAF8F5">Warm Ivory (#FAF8F5)</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 sm:col-span-2">Default Media Fit
         <select value={draftPreset.mediaFit} onChange={e=>updateDraftPreset({mediaFit:e.target.value as SequenceStudioSettings['mediaFit']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value="CONTAIN">Contain (Show full pose without cropping)</option>
          <option value="COVER">Cover (Fill entire frame)</option>
         </select>
        </label>
       </div>
      )}

      {settingsTab==='timeline'&&(
       <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Default Snap Grid
         <select value={draftPreset.snapSeconds} onChange={e=>updateDraftPreset({snapSeconds:Number(e.target.value) as SequenceStudioSettings['snapSeconds']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={0}>Off (Free placement)</option>
          <option value={0.5}>0.5 seconds</option>
          <option value={1}>1 second</option>
          <option value={2}>2 seconds</option>
          <option value={5}>5 seconds</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Default Drag / Insert Mode
         <select value={draftPreset.dragMode} onChange={e=>updateDraftPreset({dragMode:e.target.value as SequenceStudioSettings['dragMode']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value="group-aware">Group-aware (Move linked cues together)</option>
          <option value="independent">Track-only (Move items independently)</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Default New Item Duration
         <select value={draftPreset.defaultItemDurationSec} onChange={e=>updateDraftPreset({defaultItemDurationSec:Number(e.target.value) as SequenceStudioSettings['defaultItemDurationSec']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={15}>15 seconds</option>
          <option value={30}>30 seconds</option>
          <option value={45}>45 seconds</option>
          <option value={60}>60 seconds</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Auto-Save Draft
         <select value={draftPreset.autoSaveSeconds} onChange={e=>updateDraftPreset({autoSaveSeconds:Number(e.target.value) as SequenceStudioSettings['autoSaveSeconds']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={0}>Off (Manual Save)</option>
          <option value={30}>Every 30 seconds</option>
          <option value={60}>Every 60 seconds</option>
         </select>
        </label>
       </div>
      )}

      {settingsTab==='audio'&&(
       <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Master Volume ({draftPreset.masterVolumePercent}%)
         <input type="range" min={0} max={100} step={5} value={draftPreset.masterVolumePercent} onChange={e=>updateDraftPreset({masterVolumePercent:Number(e.target.value)})} className="mt-2 w-full accent-emerald-700"/>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Voice / TTS Pace
         <select value={draftPreset.voiceSpeed} onChange={e=>updateDraftPreset({voiceSpeed:Number(e.target.value) as SequenceStudioSettings['voiceSpeed']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={0.85}>0.85x (Calm Yoga Pace)</option>
          <option value={1}>1.0x (Standard)</option>
          <option value={1.15}>1.15x (Brisk Flow)</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Transition Warning Cue
         <select value={draftPreset.transitionLeadSec} onChange={e=>updateDraftPreset({transitionLeadSec:Number(e.target.value) as SequenceStudioSettings['transitionLeadSec']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={0}>Off</option>
          <option value={3}>3 seconds before pose change</option>
          <option value={5}>5 seconds before pose change</option>
         </select>
        </label>
        <label className="flex items-center justify-between rounded-xl border border-stone-200 px-3 py-2.5 text-xs font-semibold text-stone-700 dark:border-stone-700 dark:text-stone-300">
         <span>Auto-Duck Background Audio</span>
         <input type="checkbox" checked={draftPreset.autoDuckAudio} onChange={e=>updateDraftPreset({autoDuckAudio:e.target.checked})} className="h-4 w-4 accent-emerald-700"/>
        </label>
       </div>
      )}

      {settingsTab==='live'&&(
       <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Default Playback Speed
         <select value={draftPreset.defaultPlaybackRate} onChange={e=>updateDraftPreset({defaultPlaybackRate:Number(e.target.value) as SequenceStudioSettings['defaultPlaybackRate']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value={0.75}>0.75x (Gentle / Restorative)</option>
          <option value={1}>1.0x (Standard)</option>
          <option value={1.25}>1.25x (Dynamic Vinyasa)</option>
         </select>
        </label>
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">On Sequence End
         <select value={draftPreset.onSequenceEnd} onChange={e=>updateDraftPreset({onSequenceEnd:e.target.value as SequenceStudioSettings['onSequenceEnd']})} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950">
          <option value="stop">Stop at end</option>
          <option value="replay">Auto-replay</option>
         </select>
        </label>
        <label className="flex items-center justify-between rounded-xl border border-stone-200 px-3 py-2.5 text-xs font-semibold text-stone-700 dark:border-stone-700 dark:text-stone-300 sm:col-span-2">
         <span>Show Pose Name & Countdown Overlay on Student Screen</span>
         <input type="checkbox" checked={draftPreset.showStudentOverlay} onChange={e=>updateDraftPreset({showStudentOverlay:e.target.checked})} className="h-4 w-4 accent-emerald-700"/>
        </label>
       </div>
      )}
     </div>

     <div className="flex items-center justify-between gap-2 border-t border-stone-100 px-5 py-3 dark:border-stone-800">
      <span className="text-[11px] text-stone-500">Active preset: <strong>{draftPreset.presetName}</strong></span>
      <div className="flex gap-2">
       <button type="button" onClick={()=>setSettingsOpen(false)} className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 cursor-pointer">Cancel</button>
       <button type="submit" className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer">Save Settings</button>
      </div>
     </div>
    </form>
   </div>,
   document.body
  )}

  {/* Publish Confirmation Modal */}
  {publishOpen&&typeof document!=='undefined'&&createPortal(
   <div role="dialog" aria-modal="true" aria-label="Publish Sequence" className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-stone-950/45 px-4 pt-16 pb-8 backdrop-blur-xs sm:pt-20" onClick={e=>{if(e.target===e.currentTarget)setPublishOpen(false)}}>
    <form onSubmit={confirmPublish} className="w-full max-w-md space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
     <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3 dark:border-stone-800">
      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Publish Sequence</h2>
      <button type="button" onClick={()=>setPublishOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"><X size={16}/></button>
     </div>
     <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm dark:border-stone-800 dark:bg-stone-950">
      <p className="font-semibold text-stone-900 dark:text-stone-100">{emojiLogo?`${emojiLogo} `:''}{title}</p>
      <p className="mt-0.5 text-xs text-stone-500">Duration: {Math.round(timeline.totalDurationMs/1000)} seconds</p>
     </div>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Location (Project Folder)
      <select required value={publishFolderId} onChange={e=>setPublishFolderId(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100">
       <option value="">Choose a folder</option>
       {folders.filter(f=>f.kind==='SEQUENCE').map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
     </label>
     {error&&<Toast variant="error">{error}</Toast>}
     <div className="flex justify-end gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
      <button type="button" onClick={()=>setPublishOpen(false)} className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 cursor-pointer">Cancel</button>
      <button type="submit" disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer">{saving?'Publishing…':'Publish for Batches'}</button>
     </div>
    </form>
   </div>,
   document.body
  )}

  {/* Save As Modal (Emoji Logo, Title, Description, Location) */}
  {saveAs&&typeof document!=='undefined'&&createPortal(
   <div role="dialog" aria-modal="true" aria-label={`Save as ${saveAs==='ASANA'?'Asana':'Sequence'}`} className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-stone-950/45 px-4 pt-16 pb-8 backdrop-blur-xs sm:pt-20" onClick={e=>{if(e.target===e.currentTarget)setSaveAs(null)}}>
    <form onSubmit={saveAsNow} className="w-full max-w-md space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
     <div className="flex items-center justify-between border-b border-stone-100 pb-3 dark:border-stone-800">
      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Save as {saveAs==='ASANA'?'Asana':'Sequence'}</h2>
      <button type="button" onClick={()=>setSaveAs(null)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"><X size={16}/></button>
     </div>
     <p className="text-xs text-stone-500 dark:text-stone-400">Playback duration: {Math.round(timeline.totalDurationMs/1000)} seconds</p>
     <div>
      <span className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Emoji Logo</span>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
       {EMOJI_PRESETS.map(em=>(
        <button key={em} type="button" onClick={()=>setSaveEmoji(saveEmoji===em?'':em)} className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-base transition-all cursor-pointer ${saveEmoji===em?'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30 dark:bg-emerald-950':'border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800'}`}>{em}</button>
       ))}
       {saveEmoji&&<button type="button" onClick={()=>setSaveEmoji('')} className="rounded-lg border border-stone-200 px-2 text-xs text-stone-500 hover:bg-stone-100 dark:border-stone-700 cursor-pointer">Clear</button>}
      </div>
     </div>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Title
      <input autoFocus required minLength={2} value={saveTitle} onChange={e=>setSaveTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"/>
     </label>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Description (optional)
      <textarea value={saveDescription} onChange={e=>setSaveDescription(e.target.value)} placeholder="What is this for?" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" rows={2}/>
     </label>
     <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Location (Destination Folder)
      <select required value={saveFolder} onChange={e=>setSaveFolder(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100">
       <option value="">Choose folder</option>
       {(saveAs==='ASANA'?asanaFolders:folders).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
     </label>
     {error&&<Toast variant="error">{error}</Toast>}
     <div className="flex justify-end gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
      <button type="button" onClick={()=>setSaveAs(null)} className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 cursor-pointer">Cancel</button>
      <button type="submit" disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer">{saving?'Saving…':'Create'}</button>
     </div>
    </form>
   </div>,
   document.body
  )}
 </div>
}
