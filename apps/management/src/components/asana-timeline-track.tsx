'use client';
import type {DragEvent,MouseEvent,PointerEvent} from 'react';
import {Flower2,GripVertical,LockKeyhole} from 'lucide-react';
import type {AsanaTimelineBlock} from '@yogaos/timeline-engine';
import type {TimelineLane} from '../lib/timeline-lanes';
const length=(ms:number)=>{const seconds=Math.round(ms/1000);return seconds<60?`${seconds}s`:`${Math.floor(seconds/60)}m${seconds%60?` ${seconds%60}s`:''}`};
export function AsanaTimelineTrack({blocks,lanes,zoom,selected,onSelect,onDrag,onDrop,orientation='vertical',thumbnail,activeId}:{blocks:AsanaTimelineBlock[];lanes:Map<string,TimelineLane>;zoom:number;selected:string[];onSelect:(block:AsanaTimelineBlock,event:MouseEvent)=>void;onDrag:(event:PointerEvent,block:AsanaTimelineBlock)=>void;onDrop:(event:DragEvent)=>void;orientation?:'vertical'|'horizontal';thumbnail?:(block:AsanaTimelineBlock)=>string|undefined;activeId?:string}){
 const horizontal=orientation==='horizontal';const order=new Map([...blocks].sort((a,b)=>a.startMs-b.startMs).map((block,index)=>[block.id,index+1]));
 return <div aria-label="Asana parent track" className="absolute inset-0" onDragOver={e=>e.preventDefault()} onDrop={onDrop}>{blocks.map(block=>{
  const lane=lanes.get(block.id)??{lane:0,laneCount:1};const chosen=block.memberIds.every(id=>selected.includes(id));
  const start=block.startMs/1000*zoom;const size=Math.max(14,block.durationMs/1000*zoom-2);
  const laneStart=`calc(${lane.lane/lane.laneCount*100}% + 4px)`;const laneSize=`calc(${100/lane.laneCount}% - 8px)`;
  const tight=horizontal?size<72:size<40;const tiny=horizontal?size<34:size<20;const picture=tight?undefined:thumbnail?.(block);
  return <article key={block.id} data-step={block.id} aria-label={`Asana: ${block.title}`} title={`${block.title} · ${length(block.durationMs)} · ${block.memberIds.length} items inside`} onClick={event=>onSelect(block,event)} onPointerDown={event=>onDrag(event,block)} className={`group absolute z-[5] flex select-none items-start gap-2 overflow-hidden rounded-lg border-l-4 border-emerald-600 bg-emerald-50 text-emerald-950 shadow-sm transition-shadow hover:shadow-md dark:bg-emerald-950 dark:text-emerald-50 ${tiny?'px-1 py-0':tight?'items-center px-2 py-0':'p-2'} ${block.locked?'cursor-default':'cursor-grab active:cursor-grabbing'} ${chosen?'z-[6] ring-2 ring-emerald-700 dark:ring-emerald-300':activeId===block.id?'ring-1 ring-emerald-500':'ring-1 ring-emerald-200 dark:ring-emerald-800'}`} style={horizontal?{left:start,width:size,top:laneStart,height:laneSize}:{top:start,height:size,left:laneStart,width:laneSize}}>
   {!tiny&&(picture?<img src={picture} alt="" draggable={false} className="h-9 w-9 shrink-0 rounded-md bg-white object-cover"/>:!tight&&<span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"><Flower2 size={17}/></span>)}
   {!(horizontal&&tiny)&&<div className={`min-w-0 flex-1 ${tight&&!horizontal?'flex items-center gap-2':''}`}><p className={`truncate font-semibold ${tiny?'text-[10px] leading-3':'text-xs'}`}><span className="mr-1 text-emerald-700/70 dark:text-emerald-300/80">{order.get(block.id)}</span>{block.title}</p>{!tiny&&<p className="truncate text-[11px] text-emerald-800/75 dark:text-emerald-200/80">{length(block.durationMs)}{!tight&&` · ${block.memberIds.length} items`}</p>}</div>}
   {block.locked&&!tiny&&<LockKeyhole size={12} className="shrink-0"/>}
   <button type="button" data-drag-handle="true" aria-label={`Move Asana ${block.title} with all its items`} title={block.locked?'Unlock child items to move this Asana':'Drag to move the entire Asana'} disabled={block.locked} className={`shrink-0 touch-none cursor-grab rounded text-emerald-700/50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30 dark:text-emerald-300/60 ${tiny||(horizontal&&tight)?'hidden':''}`}><GripVertical size={16}/></button>
  </article>;
 })}</div>;
}
