import {getAsanaTimelineBlocks,normalizeTimeline,resizeTimelineItem,timelineGroupPath,type TimelineDocumentV2,type TimelineItem} from '@yogaos/timeline-engine';

/** One step of the class as the teacher sees it: a whole asana, a linked group with a picture in it, or a single picture/video. */
export type FlowStep={id:string;kind:'asana'|'group'|'item';title:string;startMs:number;durationMs:number;memberIds:string[];locked:boolean};
const end=(step:{startMs:number;durationMs:number})=>step.startMs+step.durationMs;

/** Ids of the items that live inside an asana; the timeline hides them until "Show parts" is on. */
export function asanaPartIds(doc:TimelineDocumentV2):Set<string>{
 return new Set(getAsanaTimelineBlocks(doc).flatMap(block=>block.memberIds));
}

export function getFlowSteps(doc:TimelineDocumentV2):FlowStep[]{
 const blocks=getAsanaTimelineBlocks(doc);const parts=new Set(blocks.flatMap(block=>block.memberIds));
 const steps:FlowStep[]=blocks.map(block=>({id:block.id,kind:'asana',title:block.title,startMs:block.startMs,durationMs:block.durationMs,memberIds:block.memberIds,locked:block.locked}));
 const groups=new Map<string,TimelineItem[]>();
 for(const item of doc.items){
  if(parts.has(item.id))continue;
  const root=timelineGroupPath(doc,item.groupId).at(-1);const key=root?.id??item.groupId;
  if(key){groups.set(key,[...(groups.get(key)??[]),item]);continue}
  if(item.type==='VISUAL')steps.push({id:item.id,kind:'item',title:item.config.title,startMs:item.startMs,durationMs:item.durationMs,memberIds:[item.id],locked:item.locked});
 }
 for(const [id,members] of groups){
  if(!members.some(item=>item.type==='VISUAL'))continue;
  const startMs=Math.min(...members.map(item=>item.startMs));
  steps.push({id,kind:'group',title:doc.groups.find(group=>group.id===id)?.title??'Group',startMs,durationMs:Math.max(...members.map(end))-startMs,memberIds:members.map(item=>item.id),locked:members.some(item=>item.locked)});
 }
 return steps.sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id));
}
export const flowEndMs=(doc:TimelineDocumentV2)=>getFlowSteps(doc).reduce((last,step)=>Math.max(last,end(step)),0);
export function flowOverlaps(steps:FlowStep[]):boolean{
 let last=0;for(const step of steps){if(step.startMs<last)return true;last=Math.max(last,end(step))}return false;
}
const shift=(doc:TimelineDocumentV2,moves:Map<string,number>)=>normalizeTimeline({...doc,items:doc.items.map(item=>moves.get(item.id)?{...item,startMs:Math.max(0,item.startMs+moves.get(item.id)!)}:item)});
const plan=(moves:Map<string,number>,step:FlowStep,startMs:number)=>step.memberIds.forEach(id=>moves.set(id,startMs-step.startMs));

