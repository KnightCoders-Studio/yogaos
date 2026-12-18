import { calculateTimelineDurationMs, evaluateRepetitionLoopAt } from './duration.js';
import { DEFAULT_CANVAS_SETTINGS, TimelineDocumentV2Schema, type TimelineDocumentV2, type TimelineItem, type TimelineTrack } from './schemas.js';
import { trackAcceptsItem } from './animation.js';

export type TimingMode = 'group-aware' | 'independent';
export type TimelineSnapshot = { positionMs:number; activeVisual: TimelineItem | null; activeVisuals: TimelineItem[]; activeVoiceovers: TimelineItem[]; activeTimers: Array<{ item: TimelineItem; elapsedMs: number; remainingMs: number; displayMs: number; countingStep:number }>; activeRepetitionLoops: Array<{ item: TimelineItem; state: ReturnType<typeof evaluateRepetitionLoopAt> }>; activeSupportingAudio: TimelineItem[]; currentGroup: TimelineDocumentV2['groups'][number] | null; upcomingGroup: TimelineDocumentV2['groups'][number] | null; totalDurationMs: number; progress: number };

export function normalizeTimeline(doc: TimelineDocumentV2): TimelineDocumentV2 {
  const parsed = TimelineDocumentV2Schema.parse(doc);
  if(parsed.items.some(i=>!trackAcceptsItem(i.track,i.type)))throw new Error('Timeline item is on an invalid track');
  return { ...parsed, canvas: parsed.canvas ?? { ...DEFAULT_CANVAS_SETTINGS }, items: parsed.items.map((i) => ({ ...i, startMs: Math.round(i.startMs), durationMs: Math.round(i.durationMs), keyframes:i.keyframes.filter(k=>k.offsetMs<=i.durationMs) })), totalDurationMs: calculateTimelineDurationMs(parsed.items) };
}

/** Library clicks append visual clips; drag-and-drop can still place them at a chosen time. */
export function nextVisualStartMs(doc: TimelineDocumentV2): number {
  return doc.items.reduce((end, item) => item.type === 'VISUAL' ? Math.max(end, item.startMs + item.durationMs) : end, 0);
}

/** Repair overlapping visual clips in their existing timeline/lane order. */
export function arrangeVisualsSequentially(doc: TimelineDocumentV2): TimelineDocumentV2 {
  const visuals = doc.items.filter(item => item.type === 'VISUAL').sort((a, b) => a.startMs - b.startMs || a.laneIndex - b.laneIndex);
  let startMs = 0;
  const positions = new Map(visuals.map(item => {
    const position: [string, number] = [item.id, startMs];
    startMs += item.durationMs;
    return position;
  }));
  return normalizeTimeline({...doc, items: doc.items.map(item => positions.has(item.id) ? {...item, startMs: positions.get(item.id)!} : item)});
}

