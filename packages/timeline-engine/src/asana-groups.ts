import type {TimelineDocumentV2,TimelineItem} from './schemas.js';
import {instantiateActivityTimeline,moveItems,normalizeTimeline} from './editor.js';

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
