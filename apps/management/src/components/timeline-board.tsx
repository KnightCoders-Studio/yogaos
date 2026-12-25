'use client';
import React,{useEffect,useState} from 'react';
import {Flower2,Image as ImageIcon,Mic,Music,Plus,Repeat,Timer,Type,Video,LockKeyhole,GripVertical} from 'lucide-react';
import type {AsanaTimelineBlock,TimelineItem,TimelineTrack} from '@yogaos/timeline-engine';
import {AsanaTimelineTrack} from './asana-timeline-track';
import type {TimelineLane} from '../lib/timeline-lanes';
import {rulerStepSeconds,type TimelineOrientation} from '../lib/timeline-view';

export type BoardTrack=TimelineTrack|'asanas';
const TRACKS:Array<{id:BoardTrack;title:string;Icon:typeof Mic}>=[{id:'asanas',title:'Asanas',Icon:Flower2},{id:'visuals',title:'Pictures & text',Icon:ImageIcon},{id:'voiceover',title:'Voice',Icon:Mic},{id:'elements',title:'Timers & breath',Icon:Timer},{id:'supporting_audio',title:'Music',Icon:Music}];
const LOOK:Record<string,{Icon:typeof Mic;tone:string}>={
 VISUAL:{Icon:ImageIcon,tone:'border-sky-500 bg-sky-50 text-sky-950 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-50 dark:ring-sky-800'},
 TEXT:{Icon:Type,tone:'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950 ring-fuchsia-200 dark:bg-fuchsia-950/40 dark:text-fuchsia-50 dark:ring-fuchsia-800'},
 VOICEOVER:{Icon:Mic,tone:'border-violet-500 bg-violet-50 text-violet-950 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-50 dark:ring-violet-800'},
 TIMER:{Icon:Timer,tone:'border-amber-500 bg-amber-50 text-amber-950 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-50 dark:ring-amber-800'},
 REPETITION_LOOP:{Icon:Repeat,tone:'border-orange-500 bg-orange-50 text-orange-950 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-50 dark:ring-orange-800'},
 SUPPORTING_AUDIO:{Icon:Music,tone:'border-teal-500 bg-teal-50 text-teal-950 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-50 dark:ring-teal-800'},
};
const clock=(ms:number)=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;