export function evaluateTimelineAt(doc: TimelineDocumentV2, elapsedMs: number): TimelineSnapshot {
  const t = Math.max(0, Math.min(Math.round(elapsedMs), doc.totalDurationMs));
  const active = doc.items.filter((i) => i.startMs <= t && t < i.startMs + i.durationMs);
  const orderedGroups = [...doc.groups].map((g) => ({ group: g, start: Math.min(...doc.items.filter((i) => i.groupId === g.id).map((i) => i.startMs), Infinity) })).filter((g) => Number.isFinite(g.start)).sort((a,b) => a.start-b.start);
  const current = orderedGroups.filter((g) => g.start <= t).at(-1);
  const upcoming = orderedGroups.find((g) => g.start > t);
  return {
    positionMs:t,
    activeVisual: active.filter((i) => i.type === 'VISUAL').sort((a,b)=>b.laneIndex-a.laneIndex)[0] ?? null,
    activeVisuals: active.filter((i) => i.type === 'VISUAL'||i.type==='TEXT').sort((a,b)=>a.config.zIndex-b.config.zIndex||a.laneIndex-b.laneIndex),
    activeVoiceovers: active.filter((i) => i.type === 'VOICEOVER'),
    activeTimers: active.filter((i) => i.type === 'TIMER').map((item) => { const elapsed = t-item.startMs; const d=item.config.durationMs; const remaining=Math.max(0,d-elapsed); return { item, elapsedMs: elapsed, remainingMs: remaining, displayMs: item.config.mode === 'COUNT_UP' ? elapsed : remaining, countingStep:Math.floor(elapsed/item.config.countingIntervalMs) }; }),
    activeRepetitionLoops: active.filter((i) => i.type === 'REPETITION_LOOP').map((item) => ({ item, state: evaluateRepetitionLoopAt(item.config, t-item.startMs) })),
    activeSupportingAudio: active.filter((i) => i.type === 'SUPPORTING_AUDIO'),
    currentGroup: current?.group ?? null, upcomingGroup: upcoming?.group ?? null,
    totalDurationMs: doc.totalDurationMs, progress: doc.totalDurationMs ? t/doc.totalDurationMs : 0,
  };
}

export function moveItems(doc: TimelineDocumentV2, ids: string[], deltaMs: number, mode: TimingMode = 'independent'): TimelineDocumentV2 {
  const moving = new Set(doc.items.filter(i=>ids.includes(i.id)&&!i.locked).map(i=>i.id)); const selected = doc.items.filter((i) => moving.has(i.id));
  if (!selected.length) return doc;
  if (mode === 'group-aware') for (const i of selected) if (i.groupId) for (const peer of doc.items) if (peer.groupId === i.groupId&&!peer.locked) moving.add(peer.id);
  const delta = Math.round(deltaMs); const min = Math.min(...doc.items.filter((i)=>moving.has(i.id)).map((i)=>i.startMs));
  const applied = Math.max(delta, -min);
  return normalizeTimeline({ ...doc, items: doc.items.map((i)=>moving.has(i.id)?{...i,startMs:i.startMs+applied}:i) });
}

export function rippleDelete(doc: TimelineDocumentV2, ids: string[], mode: TimingMode = 'independent'): TimelineDocumentV2 {
  const removed=doc.items.filter(i=>ids.includes(i.id)); const remaining=doc.items.filter(i=>!ids.includes(i.id));
  if (!removed.length) return doc;
  const start=Math.min(...removed.map(i=>i.startMs)); const end=Math.max(...removed.map(i=>i.startMs+i.durationMs)); const shift=end-start;
  const groups=new Set(removed.map(i=>i.groupId).filter((x):x is string=>!!x));
  return normalizeTimeline({...doc,items:remaining.map(i=>{const affected=mode==='group-aware'&&i.groupId?groups.has(i.groupId):true; return affected&&i.startMs>=end?{...i,startMs:i.startMs-shift}:i;})});
}

