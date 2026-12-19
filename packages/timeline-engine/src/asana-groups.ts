import type {TimelineDocumentV2,TimelineItem} from './schemas.js';
import {instantiateActivityTimeline,moveItems,normalizeTimeline} from './editor.js';
import {resizeTimelineItem} from './animation.js';

export function timelineGroupPath(doc:TimelineDocumentV2,groupId:string|null|undefined){
 const path:TimelineDocumentV2['groups']=[];const seen=new Set<string>();let current=doc.groups.find(g=>g.id===groupId);
 while(current&&!seen.has(current.id)){seen.add(current.id);path.push(current);current=doc.groups.find(g=>g.id===current?.parentGroupId)}return path;
}

export function timelineGroupMembers(doc:TimelineDocumentV2,groupId:string):TimelineItem[]{
 const groups=new Set([groupId]);let changed=true;
 while(changed){changed=false;for(const group of doc.groups)if(group.parentGroupId&&groups.has(group.parentGroupId)&&!groups.has(group.id)){groups.add(group.id);changed=true}}
 return doc.items.filter(item=>item.groupId&&groups.has(item.groupId));
}
export type AsanaTimelineBlock={id:string;title:string;sourceActivityId:string;startMs:number;durationMs:number;memberIds:string[];locked:boolean};
export function getAsanaTimelineBlocks(doc:TimelineDocumentV2):AsanaTimelineBlock[]{
 return doc.groups.filter(group=>{
  if(!group.sourceActivityId)return false;
  const seen=new Set([group.id]);let parent=doc.groups.find(g=>g.id===group.parentGroupId);
  while(parent&&!seen.has(parent.id)){if(parent.sourceActivityId)return false;seen.add(parent.id);parent=doc.groups.find(g=>g.id===parent?.parentGroupId)}return true;
 }).flatMap(group=>{
  const members=timelineGroupMembers(doc,group.id);if(!members.length)return [];
  const startMs=Math.min(...members.map(i=>i.startMs));const endMs=Math.max(...members.map(i=>i.startMs+i.durationMs));
  return [{id:group.id,title:group.title,sourceActivityId:group.sourceActivityId!,startMs,durationMs:endMs-startMs,memberIds:members.map(i=>i.id),locked:members.some(i=>i.locked)}];
 });
}
/** An Asana is a parent group, while its independent copies remain on their canonical tracks. */
export function importAsanaTimeline(doc:TimelineDocumentV2,source:{id:string;title:string;timeline:TimelineDocumentV2},startMs:number,newId:()=>string=()=>crypto.randomUUID()){
 const copied=instantiateActivityTimeline({timeline:source.timeline,startMs,newId});
 if(!copied.items.length)throw new Error('This Asana has no timeline items to insert.');
 const parentId=newId();
 return normalizeTimeline({...doc,groups:[...doc.groups,{id:parentId,title:source.title,sourceActivityId:source.id,collapsed:false},...copied.groups.map(group=>({...group,parentGroupId:group.parentGroupId??parentId}))],items:[...doc.items,...copied.items.map(item=>({...item,groupId:item.groupId??parentId}))]});
}
export function moveAsanaGroup(doc:TimelineDocumentV2,groupId:string,deltaMs:number){
 const group=doc.groups.find(g=>g.id===groupId&&g.sourceActivityId);if(!group)return doc;
 const members=timelineGroupMembers(doc,groupId);if(!members.length||members.some(item=>item.locked))return doc;
 return moveItems(doc,members.map(item=>item.id),deltaMs,'independent');
}

/** Fit an imported Asana's media inside one exact sequence slot. Other Asanas keep their own copies. */
export function fitAsanaMediaToDuration(doc:TimelineDocumentV2,groupId:string,durationMs:number,preferredClip?:{id:string;durationMs:number}):TimelineDocumentV2 {
 const group=doc.groups.find(value=>value.id===groupId&&value.sourceActivityId);
 if(!group)throw new Error('Select an imported Asana to edit its media.');
 const members=timelineGroupMembers(doc,groupId);
 if(!members.length||members.some(item=>item.locked))throw new Error('Unlock the Asana items before changing their timing.');
 const visuals=members.filter((item):item is Extract<TimelineItem,{type:'VISUAL'}>=>item.type==='VISUAL').sort((a,b)=>a.startMs-b.startMs||a.laneIndex-b.laneIndex);
 if(!visuals.length)throw new Error('Add an image or video to the Asana before setting its duration.');
 const target=Math.round(durationMs);
 if(!Number.isFinite(target)||target<visuals.length*1000||target>7200000)throw new Error(`Allow at least ${visuals.length} seconds for ${visuals.length} media clips.`);
 const start=Math.min(...members.map(item=>item.startMs));
 const previousEnd=Math.max(...members.map(item=>item.startMs+item.durationMs));
 const previousDuration=previousEnd-start;
 const pinned=preferredClip&&visuals.find(item=>item.id===preferredClip.id);
 const extra=target-visuals.length*1000;
 const weightSum=visuals.reduce((sum,item)=>sum+Math.max(1,item.durationMs-1000),0);
 let allocated=0;
 const durations=new Map<string,number>();
 visuals.forEach((item,index)=>{const share=index===visuals.length-1?extra-allocated:Math.floor(extra*Math.max(1,item.durationMs-1000)/weightSum);allocated+=share;durations.set(item.id,1000+share)});
 if(pinned&&visuals.length>1){
  const desired=Math.max(1000,Math.min(target-(visuals.length-1)*1000,Math.round(preferredClip!.durationMs)));
  let change=desired-durations.get(pinned.id)!;
  const others=visuals.filter(item=>item.id!==pinned.id).reverse();
  if(change<0){durations.set(others[0].id,durations.get(others[0].id)!-change)}
  else for(const item of others){const available=durations.get(item.id)!-1000;const taken=Math.min(change,available);durations.set(item.id,durations.get(item.id)!-taken);change-=taken;if(change===0)break}
  durations.set(pinned.id,desired);
 }
 const changed=new Map<string,TimelineItem>();
 let cursor=start;
 for(const item of visuals){const next=resizeTimelineItem(item,durations.get(item.id)!) as typeof item;const updated=preferredClip?.id===item.id&&next.config.mediaType==='VIDEO'?{...next,config:{...next.config,videoBehavior:'PLAY_ONCE' as const}}:next;changed.set(item.id,{...updated,startMs:cursor});cursor+=next.durationMs}
 for(const item of members){
  if(changed.has(item.id))continue;
  const relativeStart=Math.max(0,Math.round((item.startMs-start)*target/previousDuration));
  const nextStart=start+Math.min(relativeStart,target-1000);
  const available=start+target-nextStart;
  const requested=Math.max(1000,Math.min(available,Math.round(item.durationMs*target/previousDuration)));
  const resized=resizeTimelineItem(item,requested);
  if(resized.durationMs>available)throw new Error(`${item.config.title} cannot fit inside this Asana duration.`);
  changed.set(item.id,{...resized,startMs:nextStart});
 }
 const shift=target-previousDuration;
 return normalizeTimeline({...doc,items:doc.items.map(item=>changed.get(item.id)??(shift&&item.startMs>=previousEnd?{...item,startMs:Math.max(0,item.startMs+shift)}:item))});
}
