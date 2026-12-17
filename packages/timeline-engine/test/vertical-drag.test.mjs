import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTimeline,moveItems,recordTimelineEdit,undoTimelineEdit,redoTimelineEdit,serializeTimeline,deserializeTimeline} from '../dist/index.js';
const make=(id,startMs,patch={})=>({id,track:'elements',type:'TIMER',startMs,durationMs:2000,config:{title:id,durationMs:2000},...patch});
const doc=items=>normalizeTimeline({schemaVersion:2,groups:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'Group',collapsed:false}],items,totalDurationMs:0});
const a='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',b='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
test('vertical movement supports negative offsets, clamps at zero and round-trips persisted timing',()=>{
 const original=doc([make(a,5000)]);const moved=moveItems(original,[a],-2000);
 assert.equal(moved.items[0].startMs,3000);assert.equal(original.items[0].startMs,5000);
 assert.equal(moveItems(original,[a],-10000).items[0].startMs,0);
 assert.equal(deserializeTimeline(serializeTimeline(moved)).items[0].startMs,3000);
});
test('group dragging preserves relative timing and respects locks',()=>{
 const groupId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const original=doc([make(a,5000,{groupId}),make(b,6000,{groupId,locked:true})]);
 const moved=moveItems(original,[a],-2000,'group-aware');
 assert.equal(moved.items[0].startMs,3000);assert.equal(moved.items[1].startMs,6000);
 assert.deepEqual(moveItems(original,[b],-2000,'group-aware'),original);
});
test('a completed drag records one undo step even with multiple live previews',()=>{
 const original=doc([make(a,5000),make(b,9000)]);
 moveItems(original,[a],1000);moveItems(original,[a],2000);
 const moved=moveItems(original,[a],3000);
 const history=recordTimelineEdit({present:original,past:[],future:[]},moved);
 assert.equal(history.past.length,1);assert.deepEqual(undoTimelineEdit(history).present,original);
 assert.deepEqual(redoTimelineEdit(undoTimelineEdit(history)).present,moved);
});