export function serializeTimeline(doc: TimelineDocumentV2): string { return JSON.stringify(normalizeTimeline(doc)); }
export function deserializeTimeline(serialized: string): TimelineDocumentV2 { return normalizeTimeline(TimelineDocumentV2Schema.parse(JSON.parse(serialized))); }
/** Copy an independently editable timeline fragment from a selected time range. */
export function extractTimelineRange(doc:TimelineDocumentV2,startMs:number,endMs:number,newId:()=>string=()=>globalThis.crypto.randomUUID()):TimelineDocumentV2 {
  const start=Math.max(0,Math.round(Math.min(startMs,endMs))),end=Math.max(0,Math.round(Math.max(startMs,endMs)));
  if(end<=start)throw new Error('Timeline range end must be after start');
  const source=normalizeTimeline(doc);
  const sourceItems=source.items.filter(item=>item.startMs<end&&item.startMs+item.durationMs>start);
  const itemIds=new Map(sourceItems.map(item=>[item.id,newId()]));
  const usedAncestors=new Set(sourceItems.map(item=>item.groupId).filter((id):id is string=>!!id));let grew=true;
  while(grew){grew=false;for(const group of source.groups)if(usedAncestors.has(group.id)&&group.parentGroupId&&!usedAncestors.has(group.parentGroupId)){usedAncestors.add(group.parentGroupId);grew=true}}
  const groupIds=new Map(source.groups.filter(group=>usedAncestors.has(group.id)).map(group=>[group.id,newId()]));
  const items=sourceItems.flatMap(item=>{
    const trimStart=Math.max(0,start-item.startMs),trimEnd=Math.max(0,item.startMs+item.durationMs-end);
    if(item.type==='REPETITION_LOOP'&&(trimStart>0||trimEnd>0))throw new Error('Select the full repetition loop when saving a timeline range');
    if(item.type==='TIMER'&&item.config.mode==='COUNT_UP'&&trimStart>0)throw new Error('Select the start of a count-up timer when saving a timeline range');
    const duration=item.durationMs-trimStart-trimEnd;
    if(duration<1||(item.type==='TIMER'&&duration<1000))return [];
    const config:any=structuredClone(item.config);
    if(item.type==='TIMER')config.durationMs=duration;
    if(item.type==='VISUAL'&&config.mediaType==='VIDEO')config.sourceStartMs=(config.sourceStartMs??0)+trimStart;
    return [{...structuredClone(item),id:itemIds.get(item.id)!,groupId:item.groupId?groupIds.get(item.groupId)??null:null,startMs:Math.max(item.startMs,start)-start,durationMs:duration,keyframes:item.keyframes.filter(key=>key.offsetMs>=trimStart&&key.offsetMs<=item.durationMs-trimEnd).map(key=>({...structuredClone(key),id:newId(),offsetMs:key.offsetMs-trimStart})),config} as TimelineItem];
  });
  const usedGroups=new Set(items.map(item=>item.groupId).filter((id):id is string=>Boolean(id)));let grewUsed=true;
  while(grewUsed){grewUsed=false;for(const group of source.groups){const mapped=groupIds.get(group.id);const parent=group.parentGroupId?groupIds.get(group.parentGroupId):undefined;if(mapped&&usedGroups.has(mapped)&&parent&&!usedGroups.has(parent)){usedGroups.add(parent);grewUsed=true}}}
  return normalizeTimeline({schemaVersion:2,canvas:source.canvas,groups:source.groups.filter(group=>usedGroups.has(groupIds.get(group.id)??'')).map(group=>({...structuredClone(group),id:groupIds.get(group.id)!,...(group.parentGroupId?{parentGroupId:groupIds.get(group.parentGroupId)??null}:{})})),items,totalDurationMs:0});
}
/** Import contract for Sequence Builder V2: deep copy activity items, assign fresh IDs and preserve offsets. */
export function instantiateActivityTimeline(params:{timeline:TimelineDocumentV2;newId:()=>string;startMs?:number;groupId?:string|null}):TimelineDocumentV2 {
  const offset=Math.max(0,Math.round(params.startMs??0));
  const source=normalizeTimeline(params.timeline);
  const idMap=new Map(source.items.map(item=>[item.id,params.newId()]));
  const groupMap=new Map(source.groups.map(group=>[group.id,params.newId()]));
  return normalizeTimeline({schemaVersion:2,groups:source.groups.map(group=>({...structuredClone(group),id:groupMap.get(group.id)!,...(group.parentGroupId?{parentGroupId:groupMap.get(group.parentGroupId)??null}:{})})),items:source.items.map(item=>({...structuredClone(item),id:idMap.get(item.id)!,keyframes:item.keyframes.map(k=>({...structuredClone(k),id:params.newId()})),startMs:item.startMs+offset,groupId:item.groupId?groupMap.get(item.groupId)??null:null,sourceActivityId:null,sourceTemplateId:null})),totalDurationMs:source.totalDurationMs+offset});
}
export function createImmutableTimelineSnapshot(timeline:TimelineDocumentV2):TimelineDocumentV2 { return normalizeTimeline(JSON.parse(JSON.stringify(timeline))); }
export function navigateTimelineActivityAt(doc:TimelineDocumentV2,positionMs:number,action:'NEXT_ACTIVITY'|'PREVIOUS_ACTIVITY'|'SKIP'|'REPEAT_ACTIVITY'|'RESTART_ACTIVITY'):number {
 const groups=doc.groups.map(g=>({g,start:Math.min(...doc.items.filter(i=>i.groupId===g.id).map(i=>i.startMs),Infinity),end:Math.max(...doc.items.filter(i=>i.groupId===g.id).map(i=>i.startMs+i.durationMs),-Infinity)})).filter(x=>Number.isFinite(x.start)).sort((a,b)=>a.start-b.start);
 const index=groups.findIndex(x=>positionMs>=x.start&&positionMs<x.end);if(action==='SKIP')return groups[index]?.end??Math.min(doc.totalDurationMs,positionMs);if(action==='PREVIOUS_ACTIVITY')return groups[Math.max(0,index-1)]?.start??0;if(action==='NEXT_ACTIVITY')return groups[Math.min(groups.length-1,index+1)]?.start??doc.totalDurationMs;return groups[Math.max(0,index)]?.start??0;
}
export function extendTimelineAt(doc:TimelineDocumentV2,positionMs:number,deltaMs:number):TimelineDocumentV2 {
 const delta=Math.max(1000,Math.min(300000,Math.round(deltaMs)));const g=doc.groups.map(group=>({group,end:Math.max(...doc.items.filter(i=>i.groupId===group.id).map(i=>i.startMs+i.durationMs),-Infinity),start:Math.min(...doc.items.filter(i=>i.groupId===group.id).map(i=>i.startMs),Infinity)})).filter(x=>Number.isFinite(x.start)&&positionMs>=x.start&&positionMs<x.end).sort((a,b)=>a.start-b.start).at(-1);const target=g?null:doc.items.filter(i=>i.startMs<=positionMs&&positionMs<i.startMs+i.durationMs).sort((a,b)=>(b.startMs+b.durationMs)-(a.startMs+a.durationMs))[0];const pivot=g?.end??(target?target.startMs+target.durationMs:positionMs);let extra=delta;
 const items=doc.items.map(i=>{if((g&&i.groupId===g.group.id&&i.startMs+i.durationMs===pivot)||(!g&&target?.id===i.id)){if(i.type==='TIMER')return {...i,durationMs:i.durationMs+delta,config:{...i.config,durationMs:i.config.durationMs+delta}};if(i.type==='VOICEOVER')return {...i,durationMs:i.durationMs+delta,config:{...i.config,assignedDurationMs:i.config.assignedDurationMs+delta}};if(i.type==='SUPPORTING_AUDIO')return {...i,durationMs:i.durationMs+delta,config:{...i.config,assignedDurationMs:i.config.assignedDurationMs+delta}};if(i.type==='REPETITION_LOOP'){const cycle=i.config.phaseADurationMs+i.config.phaseBDurationMs;const repetitions=Math.ceil((i.durationMs+delta)/cycle);extra=Math.max(delta,repetitions*cycle-i.durationMs);return {...i,repetitions,durationMs:repetitions*cycle,config:{...i.config,repetitions}};}return {...i,durationMs:i.durationMs+delta};}return i;});
 return normalizeTimeline({...doc,items:items.map(i=>g&&i.startMs>=pivot?{...i,startMs:i.startMs+extra}:i)});
}
export function trackCanOverlap(track: TimelineTrack): boolean { return track === 'elements' || track === 'supporting_audio' || track === 'voiceover' || track === 'visuals'; }
