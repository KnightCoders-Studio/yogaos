import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTimeline,evaluateTimelineAt,importAsanaTimeline,getAsanaTimelineBlocks,timelineGroupMembers,moveAsanaGroup,fitAsanaMediaToDuration,instantiateActivityTimeline,extractTimelineRange,serializeTimeline,deserializeTimeline,recordTimelineEdit,undoTimelineEdit,redoTimelineEdit} from '../dist/index.js';
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ids=(start=100)=>{let n=start;return()=>uuid(n++)};
const blank=()=>normalizeTimeline({schemaVersion:2,canvas:{width:1920,height:1080},groups:[],items:[],totalDurationMs:0});
const source=()=>({id:uuid(50),title:'Sun Salutation',timeline:normalizeTimeline({schemaVersion:2,groups:[{id:uuid(1),title:'Breath'},{id:uuid(2),title:'Nested',parentGroupId:uuid(1)}],items:[
 {id:uuid(3),groupId:uuid(1),track:'visuals',type:'VISUAL',startMs:0,durationMs:5000,keyframes:[{id:uuid(20),offsetMs:1000,property:'opacity',value:.5}],config:{title:'Pose',mediaAssetId:uuid(30),mediaType:'IMAGE'}},
 {id:uuid(4),groupId:uuid(2),track:'voiceover',type:'VOICEOVER',startMs:1000,durationMs:2000,config:{title:'Cue',text:'Inhale',assignedDurationMs:2000,mediaAssetId:uuid(31)}},
 {id:uuid(5),groupId:uuid(2),track:'elements',type:'TIMER',startMs:2000,durationMs:3000,config:{title:'Hold',durationMs:3000}},
 {id:uuid(6),track:'supporting_audio',type:'SUPPORTING_AUDIO',startMs:0,durationMs:6000,config:{title:'Music',assignedDurationMs:6000,mediaAssetId:uuid(32)}}
 ],totalDurationMs:0})});
test('Asana import deep-copies all tracks and nested groups under one independent parent',()=>{
 const asana=source();const original=JSON.stringify(asana);const doc=importAsanaTimeline(blank(),asana,8000,ids());const [parent]=getAsanaTimelineBlocks(doc);
 assert.equal(parent.title,asana.title);assert.equal(parent.startMs,8000);assert.equal(parent.durationMs,6000);assert.equal(parent.memberIds.length,4);
 assert.deepEqual(doc.items.map(i=>i.track),['visuals','voiceover','elements','supporting_audio']);
 assert.deepEqual(doc.items.map(i=>i.startMs),[8000,9000,10000,8000]);
 assert.ok(doc.items.every(i=>!asana.timeline.items.some(original=>original.id===i.id)));
 assert.notEqual(doc.items[0].keyframes[0].id,asana.timeline.items[0].keyframes[0].id);
 assert.equal(doc.items[0].config.mediaAssetId,uuid(30));assert.equal(timelineGroupMembers(doc,parent.id).length,4);
 assert.equal(JSON.stringify(asana),original);doc.items[0].config.title='Edited copy';assert.equal(asana.timeline.items[0].config.title,'Pose');
});
test('parent dragging moves every child once, clamps at zero, and is one undoable edit',()=>{
 const doc=importAsanaTimeline(blank(),source(),8000,ids());const [parent]=getAsanaTimelineBlocks(doc);
 const moved=moveAsanaGroup(doc,parent.id,3000);assert.deepEqual(moved.items.map(i=>i.startMs),[11000,12000,13000,11000]);
 assert.equal(moved.items[0].keyframes[0].offsetMs,1000);assert.equal(getAsanaTimelineBlocks(moved)[0].startMs,11000);
 const earlier=moveAsanaGroup(doc,parent.id,-100000);assert.deepEqual(earlier.items.map(i=>i.startMs),[0,1000,2000,0]);
 const history=recordTimelineEdit({present:doc,past:[],future:[]},moved);assert.equal(history.past.length,1);assert.deepEqual(undoTimelineEdit(history).present,doc);assert.deepEqual(redoTimelineEdit(undoTimelineEdit(history)).present,moved);
});
test('locked children prevent partial parent movement and duplicate imports remain independent',()=>{
 const newId=ids();const first=importAsanaTimeline(blank(),source(),8000,newId);const doc=importAsanaTimeline(first,source(),9000,newId);const [a,b]=getAsanaTimelineBlocks(doc);
 assert.notEqual(a.id,b.id);assert.equal(new Set([...a.memberIds,...b.memberIds]).size,8);
 const moved=moveAsanaGroup(doc,a.id,2000);assert.equal(getAsanaTimelineBlocks(moved).find(g=>g.id===b.id).startMs,9000);
 const locked=normalizeTimeline({...doc,items:doc.items.map(i=>i.id===a.memberIds[1]?{...i,locked:true}:i)});
 assert.equal(getAsanaTimelineBlocks(locked)[0].locked,true);assert.equal(moveAsanaGroup(locked,a.id,2000),locked);
});
test('parent hierarchy survives reload, duplication and Save As Asana range extraction',()=>{
 const asana=source();asana.timeline.items=asana.timeline.items.map(i=>({...i,groupId:uuid(2)}));
 const doc=importAsanaTimeline(blank(),asana,8000,ids());const restored=deserializeTimeline(serializeTimeline(doc));assert.deepEqual(getAsanaTimelineBlocks(restored),getAsanaTimelineBlocks(doc));
 const clone=instantiateActivityTimeline({timeline:doc,newId:ids(500),startMs:1000});assert.equal(getAsanaTimelineBlocks(clone)[0].memberIds.length,4);assert.ok(clone.groups.every(g=>!doc.groups.some(old=>old.id===g.id)));
 const range=extractTimelineRange(doc,8000,14000,ids(800));const [block]=getAsanaTimelineBlocks(range);assert.equal(block.startMs,0);assert.equal(block.memberIds.length,4);
 assert.ok(range.groups.filter(g=>g.parentGroupId).every(g=>range.groups.some(parent=>parent.id===g.parentGroupId)));
 assert.throws(()=>importAsanaTimeline(blank(),{id:uuid(50),title:'Empty',timeline:blank()},0,ids()),/no timeline items/);
});
test('a 30-second video fragment keeps its exact duration and source position after saving again',()=>{
 const video=normalizeTimeline({schemaVersion:2,groups:[],items:[
  {id:uuid(900),track:'visuals',type:'VISUAL',startMs:0,durationMs:60000,config:{title:'Class video',mediaAssetId:uuid(901),mediaType:'VIDEO'}}
 ],totalDurationMs:0});
 const clip=extractTimelineRange(video,10000,40000,ids(910));
 assert.equal(clip.totalDurationMs,30000);
 assert.equal(clip.items[0].durationMs,30000);
 assert.equal(clip.items[0].config.sourceStartMs,10000);
 const restored=deserializeTimeline(serializeTimeline(clip));
 assert.equal(restored.items[0].config.sourceStartMs,10000);
 assert.equal(evaluateTimelineAt(restored,29999).activeVisuals.length,1);
 assert.equal(evaluateTimelineAt(restored,30000).activeVisuals.length,0);
 const shorter=extractTimelineRange(restored,5000,15000,ids(920));
 assert.equal(shorter.totalDurationMs,10000);
 assert.equal(shorter.items[0].config.sourceStartMs,15000);
});