/** Removes overlaps by pushing later steps down. With closeGaps, steps also move up so nothing is empty in between. Locked steps stay put. */
export function arrangeFlow(doc:TimelineDocumentV2,closeGaps=false):TimelineDocumentV2{
 const moves=new Map<string,number>();let cursor=0;
 for(const step of getFlowSteps(doc)){
  const startMs=step.locked?step.startMs:closeGaps?cursor:Math.max(cursor,step.startMs);
  plan(moves,step,startMs);cursor=Math.max(cursor,startMs+step.durationMs);
 }
 return shift(doc,moves);
}
/** Swaps a step with the one before (-1) or after (1) it. Returns the same document when that is not possible. */
export function moveFlowStep(doc:TimelineDocumentV2,stepId:string,direction:-1|1):TimelineDocumentV2{
 const steps=getFlowSteps(doc);const index=steps.findIndex(step=>step.id===stepId);
 const first=steps[direction===1?index:index-1],second=steps[direction===1?index+1:index];
 if(index<0||!first||!second||first.locked||second.locked)return doc;
 const gap=Math.max(0,second.startMs-end(first));const moves=new Map<string,number>();
 plan(moves,second,first.startMs);plan(moves,first,first.startMs+second.durationMs+gap);
 return shift(doc,moves);
}
/** Copies a step directly after itself and moves everything that starts later out of the way. */
export function duplicateFlowStep(doc:TimelineDocumentV2,stepId:string,newId:()=>string=()=>globalThis.crypto.randomUUID()):{doc:TimelineDocumentV2;stepId:string}{
 const step=getFlowSteps(doc).find(value=>value.id===stepId);if(!step)return {doc,stepId};
 const members=new Set(step.memberIds);const groupIds=new Map<string,string>();
 if(step.kind!=='item')for(const item of doc.items)if(members.has(item.id)){
  const path=timelineGroupPath(doc,item.groupId);const root=path.findIndex(group=>group.id===step.id);
  for(const group of root<0?path:path.slice(0,root+1))if(!groupIds.has(group.id))groupIds.set(group.id,newId());
 }
 const copies=doc.items.filter(item=>members.has(item.id)).map(item=>({...structuredClone(item),id:newId(),locked:false,startMs:item.startMs+step.durationMs,groupId:item.groupId?groupIds.get(item.groupId)??null:null,keyframes:item.keyframes.map(frame=>({...frame,id:newId()}))} as TimelineItem));
 const groups=doc.groups.filter(group=>groupIds.has(group.id)).map(group=>({...group,id:groupIds.get(group.id)!,parentGroupId:group.parentGroupId?groupIds.get(group.parentGroupId)??group.parentGroupId:group.parentGroupId}));
 const items=doc.items.map(item=>!members.has(item.id)&&!item.locked&&item.startMs>=end(step)?{...item,startMs:item.startMs+step.durationMs}:item);
 return {doc:normalizeTimeline({...doc,groups:[...doc.groups,...groups],items:[...items,...copies]}),stepId:step.kind==='item'?copies[0].id:groupIds.get(step.id)!};
}
/** Removes a step. The steps after it move up, unless something else is still playing in that slot. */
export function deleteFlowStep(doc:TimelineDocumentV2,stepId:string):TimelineDocumentV2{
 const steps=getFlowSteps(doc);const step=steps.find(value=>value.id===stepId);if(!step||step.locked)return doc;
 const gone=new Set(step.memberIds);const shared=steps.some(other=>other.id!==step.id&&other.startMs<end(step)&&end(other)>step.startMs);
 return normalizeTimeline({...doc,items:doc.items.filter(item=>!gone.has(item.id)).map(item=>!shared&&!item.locked&&item.startMs>=end(step)?{...item,startMs:item.startMs-step.durationMs}:item)});
}
/** Stretches or shortens a whole step: every part keeps its share, and later steps move by the difference. */
export function resizeFlowStep(doc:TimelineDocumentV2,stepId:string,durationMs:number):TimelineDocumentV2{
 const step=getFlowSteps(doc).find(value=>value.id===stepId);if(!step||step.locked||step.durationMs<=0)return doc;
 const target=Math.min(7200000,Math.max(1000,Math.round(durationMs)));const ratio=target/step.durationMs;const members=new Set(step.memberIds);
 const changed=new Map(doc.items.filter(item=>members.has(item.id)).map(item=>{
  let wanted=Math.max(100,Math.round(item.durationMs*ratio));
  if(item.type==='REPETITION_LOOP'){const round=item.config.phaseADurationMs+item.config.phaseBDurationMs;wanted=Math.max(1,Math.floor(wanted/round))*round}
  const scaled={...item,keyframes:item.keyframes.map(frame=>({...frame,offsetMs:Math.round(frame.offsetMs*ratio)}))} as TimelineItem;
  return [item.id,{...resizeTimelineItem(scaled,wanted),startMs:step.startMs+Math.round((item.startMs-step.startMs)*ratio)} as TimelineItem] as const;
 }));
 const difference=Math.max(...[...changed.values()].map(end))-end(step);
 return normalizeTimeline({...doc,items:doc.items.map(item=>changed.get(item.id)??(!item.locked&&item.startMs>=end(step)?{...item,startMs:item.startMs+difference}:item))});
}
