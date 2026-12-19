'use client';
import type {DragEvent,PointerEvent} from 'react';
import {Flower2,GripHorizontal,LockKeyhole} from 'lucide-react';
import type {AsanaTimelineBlock} from '@yogaos/timeline-engine';
import type {TimelineLane} from '../lib/timeline-lanes';
export function AsanaTimelineTrack({blocks,lanes,zoom,selected,onSelect,onDrag,onDrop}:{blocks:AsanaTimelineBlock[];lanes:Map<string,TimelineLane>;zoom:number;selected:string[];onSelect:(block:AsanaTimelineBlock)=>void;onDrag:(event:PointerEvent,block:AsanaTimelineBlock)=>void;onDrop:(event:DragEvent)=>void}){
 return <div aria-label="Asana parent track" className="relative border-r-4 border-stone-300 bg-violet-50/30" onDragOver={e=>e.preventDefault()} onDrop={onDrop}>{blocks.map(block=>{
  const lane=lanes.get(block.id)??{lane:0,laneCount:1};const active=block.memberIds.every(id=>selected.includes(id));
  return <article key={block.id} aria-label={`Asana: ${block.title}`} title={`${block.title} · ${block.memberIds.length} linked items`} onClick={()=>onSelect(block)} className={`absolute overflow-hidden rounded-lg border border-violet-700 bg-violet-700 px-2 pb-2 pt-5 text-white shadow-sm ${active?'ring-2 ring-violet-950 ring-offset-1':''}`} style={{top:block.startMs/1000*zoom,height:Math.max(32,block.durationMs/1000*zoom),left:`calc(${lane.lane/lane.laneCount*100}% + 4px)`,width:`calc(${100/lane.laneCount}% - 8px)`}}>
   <button type="button" data-drag-handle="true" aria-label={`Move Asana ${block.title} with all its items`} title={block.locked?'Unlock child items to move this Asana':'Drag to move the entire Asana'} disabled={block.locked} onClick={e=>e.stopPropagation()} onPointerDown={e=>onDrag(e,block)} className="absolute left-1/2 top-0 flex h-4 w-10 -translate-x-1/2 touch-none cursor-grab items-center justify-center rounded-b-lg border-x border-b border-white/30 bg-black/20 hover:bg-black/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"><GripHorizontal size={15}/></button>
   <div className="flex items-center gap-1.5"><Flower2 size={12} className="shrink-0 text-violet-200"/><span className="truncate text-xs font-semibold">{block.title}</span>{block.locked&&<LockKeyhole size={11} className="ml-auto shrink-0"/>}</div><p className="mt-1 text-[10px] text-violet-200">{block.memberIds.length} items · {(block.durationMs/1000).toFixed(1)}s</p><p className="text-[10px] text-violet-100/80">Click to edit media</p>
  </article>;
 })}</div>;
}
