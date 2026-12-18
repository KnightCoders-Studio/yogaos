import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePreviewScale} from '../src/lib/preview-scale.ts';
import {loadStudioComposition} from '../src/lib/studio-library-composition.ts';
import {createStudioPlayerState,formatPlayerTime,getAdjacentAsanaStart,getAdjacentClipStart,getMasterVolume,PLAYBACK_RATES,shouldAutoHidePlayerControls,shouldClosePlayerOnEscape,studioPlayerReducer} from '../src/lib/studio-player-state.ts';

const tick=(state,elapsedMs,playbackRate=1,durationMs=10000)=>studioPlayerReducer(state,{type:'TICK',elapsedMs,playbackRate,durationMs});
const document=(width,height)=>({schemaVersion:2,canvas:{width,height},groups:[],items:[],totalDurationMs:0});

test('play, pause, stop and restart follow the single player state',()=>{
 let state=createStudioPlayerState();
 state=studioPlayerReducer(state,{type:'PLAY',durationMs:10000});
 state=tick(state,2500);
 assert.deepEqual(state,{positionMs:2500,isPlaying:true,completed:false});
 state=studioPlayerReducer(state,{type:'PAUSE'});
 assert.equal(tick(state,1000).positionMs,2500);
 state=studioPlayerReducer(state,{type:'RESTART',durationMs:10000});
 assert.deepEqual(state,{positionMs:0,isPlaying:true,completed:false});
 assert.deepEqual(studioPlayerReducer(state,{type:'STOP'}),createStudioPlayerState());
});

test('seek clamps boundaries, formats long sequences and completes at the end',()=>{
 let state=createStudioPlayerState();
 state=studioPlayerReducer(state,{type:'SEEK',positionMs:-100,durationMs:10000});
 assert.equal(state.positionMs,0);
 state=studioPlayerReducer(state,{type:'PLAY',durationMs:10000});
 state=studioPlayerReducer(state,{type:'SEEK',positionMs:20000,durationMs:10000});
 assert.deepEqual(state,{positionMs:10000,isPlaying:false,completed:true});
 assert.equal(formatPlayerTime(59999),'00:59');
 assert.equal(formatPlayerTime(3600000),'01:00:00');
 assert.equal(studioPlayerReducer(state,{type:'SEEK',positionMs:0,durationMs:10000}).positionMs,0);
});

test('completion stops playback and Replay returns to zero',()=>{
 let state=studioPlayerReducer(createStudioPlayerState(),{type:'PLAY',durationMs:1000});
 state=tick(state,800,1.5,1000);
 assert.deepEqual(state,{positionMs:1000,isPlaying:false,completed:true});
 assert.deepEqual(studioPlayerReducer(state,{type:'REPLAY',durationMs:1000}),{positionMs:0,isPlaying:true,completed:false});
});

test('playback rate scales the authoritative timeline clock',()=>{
 assert.deepEqual(PLAYBACK_RATES,[0.5,0.75,1,1.25,1.5]);
 const state=studioPlayerReducer({positionMs:1000,isPlaying:true,completed:false},{type:'TICK',elapsedMs:2000,playbackRate:1.5,durationMs:10000});
 assert.equal(state.positionMs,4000);
});

test('auto-hide remains disabled while paused, scrubbing, menus or controls have focus',()=>{
 const base={isPlaying:true,scrubbing:false,menuOpen:false,focusWithinControls:false};
 assert.equal(shouldAutoHidePlayerControls(base),true);
 assert.equal(shouldAutoHidePlayerControls({...base,isPlaying:false}),false);
 assert.equal(shouldAutoHidePlayerControls({...base,scrubbing:true}),false);
 assert.equal(shouldAutoHidePlayerControls({...base,menuOpen:true}),false);
 assert.equal(shouldAutoHidePlayerControls({...base,focusWithinControls:true}),false);
});

test('volume mute preserves the selected master level and Escape exits native fullscreen first',()=>{
 assert.equal(getMasterVolume(.65,false),.65);
 assert.equal(getMasterVolume(.65,true),0);
 assert.equal(shouldClosePlayerOnEscape(true,0,1000),false);
 assert.equal(shouldClosePlayerOnEscape(false,900,1000),false);
 assert.equal(shouldClosePlayerOnEscape(false,0,1000),true);
});

test('Asana navigation jumps to adjacent Asana starts and clamps to class boundaries',()=>{
 const blocks=[{startMs:0,durationMs:1000},{startMs:2000,durationMs:1000},{startMs:4000,durationMs:1000}];
 assert.equal(getAdjacentAsanaStart(blocks,2500,-1,5000),0);
 assert.equal(getAdjacentAsanaStart(blocks,2500,1,5000),4000);
 assert.equal(getAdjacentAsanaStart(blocks,1500,1,5000),2000);
 assert.equal(getAdjacentAsanaStart(blocks,4500,1,5000),5000);
 assert.equal(getAdjacentAsanaStart(blocks,0,-1,5000),0);
 assert.equal(getAdjacentAsanaStart([],1200,-1,5000),0);
 assert.equal(getAdjacentAsanaStart([],1200,1,5000),5000);
});

test('Skip moves through each saved visual clip and stops at the timeline end',()=>{
 const clips=[{startMs:20000,durationMs:10000},{startMs:0,durationMs:10000},{startMs:10000,durationMs:10000}];
 assert.equal(getAdjacentClipStart(clips,0,1,30000),10000);
 assert.equal(getAdjacentClipStart(clips,10000,1,30000),20000);
 assert.equal(getAdjacentClipStart(clips,20000,1,30000),30000);
 assert.equal(getAdjacentClipStart(clips,15000,-1,30000),10000);
 assert.equal(getAdjacentClipStart(clips,10000,-1,30000),0);
 assert.equal(getAdjacentClipStart(clips,0,-1,30000),0);
 assert.equal(getAdjacentClipStart([{startMs:0,durationMs:10000}],0,1,60000),10000);
});

test('Sequence and Asana players load their saved timeline and status',()=>{
 const sequence=loadStudioComposition('SEQUENCE',{title:'Morning Flow',status:'DRAFT',timelineDraft:document(1080,1920)});
 assert.equal(sequence.title,'Morning Flow');
 assert.equal(sequence.status,'DRAFT');
 assert.deepEqual(sequence.timeline.canvas,{width:1080,height:1920});
 const asana=loadStudioComposition('ASANA',{title:'Sun Salutation',timeline:document(1080,1080)});
 assert.equal(asana.status,'Asana');
 assert.deepEqual(asana.timeline.canvas,{width:1080,height:1080});
 assert.throws(()=>loadStudioComposition('SEQUENCE',{title:'Empty'}),/no saved timeline/);
});

test('composition fitting keeps portrait and landscape aspect ratios without cropping',()=>{
 assert.equal(calculatePreviewScale(1200,700,1080,1920),700/1920);
 assert.equal(calculatePreviewScale(900,700,1920,1080),900/1920);
});
