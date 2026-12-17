import test from 'node:test';
import assert from 'node:assert/strict';
import {functionalTemplateConfig} from '../src/lib/functional-template-config.ts';
test('editing template timing preserves generated voice choices, volume and asset mappings',()=>{
 const assets=[{text:'3',mediaAssetId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',durationMs:700}];
 const speech={spokenCuesEnabled:true,spokenLanguage:'hi',spokenVoiceId:'hf_alpha',spokenVolume:.4,spokenAssets:assets,durationMs:3000,title:'Old'};
 const timer=functionalTemplateConfig('TIMER',{title:'Edited',durationMs:5000,mode:'COUNTDOWN'},speech);
 assert.equal(timer.title,'Edited');assert.equal(timer.durationMs,5000);assert.equal(timer.spokenVoiceId,'hf_alpha');assert.equal(timer.spokenVolume,.4);assert.deepEqual(timer.spokenAssets,assets);
 const loop=functionalTemplateConfig('REPETITION_LOOP',{title:'Loop',phaseAText:'Inhale',phaseADurationMs:2000,phaseBText:'Exhale',phaseBDurationMs:3000,repetitions:2},speech);
 assert.deepEqual(loop.spokenAssets,assets);assert.equal(loop.spokenCuesEnabled,true);
});
