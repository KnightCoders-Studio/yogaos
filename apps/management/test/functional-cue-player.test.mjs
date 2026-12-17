import test from 'node:test';
import assert from 'node:assert/strict';
import {FunctionalCuePlayer} from '../src/lib/functional-cue-player.ts';
class Audio{
 src='';currentTime=0;volume=1;readyState=0;paused=true;ended=false;plays=0;listeners=new Set();
 addEventListener(_,callback){this.listeners.add(callback)}removeEventListener(_,callback){this.listeners.delete(callback)}
 pause(){this.paused=true}load(){this.readyState=0;this.currentTime=0;this.ended=false}
 ready(){this.readyState=1;for(const listener of [...this.listeners]){this.listeners.delete(listener);listener()}}
 play(){this.plays++;this.paused=false;return Promise.resolve()}
}
const cue=(patch={})=>({mediaAssetId:'asset',offsetMs:0,elapsedMs:0,volume:.6,...patch});
test('generated speech starts on metadata, tracks seek/volume and pauses immediately',async()=>{
 const audio=new Audio();const errors=[];const player=new FunctionalCuePlayer(audio,e=>errors.push(e));
 player.sync(cue(),'/speech.wav');assert.equal(audio.plays,0);audio.ready();assert.equal(audio.plays,1);assert.equal(audio.volume,.6);
 player.sync(cue({elapsedMs:1200,volume:.3}),'/speech.wav');assert.equal(audio.currentTime,1.2);assert.equal(audio.volume,.3);
 player.stop();assert.equal(audio.paused,true);assert.equal(audio.listeners.size,0);assert.deepEqual(errors,[]);
});
test('delayed metadata uses the latest elapsed position and cannot play after pause/close',()=>{
 const audio=new Audio();const player=new FunctionalCuePlayer(audio,()=>{});
 player.sync(cue(),'/speech.wav');player.sync(cue({elapsedMs:450}),'/speech.wav');audio.ready();assert.equal(audio.currentTime,.45);
 player.sync(cue({offsetMs:1000}),'/speech.wav');player.stop();const count=audio.plays;audio.ready();assert.equal(audio.plays,count);assert.equal(audio.paused,true);
});
test('repeated loop phases replay their cue and playback failures are visible',async()=>{
 const audio=new Audio();const errors=[];const player=new FunctionalCuePlayer(audio,e=>errors.push(e));
 player.sync(cue(),'/speech.wav');audio.ready();await Promise.resolve();
 player.sync(cue({offsetMs:5000}),'/speech.wav');audio.ready();assert.equal(audio.plays,2);
 player.sync(null);audio.play=()=>Promise.reject(new Error('blocked'));
 player.sync(cue(),'/speech.wav');audio.ready();await new Promise(resolve=>setImmediate(resolve));assert.match(errors[0],/blocked or failed/);
 player.stop();player.sync(cue());assert.match(errors.at(-1),/could not be loaded/);
});
test('long counter speech fits its interval without dropping its spoken number',()=>{
 const audio=new Audio();const player=new FunctionalCuePlayer(audio,()=>{});
 player.sync(cue({playbackRate:1.6,elapsedMs:250}),'/counter.wav');audio.ready();
 assert.equal(audio.playbackRate,1.6);assert.equal(audio.currentTime,.4);
});