export function TimelineBoard({orientation,zoom,totalMs,timeMs,showAsanas,blocks,blockLanes,items,itemLanes,selected,thumbnail,scrollRef,surfaceRef,onSeek,onSelectBlock,onSelectItem,onDrag,onDropAt,onResizeStart,onKeyframeStart,onKeyframeClick,onAdd,onClear}:{
 orientation:TimelineOrientation;zoom:number;totalMs:number;timeMs:number;showAsanas:boolean;blocks:AsanaTimelineBlock[];blockLanes:Map<string,TimelineLane>;items:TimelineItem[];itemLanes:Map<string,TimelineLane>;selected:string[];
 thumbnail:(memberIds:string[])=>string|undefined;scrollRef:React.RefObject<HTMLDivElement|null>;surfaceRef:React.RefObject<HTMLDivElement|null>;
 onSeek:(ms:number)=>void;onSelectBlock:(block:AsanaTimelineBlock,event:React.MouseEvent)=>void;onSelectItem:(item:TimelineItem,event:React.MouseEvent)=>void;onDrag:(event:React.PointerEvent,target:TimelineItem|AsanaTimelineBlock)=>void;onDropAt:(event:React.DragEvent,ms:number)=>void;
 onResizeStart:(event:React.PointerEvent,item:TimelineItem)=>void;onKeyframeStart:(event:React.PointerEvent,item:TimelineItem,keyframeId:string)=>void;onKeyframeClick:(item:TimelineItem,keyframeId:string)=>void;onAdd:(track:BoardTrack)=>void;onClear:()=>void;
}){
 const horizontal=orientation==='horizontal';
 const [narrow,setNarrow]=useState(false);const [dropMs,setDropMs]=useState<number|null>(null);
 useEffect(()=>{const query=window.matchMedia('(max-width: 639px)');const update=()=>setNarrow(query.matches);update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update)},[]);
 const px=(ms:number)=>ms/1000*zoom;const length=px(totalMs)+22;
 const rows=TRACKS.filter(track=>track.id!=='asanas'||showAsanas).map(track=>{
  const own=track.id==='asanas'?[]:items.filter(item=>item.track===track.id);
  const lanes=track.id==='asanas'?Math.max(1,...blocks.map(block=>blockLanes.get(block.id)?.laneCount??1)):Math.max(1,...own.map(item=>itemLanes.get(item.id)?.laneCount??1));
  return {...track,own,lanes,empty:track.id==='asanas'?false:!own.length};
 }).filter(track=>!(track.empty&&narrow&&!horizontal));
 const step=rulerStepSeconds(zoom,horizontal?64:40);const marks=Array.from({length:Math.floor((length/zoom)/step)+1},(_,index)=>index*step);
 const timeAt=(event:{clientX:number;clientY:number})=>{const rect=surfaceRef.current?.getBoundingClientRect();return rect?Math.max(0,(horizontal?event.clientX-rect.left:event.clientY-rect.top)/zoom*1000):0};
 const scrub=(event:React.PointerEvent)=>{if(event.button!==0)return;event.preventDefault();onSeek(timeAt(event));const move=(next:PointerEvent)=>onSeek(timeAt(next));const stop=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop)};
 const drop=(event:React.DragEvent)=>{event.preventDefault();event.stopPropagation();setDropMs(null);onDropAt(event,timeAt(event))};
 const lineColor='color-mix(in srgb, currentColor 9%, transparent)';const stripe=step*zoom;
 const grid:React.CSSProperties={backgroundImage:`repeating-linear-gradient(to ${horizontal?'right':'bottom'},transparent 0,transparent ${stripe-1}px,${lineColor} ${stripe-1}px,${lineColor} ${stripe}px)`};
 const activeId=blocks.find(block=>timeMs>=block.startMs&&timeMs<block.startMs+block.durationMs)?.id;
 const headerWidth=narrow?44:148;const rulerWidth=52;

 const card=(item:TimelineItem)=>{
  const lane=itemLanes.get(item.id)??{lane:0,laneCount:1};const {Icon,tone}=LOOK[item.type]??LOOK.VISUAL;const CardIcon=item.type==='VISUAL'&&item.config.mediaType==='VIDEO'?Video:Icon;
  const start=px(item.startMs);const size=Math.max(14,px(item.durationMs)-2);const chosen=selected.includes(item.id);
  const laneStart=`calc(${lane.lane/lane.laneCount*100}% + 3px)`;const laneSize=`calc(${100/lane.laneCount}% - 6px)`;
  const tight=horizontal?size<64:size<38;const tiny=horizontal?size<30:size<20;const picture=!tight&&item.type==='VISUAL'?thumbnail([item.id]):undefined;
  return <article key={item.id} aria-label={item.config.title} title={`${item.config.title} · ${clock(item.startMs)} for ${clock(item.durationMs)}`} onClick={event=>onSelectItem(item,event)} onPointerDown={event=>onDrag(event,item)} className={`group absolute z-[5] flex select-none gap-1.5 overflow-hidden rounded-md border-l-[3px] shadow-sm hover:shadow-md ${tone} ${tiny?'items-start px-1':tight||horizontal?'items-center px-1.5':'items-start p-1.5'} ${item.locked?'cursor-default':'cursor-grab active:cursor-grabbing'} ${chosen?'z-[6] !ring-stone-900 ring-2 dark:!ring-white':'ring-1'}`} style={horizontal?{left:start,width:size,top:laneStart,height:laneSize}:{top:start,height:size,left:laneStart,width:laneSize}}>
   {picture?<img src={picture} alt="" draggable={false} className="h-7 w-7 shrink-0 rounded object-cover"/>:!tiny&&<CardIcon size={13} className="mt-0.5 shrink-0 opacity-70"/>}
   {!(horizontal&&tiny)&&<div className={`min-w-0 flex-1 ${horizontal?'flex items-baseline gap-1.5':''}`}><p className={`min-w-0 truncate font-semibold ${tiny?'text-[10px] leading-3':'text-[11px] leading-4'}`}>{item.config.title}</p>{!tight&&<p className="shrink-0 text-[10px] opacity-70">{clock(item.durationMs)}</p>}</div>}
   {item.locked?!tiny&&<LockKeyhole size={11} className="shrink-0"/>:<button type="button" data-drag-handle="true" aria-label={`Move ${item.config.title}`} title="Drag to move" className={`shrink-0 touch-none opacity-40 hover:opacity-90 sm:hidden ${tight?'hidden':''}`}><GripVertical size={14}/></button>}
   {item.keyframes.map(frame=><button key={frame.id} type="button" title={`${frame.property} at ${(frame.offsetMs/1000).toFixed(1)}s`} aria-label={`Animation point ${frame.property} at ${(frame.offsetMs/1000).toFixed(1)} seconds`} className="absolute z-10 h-2.5 w-2.5 rotate-45 border border-white bg-amber-400" style={horizontal?{left:px(frame.offsetMs)-5,bottom:2}:{top:px(frame.offsetMs)-5,right:4}} onClick={event=>{event.stopPropagation();onKeyframeClick(item,frame.id)}} onPointerDown={event=>onKeyframeStart(event,item,frame.id)}/>)}
   {!item.locked&&<div data-resize="true" title="Drag to change the length" className={`absolute touch-none bg-current opacity-0 transition-opacity group-hover:opacity-30 ${chosen?'opacity-30':''} ${horizontal?'bottom-0 right-0 top-0 w-1.5 cursor-ew-resize':'bottom-0 left-0 right-0 h-1.5 cursor-ns-resize'}`} onPointerDown={event=>onResizeStart(event,item)}/>}
  </article>;
 };
 const lanes=(track:typeof rows[number])=>track.id==='asanas'?<AsanaTimelineTrack orientation={orientation} blocks={blocks} lanes={blockLanes} zoom={zoom} selected={selected} thumbnail={block=>thumbnail(block.memberIds)} activeId={activeId} onSelect={onSelectBlock} onDrag={onDrag} onDrop={drop}/>:track.own.map(card);
 const header=(track:typeof rows[number])=>{const iconOnly=(horizontal&&narrow)||(!horizontal&&track.empty);return <button type="button" onClick={()=>onAdd(track.id)} title={`Add to ${track.title}`} aria-label={`Add to ${track.title}`} className={`flex h-full w-full min-w-0 items-center gap-1.5 text-left text-xs font-semibold hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 dark:hover:bg-emerald-950 dark:hover:text-emerald-200 cursor-pointer ${iconOnly?'justify-center px-1':'px-2.5'} ${track.empty?'font-medium text-stone-400 dark:text-stone-500':'text-stone-700 dark:text-stone-200'}`}><track.Icon size={14} className="shrink-0"/>{!iconOnly&&<><span className="min-w-0 flex-1 truncate">{track.title}</span><Plus size={13} className="shrink-0 opacity-50"/></>}</button>};
 const clear=(event:React.MouseEvent)=>{if(event.target===event.currentTarget)onClear()};
 const marker=(ms:number,tone:string)=>horizontal?{className:`pointer-events-none absolute bottom-0 top-0 z-[8] w-0.5 ${tone}`,style:{left:px(ms)-1}}:{className:`pointer-events-none absolute left-0 right-0 z-[8] h-0.5 ${tone}`,style:{top:px(ms)-1}};
 const shell={ref:scrollRef,'data-orientation':orientation,tabIndex:-1,onDragOver:(event:React.DragEvent)=>{event.preventDefault();setDropMs(timeAt(event))},onDragLeave:(event:React.DragEvent)=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setDropMs(null)},onDrop:drop};
 const knob='absolute z-10 grid h-4 w-4 place-items-center rounded-full border-2 border-white bg-rose-600 shadow';

 if(horizontal)return <div {...shell} className="relative h-full min-h-0 overflow-auto bg-white dark:bg-stone-900">
  <div className="min-h-full" style={{width:headerWidth+length}}>
   <div className="sticky top-0 z-20 flex h-8 border-b border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900">
    <div className="sticky left-0 z-10 shrink-0 border-r border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900" style={{width:headerWidth}}/>
    <div ref={surfaceRef} aria-label="Time ruler" className="relative flex-1 touch-none cursor-pointer" onPointerDown={scrub}>{marks.map(second=><span key={second} className="absolute top-2 border-l border-stone-300 pl-1 text-[10px] leading-4 tabular-nums text-stone-500 dark:border-stone-600 dark:text-stone-400" style={{left:px(second*1000)}}>{clock(second*1000)}</span>)}<span className={knob} style={{left:px(timeMs)-8,bottom:-2}}/></div>
   </div>
   {rows.map(track=><div key={track.id} className="flex border-b border-stone-100 dark:border-stone-800" style={{height:track.empty?34:track.id==='asanas'?track.lanes*(track.lanes>1?56:72):Math.max(44,track.lanes*32)}}>
    <div className="sticky left-0 z-10 shrink-0 border-r border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900" style={{width:headerWidth}}>{header(track)}</div>
    <div className="relative flex-1 text-stone-900 dark:text-stone-100" style={grid} onClick={clear}>{lanes(track)}<span {...marker(timeMs,'bg-rose-600')}/>{dropMs!==null&&<span {...marker(dropMs,'bg-emerald-500')}/>}</div>
   </div>)}
  </div>
 </div>;
 const columns=`${rulerWidth}px ${rows.map(track=>track.empty?'40px':`minmax(${track.lanes*(track.id==='asanas'?140:104)}px,${track.id==='asanas'?1.6:track.lanes}fr)`).join(' ')}`;
 return <div {...shell} className="relative h-full min-h-0 overflow-auto bg-white dark:bg-stone-900">
  <div style={{minWidth:rulerWidth+rows.reduce((sum,track)=>sum+(track.empty?40:track.lanes*(track.id==='asanas'?140:104)),0)}}>
   <div className="sticky top-0 z-20 grid h-9 border-b border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900" style={{gridTemplateColumns:columns}}><span className="self-center text-center text-[10px] font-medium text-stone-400">Time</span>{rows.map(track=><div key={track.id} className="min-w-0 border-l border-stone-200 dark:border-stone-700">{header(track)}</div>)}</div>
   <div className="relative grid" style={{gridTemplateColumns:columns,height:length}}>
    <div ref={surfaceRef} aria-label="Time ruler" className="relative touch-none cursor-pointer" onPointerDown={scrub}>{marks.map(second=><span key={second} className="absolute right-2 text-[10px] leading-3 tabular-nums text-stone-500 dark:text-stone-400" style={{top:px(second*1000)+(second?-6:2)}}>{clock(second*1000)}</span>)}<span className={knob} style={{top:Math.max(-2,px(timeMs)-8),right:-8}}/></div>
    {rows.map(track=><div key={track.id} className="relative border-l border-stone-200 text-stone-900 dark:border-stone-700 dark:text-stone-100" style={grid} onClick={clear}>{lanes(track)}</div>)}
    <span className={marker(timeMs,'bg-rose-600').className} style={{...marker(timeMs,'').style,left:rulerWidth}}/>{dropMs!==null&&<span className={marker(dropMs,'bg-emerald-500').className} style={{...marker(dropMs,'').style,left:rulerWidth}}/>}
   </div>
  </div>
 </div>;
}
