import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {arrangeFlow,asanaPartIds,deleteFlowStep,duplicateFlowStep,flowEndMs,flowOverlaps,getFlowSteps,moveFlowStep,resizeFlowStep} from '../src/lib/sequence-flow.ts';
import {fitZoom,magnetDelta,readableZoom,rulerStepSeconds} from '../src/lib/timeline-view.ts';
const {normalizeTimeline}=createRequire(import.meta.url)('@yogaos/timeline-engine');
const base={schemaVersion:2,totalDurationMs:0};
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ids={A:uuid(10),A1:uuid(11),B:uuid(12),a1:uuid(21),a2:uuid(22),b1:uuid(23),note:uuid(24)};const names=Object.fromEntries(Object.entries(ids).map(([k,v])=>[v,k]));
const text=(id,groupId,startMs,durationMs,extra={})=>({id:ids[id],type:'TEXT',track:'visuals',groupId:groupId&&ids[groupId],laneIndex:0,startMs,durationMs,locked:false,keyframes:[],config:{title:id,text:id},...extra});
const doc=(overrides={})=>normalizeTimeline({...base,groups:[
 {id:ids.A,title:'Mountain',collapsed:true,sourceActivityId:uuid(1)},{id:ids.A1,title:'Inner',collapsed:false,parentGroupId:ids.A},
 {id:ids.B,title:'Tree',collapsed:true,sourceActivityId:uuid(2)}],
 items:[text('a1','A1',0,4000),text('a2','A',1000,3000),text('b1','B',5000,2000),text('note',null,8000,1000)],...overrides});
const starts=d=>Object.fromEntries(d.items.map(i=>[names[i.id]??i.id,i.startMs]));

test('steps are whole asanas; their parts are known and loose text is not a step',()=>{
 assert.deepEqual(getFlowSteps(doc()).map(s=>[names[s.id],s.startMs,s.durationMs,s.memberIds.length]),[['A',0,4000,2],['B',5000,2000,1]]);
 assert.deepEqual([...asanaPartIds(doc())].map(id=>names[id]).sort(),['a1','a2','b1']);assert.equal(flowEndMs(doc()),7000);
});
test('moving a step swaps it with its neighbour, keeps the pause, and keeps the parts together',()=>{
 const later=moveFlowStep(doc(),ids.A,1);assert.deepEqual(starts(later),{a1:3000,a2:4000,b1:0,note:8000});
 assert.deepEqual(starts(moveFlowStep(later,ids.A,-1)),starts(doc()));
 assert.deepEqual(starts(moveFlowStep(doc(),ids.A,-1)),starts(doc()));
});
test('a locked step is never moved, swapped or deleted',()=>{
 const locked=doc();locked.items[2].locked=true;
 assert.equal(moveFlowStep(locked,ids.A,1),locked);assert.equal(deleteFlowStep(locked,ids.B),locked);assert.equal(starts(arrangeFlow(locked,true)).b1,5000);
});
test('put in order removes overlaps but keeps pauses; close gaps removes pauses too',()=>{
 const overlap=doc();overlap.items[2].startMs=2000;assert.equal(flowOverlaps(getFlowSteps(overlap)),true);
 const fixed=arrangeFlow(overlap);assert.equal(starts(fixed).b1,4000);assert.equal(flowOverlaps(getFlowSteps(fixed)),false);
 assert.equal(starts(arrangeFlow(doc())).b1,5000);assert.equal(starts(arrangeFlow(doc(),true)).b1,4000);
});
test('a copy sits right after the step with its own groups, and later steps make room',()=>{
 let n=0;const {doc:next,stepId}=duplicateFlowStep(doc(),ids.A,()=>uuid(100+ ++n));
 assert.deepEqual(getFlowSteps(next).map(s=>[s.title,s.startMs]),[['Mountain',0],['Mountain',4000],['Tree',9000]]);
 assert.equal(getFlowSteps(next)[1].id,stepId);assert.equal(new Set(next.items.map(i=>i.id)).size,6);assert.equal(starts(next).note,12000);
 assert.equal(getFlowSteps(next)[1].memberIds.length,2);assert.equal(getFlowSteps(next)[0].memberIds.length,2);
});
test('deleting a step moves the rest up, except when another step shares the slot',()=>{
 assert.deepEqual(starts(deleteFlowStep(doc(),ids.A)),{b1:1000,note:4000});
 const overlap=doc();overlap.items[2].startMs=2000;assert.deepEqual(starts(deleteFlowStep(overlap,ids.A)),{b1:2000,note:8000});
});
test('changing the length of a step without pictures stretches its parts and moves the rest',()=>{
 const longer=resizeFlowStep(doc(),ids.A,8000);assert.deepEqual(starts(longer),{a1:0,a2:2000,b1:9000,note:12000});
 assert.deepEqual(longer.items.map(i=>i.durationMs),[8000,6000,2000,1000]);assert.deepEqual(starts(resizeFlowStep(longer,ids.A,4000)),starts(doc()));
 const breath=doc();breath.items.push({id:uuid(30),type:'REPETITION_LOOP',track:'elements',groupId:ids.A,laneIndex:0,startMs:0,durationMs:4000,locked:false,keyframes:[],config:{title:'Breath',phaseAText:'In',phaseADurationMs:1000,phaseBText:'Out',phaseBDurationMs:1000,repetitions:2}});
 const loop=resizeFlowStep(normalizeTimeline(breath),ids.A,7000).items.at(-1);assert.equal(loop.durationMs,6000);assert.equal(loop.config.repetitions,3);
});
test('zoom helpers keep long classes readable and labels apart',()=>{
 assert.ok(Math.abs(fitZoom(3600000,1024)-1000/3600)<1e-9);
 assert.equal(readableZoom([90000,90000,240000],3600000,600,54),0.6);
 assert.ok(readableZoom([],60000,600,54)>=4);
 assert.equal(rulerStepSeconds(0.6,44),120);assert.equal(rulerStepSeconds(60,44),1);
 assert.equal(magnetDelta(900,0,4000,[5000],200),1000);assert.equal(magnetDelta(700,0,4000,[5000],200),700);
});
