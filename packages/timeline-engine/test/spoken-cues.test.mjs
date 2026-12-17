import test from 'node:test';
import assert from 'node:assert/strict';
import { TimerElementConfigSchema, RepetitionLoopElementConfigSchema, planFunctionalCues, evaluateFunctionalCueAt, missingFunctionalCueTexts, serializeTimeline, deserializeTimeline, normalizeTimeline, trackAcceptsItem, extractTimelineRange, instantiateActivityTimeline } from '../dist/index.js';

const timer=(changes={})=>TimerElementConfigSchema.parse({title:'Timer',durationMs:5000,spokenCuesEnabled:true,...changes});
const loop=(changes={})=>RepetitionLoopElementConfigSchema.parse({title:'Breath',phaseAText:'Inhale',phaseADurationMs:4000,phaseBText:'Exhale',phaseBDurationMs:6000,repetitions:3,spokenCuesEnabled:true,...changes});
test('countdown cues use item-relative timestamps and cache text uniquely',()=>{
 const config=timer();const cues=planFunctionalCues(config);assert.deepEqual(cues.map(c=>c.offsetMs),[0,1000,2000,3000,4000]);
 assert.deepEqual(cues.map(c=>c.text),['5','4','3','2','1']);
 assert.equal(missingFunctionalCueTexts({...config,spokenAssets:[{text:'5',mediaAssetId:crypto.randomUUID(),durationMs:800}]}).length,4);
});
test('count-up intervals and announcements do not duplicate boundary cues',()=>{
 const cues=planFunctionalCues(timer({mode:'COUNT_UP',durationMs:5000,countingIntervalMs:2000,announceStart:true,startAnnouncementText:'Begin',announceCompletion:true,completionText:'Done'}));
 assert.deepEqual(cues.map(c=>[c.offsetMs,c.text]),[[0,'Begin. 1'],[2000,'2'],[4000,'3. Done']]);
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
test('functional cue models produce the requested timer and breathing speech plans',()=>{
 const timerConfig=timer({spokenLanguage:'en-us',spokenVoiceId:'af_bella'});
 assert.equal(timerConfig.spokenVoiceId,'af_bella');
 assert.deepEqual(planFunctionalCues(timerConfig).map(c=>c.text),['5','4','3','2','1']);
 const loopConfig=loop({spokenLanguage:'en-us',spokenVoiceId:'af_bella'});
 assert.deepEqual(planFunctionalCues(loopConfig).map(c=>c.text),['Inhale','Exhale','Inhale','Exhale','Inhale','Exhale']);
});
test('Asana range extraction deep-copies and rebases timeline content',()=>{
 const groupId=crypto.randomUUID();const assetId=crypto.randomUUID();const itemId=crypto.randomUUID();
 const config=timer({durationMs:10000,spokenAssets:[{text:'5',mediaAssetId:assetId,durationMs:700}]});
 const item={id:itemId,type:'TIMER',track:'elements',groupId,laneIndex:0,startMs:2000,durationMs:10000,locked:false,keyframes:[],config};
 const source=normalizeTimeline({schemaVersion:2,groups:[{id:groupId,title:'Breath set',collapsed:false}],items:[item],totalDurationMs:0});
 let id=0;const fragment=extractTimelineRange(source,5000,10000,()=>`00000000-0000-4000-8000-${String(++id).padStart(12,'0')}`);
 assert.equal(fragment.items.length,1);assert.notEqual(fragment.items[0].id,itemId);assert.notEqual(fragment.groups[0].id,groupId);
 assert.equal(fragment.items[0].startMs,0);assert.equal(fragment.items[0].durationMs,5000);assert.equal(fragment.items[0].config.durationMs,5000);
 assert.equal(fragment.items[0].config.spokenAssets[0].mediaAssetId,assetId);
 fragment.items[0].config.spokenAssets[0].mediaAssetId=crypto.randomUUID();assert.equal(source.items[0].config.spokenAssets[0].mediaAssetId,assetId);
});
test('Asana import creates independent item IDs and offsets content to drop time',()=>{
 const sourceId=crypto.randomUUID();const groupId=crypto.randomUUID();const assetId=crypto.randomUUID();const item={id:sourceId,type:'TIMER',track:'elements',groupId,laneIndex:0,startMs:1500,durationMs:5000,locked:false,keyframes:[],config:timer({durationMs:5000,spokenAssets:[{text:'5',mediaAssetId:assetId,durationMs:500}]})};
 const source=normalizeTimeline({schemaVersion:2,groups:[{id:groupId,title:'Timer',collapsed:false}],items:[item],totalDurationMs:0});let n=0;const imported=instantiateActivityTimeline({timeline:source,startMs:9000,newId:()=>`00000000-0000-4000-8000-${String(++n).padStart(12,'0')}`});
 assert.notEqual(imported.items[0].id,sourceId);assert.notEqual(imported.groups[0].id,groupId);assert.equal(imported.items[0].startMs,10500);assert.equal(imported.items[0].track,'elements');
 imported.items[0].config.spokenAssets[0].mediaAssetId=crypto.randomUUID();assert.equal(source.items[0].config.spokenAssets[0].mediaAssetId,assetId);
});
test('Asana extraction requires a complete repetition-loop range to preserve its phase settings',()=>{
 const item={id:crypto.randomUUID(),type:'REPETITION_LOOP',track:'elements',groupId:null,laneIndex:0,startMs:0,durationMs:30000,locked:false,keyframes:[],config:loop()};
 const source=normalizeTimeline({schemaVersion:2,groups:[],items:[item],totalDurationMs:0});
 assert.throws(()=>extractTimelineRange(source,1000,29000),/full repetition loop/);
});