test('two images and one video can be cut into an exact 20-second Asana slot',()=>{
 const pack={id:uuid(950),title:'Three media pack',timeline:normalizeTimeline({schemaVersion:2,groups:[],items:[
  {id:uuid(951),track:'visuals',type:'VISUAL',startMs:0,durationMs:10000,config:{title:'Front pose',mediaAssetId:uuid(961),mediaType:'IMAGE'}},
  {id:uuid(952),track:'visuals',type:'VISUAL',startMs:10000,durationMs:10000,config:{title:'Side pose',mediaAssetId:uuid(962),mediaType:'IMAGE'}},
  {id:uuid(953),track:'visuals',type:'VISUAL',startMs:20000,durationMs:10000,config:{title:'Movement',mediaAssetId:uuid(963),mediaType:'VIDEO',sourceStartMs:3000}}
 ],totalDurationMs:0})};
 const imported=importAsanaTimeline(blank(),pack,5000,ids(1000));
 const after=normalizeTimeline({...imported,items:[...imported.items,{id:uuid(980),track:'visuals',type:'VISUAL',startMs:35000,durationMs:5000,config:{title:'Next Asana',mediaAssetId:uuid(981),mediaType:'IMAGE'}}]});
 const block=getAsanaTimelineBlocks(after)[0];
 let fitted=fitAsanaMediaToDuration(after,block.id,20000);
 let clips=timelineGroupMembers(fitted,block.id).sort((a,b)=>a.startMs-b.startMs);
 assert.equal(getAsanaTimelineBlocks(fitted)[0].durationMs,20000);
 assert.deepEqual(clips.map(clip=>clip.startMs),[5000,5000+clips[0].durationMs,5000+clips[0].durationMs+clips[1].durationMs]);
 assert.equal(clips.reduce((sum,clip)=>sum+clip.durationMs,0),20000);
 assert.equal(fitted.items.find(item=>item.id===uuid(980)).startMs,25000);
 fitted=fitAsanaMediaToDuration(fitted,block.id,20000,{id:clips[0].id,durationMs:5000});
 clips=timelineGroupMembers(fitted,block.id).sort((a,b)=>a.startMs-b.startMs);
 fitted=fitAsanaMediaToDuration(fitted,block.id,20000,{id:clips[1].id,durationMs:5000});
 clips=timelineGroupMembers(fitted,block.id).sort((a,b)=>a.startMs-b.startMs);
 assert.deepEqual(clips.map(clip=>clip.durationMs),[5000,5000,10000]);
 assert.equal(clips[2].config.sourceStartMs,3000);
 assert.equal(evaluateTimelineAt(fitted,24000).activeVisual?.config.title,'Movement');
 assert.equal(evaluateTimelineAt(fitted,25000).activeVisual?.config.title,'Next Asana');
 assert.equal(getAsanaTimelineBlocks(deserializeTimeline(serializeTimeline(fitted)))[0].durationMs,20000);
 assert.equal(pack.timeline.totalDurationMs,30000);
});
