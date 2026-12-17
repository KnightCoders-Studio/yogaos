import test from 'node:test';
import assert from 'node:assert/strict';
import {TimerElementConfigSchema,planFunctionalCues,timerCueSpeechText,missingFunctionalCueTexts} from '../dist/index.js';
const counter=(seconds,extra={})=>TimerElementConfigSchema.parse({title:'Counter',mode:'COUNT_UP',durationMs:seconds*1000,spokenCuesEnabled:true,...extra});
test('each second of a counter gets one count including the last count',()=>{
 const cues=planFunctionalCues(counter(7));
 assert.deepEqual(cues.map(c=>c.text),['1','2','3','4','5','6','7']);
 assert.deepEqual(cues.map(c=>c.offsetMs),[0,1000,2000,3000,4000,5000,6000]);
 assert.ok(cues.every(c=>c.windowMs===1000));
});
test('full countdown is no longer limited to the final five numbers and count-up extends past sixty',()=>{
 const down=planFunctionalCues(counter(12,{mode:'COUNTDOWN',spokenLastN:5}));assert.equal(down.length,12);assert.equal(down[0].text,'12');assert.equal(down.at(-1).text,'1');
 const up=planFunctionalCues(counter(120));assert.equal(up.length,120);assert.deepEqual(up.at(-1),{offsetMs:119000,text:'120',windowMs:1000});
 assert.equal(timerCueSpeechText(up.at(-1).text,'en-us'),'one hundred twenty');
});
test('Begin and Complete share count clips without replacing the first or last number',()=>{
 const cues=planFunctionalCues(counter(3,{announceStart:true,startAnnouncementText:'Begin',announceCompletion:true,completionText:'Complete'}));
 assert.deepEqual(cues.map(c=>timerCueSpeechText(c.text,'en-us')),['Begin. one','two','three. Complete']);
 const single=planFunctionalCues(counter(1,{announceStart:true,announceCompletion:true}));assert.equal(single.length,1);assert.match(single[0].text,/1/);
 assert.equal(missingFunctionalCueTexts(counter(3,{announceStart:true,announceCompletion:true,spokenAssets:[{text:'Begin',mediaAssetId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',durationMs:500}]})).length,3);
});
test('count script uses spoken English words, supports partial seconds, and scales beyond 600 saved counts',()=>{
 assert.equal(timerCueSpeechText('1, 2, 3, 21, 61, 120','en-us'),'one, two, three, twenty-one, sixty-one, one hundred twenty');
 assert.equal(timerCueSpeechText('तीन','hi'),'तीन');
 const partial=planFunctionalCues(counter(2.5));assert.deepEqual(partial.at(-1),{offsetMs:2000,text:'3',windowMs:500});
 const cues=planFunctionalCues(counter(601));assert.equal(cues.length,601);
 const parsed=counter(601,{spokenAssets:cues.map(c=>({text:c.text,mediaAssetId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',durationMs:500}))});
 assert.equal(parsed.spokenAssets.length,601);assert.deepEqual(missingFunctionalCueTexts(parsed),[]);
});
