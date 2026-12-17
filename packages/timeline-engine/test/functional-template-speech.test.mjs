import test from 'node:test';
import assert from 'node:assert/strict';
import {TimerElementConfigSchema,RepetitionLoopElementConfigSchema,instantiateElementTemplate,evaluateFunctionalCueAt,normalizeTimeline,serializeTimeline,deserializeTimeline} from '../dist/index.js';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',asset='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const instantiate=(type,config)=>instantiateElementTemplate({newItemId:id,templateId:id,elementType:type,config,startMs:0});
test('generated timer speech survives a template copy and sequence serialization',()=>{
 const config=TimerElementConfigSchema.parse({title:'Timer',durationMs:3000,spokenCuesEnabled:true,spokenVoiceId:'af_bella',spokenAssets:[{text:'3',mediaAssetId:asset,durationMs:800}]});
 const item=instantiate('TIMER',config);assert.equal(evaluateFunctionalCueAt(item,300).mediaAssetId,asset);
 const restored=deserializeTimeline(serializeTimeline(normalizeTimeline({schemaVersion:2,groups:[],items:[item],totalDurationMs:0})));
 assert.equal(evaluateFunctionalCueAt(restored.items[0],300).elapsedMs,300);assert.notEqual(item.config,config);
});
test('legacy uploaded phase audio plays alongside generated speech mappings',()=>{
 const config=RepetitionLoopElementConfigSchema.parse({title:'Loop',phaseAText:'Inhale',phaseADurationMs:2000,phaseBText:'Exhale',phaseBDurationMs:3000,repetitions:2,spokenCuesEnabled:true,phaseAAudioMediaId:asset,phaseAAudioDurationMs:700,phaseBAudioMediaId:asset,phaseBAudioDurationMs:900});
 const item=instantiate('REPETITION_LOOP',config);
 assert.equal(evaluateFunctionalCueAt(item,100).mediaAssetId,asset);assert.equal(evaluateFunctionalCueAt(item,2100).offsetMs,2000);assert.equal(evaluateFunctionalCueAt(item,5100).offsetMs,5000);
 assert.equal(evaluateFunctionalCueAt(item,1000),null);
 const generated='cccccccc-cccc-4ccc-8ccc-cccccccccccc';item.config.spokenAssets=[{text:'Inhale',mediaAssetId:generated,durationMs:600}];
 assert.equal(evaluateFunctionalCueAt(item,0).mediaAssetId,generated);
 item.config.spokenCuesEnabled=false;assert.equal(evaluateFunctionalCueAt(item,0),null);
});
