'use client';
import {useRef} from 'react';
import {Shapes,Image,Mic,Flower2} from 'lucide-react';
export type LibraryPickerCategory='ELEMENTS'|'VISUALS'|'VOICEOVERS'|'ASANAS';
export function StudioLibraryTabs({value,onChange,allowAsanas}:{value:LibraryPickerCategory;onChange:(value:LibraryPickerCategory)=>void;allowAsanas:boolean}){
 const root=useRef<HTMLDivElement>(null);
 const tabs=([{id:'ELEMENTS',label:'Elements / Tools',Icon:Shapes},{id:'VISUALS',label:'Visuals',Icon:Image},{id:'VOICEOVERS',label:'Voiceovers',Icon:Mic},{id:'ASANAS',label:'Asanas',Icon:Flower2}] as const).filter(tab=>tab.id!=='ASANAS'||allowAsanas);
 return <div ref={root} role="tablist" aria-label="Asset categories" className="mt-3 flex items-center gap-1.5 rounded-xl border border-stone-100 bg-stone-50/80 p-1" onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const current=tabs.findIndex(tab=>tab.id===value);const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(current+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;onChange(tabs[next].id);root.current?.querySelector<HTMLButtonElement>(`[data-category="${tabs[next].id}"]`)?.focus()}}>{tabs.map(({id,label,Icon})=><button key={id} data-category={id} type="button" role="tab" title={label} aria-label={label} aria-selected={value===id} tabIndex={value===id?0:-1} onClick={()=>onChange(id)} className={`flex h-9 min-w-0 flex-1 items-center justify-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${value===id?'border-emerald-200 bg-white text-emerald-800 shadow-sm':'border-transparent text-stone-400 hover:bg-white hover:text-stone-700'}`}><Icon size={18} strokeWidth={1.7}/></button>)}</div>;
}
