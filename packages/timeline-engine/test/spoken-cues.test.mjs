import test from 'node:test';
import assert from 'node:assert/strict';
import { TimerElementConfigSchema, RepetitionLoopElementConfigSchema, planFunctionalCues, evaluateFunctionalCueAt, missingFunctionalCueTexts, serializeTimeline, deserializeTimeline, normalizeTimeline, trackAcceptsItem } from '../dist/index.js';

const timer=(changes={})=>TimerElementConfigSchema.parse({title:'Timer',durationMs:5000,spokenCuesEnabled:true,...changes});
const loop=(changes={})=>RepetitionLoopElementConfigSchema.parse({title:'Breath',phaseAText:'Inhale',phaseADurationMs:4000,phaseBText:'Exhale',phaseBDurationMs:6000,repetitions:3,spokenCuesEnabled:true,...changes});
test('countdown cues use item-relative timestamps and cache text uniquely',()=>{
 const config=timer();const cues=planFunctionalCues(config);assert.deepEqual(cues.map(c=>c.offsetMs),[0,1000,2000,3000,4000]);
 assert.deepEqual(cues.map(c=>c.text),['5','4','3','2','1']);
 assert.equal(missingFunctionalCueTexts({...config,spokenAssets:[{text:'5',mediaAssetId:crypto.randomUUID(),durationMs:800}]}).length,4);
});
test('count-up intervals and announcements do not duplicate boundary cues',()=>{
 const cues=planFunctionalCues(timer({mode:'COUNT_UP',durationMs:5000,countingIntervalMs:2000,announceStart:true,startAnnouncementText:'Begin',announceCompletion:true,completionText:'Done'}));
 assert.deepEqual(cues.map(c=>[c.offsetMs,c.text]),[[0,'Begin'],[2000,'1'],[4000,'Done']]);
});
test('Hindi countdown uses Devanagari and cue evaluation follows pause and seek positions',()=>{
 const config=timer({spokenLanguage:'hi',durationMs:3000,spokenLastN:3,spokenAssets:[{text:'तीन',mediaAssetId:crypto.randomUUID(),durationMs:700}]});
 const item={id:crypto.randomUUID(),type:'TIMER',track:'elements',startMs:5000,durationMs:3000,config};
 assert.deepEqual(planFunctionalCues(config).map(c=>c.text),['तीन','दो','एक']);
 assert.equal(evaluateFunctionalCueAt(item,300)?.elapsedMs,300);
 assert.equal(evaluateFunctionalCueAt(item,300)?.elapsedMs,300);
 assert.equal(evaluateFunctionalCueAt(item,1300),null);
 assert.equal(evaluateFunctionalCueAt(item,-1),null);
});
test('phase cues follow mathematical repetition boundaries and seek to cached audio',()=>{
 const config=loop();const cues=planFunctionalCues(config);
 assert.deepEqual(cues.map(c=>[c.offsetMs,c.text]),[[0,'Inhale'],[4000,'Exhale'],[10000,'Inhale'],[14000,'Exhale'],[20000,'Inhale'],[24000,'Exhale']]);
 const assetId=crypto.randomUUID();const item={id:crypto.randomUUID(),type:'REPETITION_LOOP',track:'elements',startMs:2000,durationMs:30000,config:{...config,spokenAssets:[{text:'Exhale',mediaAssetId:assetId,durationMs:2000}]}};
 assert.equal(evaluateFunctionalCueAt(item,14500)?.mediaAssetId,assetId);
 assert.equal(evaluateFunctionalCueAt(item,14500)?.elapsedMs,500);
 assert.equal(evaluateFunctionalCueAt(item,16500),null);
});
test('spoken asset mappings serialize, reload and preserve strict track rules',()=>{
 const id=crypto.randomUUID(),assetId=crypto.randomUUID();const config=timer({spokenAssets:[{text:'5',mediaAssetId:assetId,durationMs:700}]});
 const item={id,type:'TIMER',track:'elements',groupId:null,laneIndex:0,startMs:1000,durationMs:5000,locked:false,config};
 const doc=normalizeTimeline({schemaVersion:2,groups:[],items:[item],totalDurationMs:0});
 const restored=deserializeTimeline(serializeTimeline(doc));assert.deepEqual(restored.items[0].config.spokenAssets,config.spokenAssets);
 assert.equal(trackAcceptsItem('elements','TIMER'),true);assert.equal(trackAcceptsItem('voiceover','TIMER'),false);
 assert.equal(trackAcceptsItem('visuals','TEXT'),true);assert.equal(trackAcceptsItem('supporting_audio','VOICEOVER'),false);
});
