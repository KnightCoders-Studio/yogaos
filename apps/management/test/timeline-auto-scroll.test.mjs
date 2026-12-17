import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineEdgeScrollSpeed,startTimelineAutoScroll} from '../src/lib/timeline-auto-scroll.ts';

test('drag scroll accelerates near both edges, caps outside and stops in the middle',()=>{
 assert.equal(timelineEdgeScrollSpeed(300,100,600),0);
 assert.ok(timelineEdgeScrollSpeed(125,100,600)<0);
 assert.ok(timelineEdgeScrollSpeed(590,100,600)>timelineEdgeScrollSpeed(550,100,600));
 assert.equal(timelineEdgeScrollSpeed(-100,100,600),-900);
 assert.equal(timelineEdgeScrollSpeed(900,100,600),900);
 assert.equal(timelineEdgeScrollSpeed(100,100,100),0);
});
test('stationary pointer continues scrolling, updates drag position, reverses and cleans up',()=>{
 let frameId=0,pointer=590,scroll=100,updates=0;const frames=new Map();
 const stop=startTimelineAutoScroll({getPointerY:()=>pointer,getViewport:()=>({top:100,bottom:600}),scrollBy:delta=>{const previous=scroll;scroll=Math.max(0,Math.min(1000,scroll+delta));return previous!==scroll},onScroll:()=>updates++,requestFrame:callback=>{frames.set(++frameId,callback);return frameId},cancelFrame:id=>frames.delete(id)});
 const tick=time=>{const [id,callback]=frames.entries().next().value;frames.delete(id);callback(time)};
 tick(0);const first=scroll;tick(16);assert.ok(scroll>first);assert.equal(updates,2);
 pointer=110;const before=scroll;tick(32);assert.ok(scroll<before);
 pointer=300;const middle=scroll;tick(48);assert.equal(scroll,middle);
 pointer=0;scroll=0;const count=updates;tick(64);assert.equal(updates,count);
 stop();assert.equal(frames.size,0);
});
