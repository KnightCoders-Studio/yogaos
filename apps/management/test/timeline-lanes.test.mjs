import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutTimelineLanes} from '../src/lib/timeline-lanes.ts';
const item=(id,startMs,durationMs,track='elements')=>({id,startMs,durationMs,track});
test('non-overlapping items and touching endpoints remain in one vertical lane',()=>{
 const lanes=layoutTimelineLanes([item('a',0,1000),item('b',1000,1000)]);
 assert.deepEqual(lanes.get('a'),{lane:0,laneCount:1});assert.deepEqual(lanes.get('b'),{lane:0,laneCount:1});
});
test('overlapping items occupy distinct lanes and a later isolated item regains full width',()=>{
 const lanes=layoutTimelineLanes([item('a',0,3000),item('b',1000,3000),item('c',5000,1000)]);
 assert.notEqual(lanes.get('a').lane,lanes.get('b').lane);assert.equal(lanes.get('a').laneCount,2);assert.deepEqual(lanes.get('c'),{lane:0,laneCount:1});
});
test('lanes reuse free space, isolate categories and never change stored timing or stacking',()=>{
 const items=[{...item('a',0,6000),laneIndex:8},item('b',1000,1000),item('c',2000,2000),item('v',0,5000,'visuals')];const before=JSON.stringify(items);
 const lanes=layoutTimelineLanes(items);assert.equal(lanes.get('b').lane,lanes.get('c').lane);assert.equal(lanes.get('a').laneCount,2);assert.equal(lanes.get('v').laneCount,1);assert.equal(JSON.stringify(items),before);
 assert.deepEqual(layoutTimelineLanes([...items].reverse()),lanes);
});
