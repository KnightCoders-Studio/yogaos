import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRepetitionLoopTotalMs,
  validateVoiceoverTiming,
  validateRepetitionLoopTiming,
  validateAndNormalizeElementConfig,
  calculateTimelineDurationMs,
  instantiateElementTemplate,
  evaluateRepetitionLoopAt,
  TimelineDocumentV2Schema,
  evaluateTimelineAt,
  moveItems,
  rippleDelete,
  nextVisualStartMs,
  arrangeVisualsSequentially,
  serializeTimeline,
  deserializeTimeline,
  normalizeTimeline,
  PlaybackClock,
  instantiateActivityTimeline,
  createImmutableTimelineSnapshot,
  navigateTimelineActivityAt,
  extendTimelineAt,
  trackAcceptsItem,
  evaluateKeyframedValue,
  evaluateVisualState,
  evaluateAudioVolume,
  addItemKeyframe,
  moveItemKeyframe,
  resizeTimelineItem,
  recordTimelineEdit,
  undoTimelineEdit,
  redoTimelineEdit,
  canonicalTrackForItemType,
  canonicalTrackForMediaAsset,
  snapTimelineDropMs,
} from '../dist/index.js';

test('canonical routing ignores the visible row and preserves semantic categories',()=>{
 assert.equal(canonicalTrackForItemType('VISUAL'),'visuals');
 assert.equal(canonicalTrackForItemType('TEXT'),'visuals');
 assert.equal(canonicalTrackForItemType('VOICEOVER'),'voiceover');
 assert.equal(canonicalTrackForItemType('TIMER'),'elements');
 assert.equal(canonicalTrackForItemType('REPETITION_LOOP'),'elements');
 assert.equal(canonicalTrackForItemType('SUPPORTING_AUDIO'),'supporting_audio');
 assert.equal(canonicalTrackForMediaAsset({mediaType:'IMAGE'}),'visuals');
 assert.equal(canonicalTrackForMediaAsset({mediaType:'AUDIO',sourceKind:'TTS_GENERATED'}),'voiceover');
 assert.equal(canonicalTrackForMediaAsset({mediaType:'AUDIO',sourceKind:'UPLOAD'}),'supporting_audio');
 assert.equal(canonicalTrackForMediaAsset({kind:'TIMER'}),'elements');
 assert.equal(canonicalTrackForMediaAsset({mediaType:'DOCUMENT'}),null);
});
test('drop timestamp preserves offset and applies only the configured snap grid',()=>{
 const raw=12345-230;
 assert.equal(snapTimelineDropMs(raw,1000),12000);
 assert.equal(snapTimelineDropMs(raw,100),12100);
 assert.equal(snapTimelineDropMs(-10,1000),0);
});

test('three added videos can play in order instead of hiding each other',()=>{
 const doc=normalizeTimeline({schemaVersion:2,groups:[],items:[1,2,3].map((n,index)=>({
  id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,
  type:'VISUAL',track:'visuals',laneIndex:index,startMs:0,durationMs:10000,
  config:{title:`Video ${n}`,mediaAssetId:'00000000-0000-4000-8000-000000000099',mediaType:'VIDEO'}
 })),totalDurationMs:0});
 assert.equal(nextVisualStartMs(doc),10000);
 const arranged=arrangeVisualsSequentially(doc);
 assert.deepEqual(arranged.items.map(item=>item.startMs),[0,10000,20000]);
 assert.equal(arranged.totalDurationMs,30000);
 assert.deepEqual([5000,15000,25000].map(time=>evaluateTimelineAt(arranged,time).activeVisuals.map(item=>item.config.title)),[['Video 1'],['Video 2'],['Video 3']]);
 assert.equal(nextVisualStartMs(arranged),30000);
});

test('repetition loop duration equals (phaseA + phaseB) * repetitions', () => {
  // UP 4s + DOWN 4s x 15 reps = 120s (120000ms)
  assert.equal(calculateRepetitionLoopTotalMs(4000, 4000, 15), 120000);
});

test('voiceover timing warns without silent truncation when assigned < audio duration', () => {
  const issues = validateVoiceoverTiming(8000, 12500);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'VOICEOVER_SHORTER_THAN_AUDIO');
  assert.equal(issues[0].severity, 'WARNING');
  assert.equal(validateVoiceoverTiming(12500, 12500).length, 0);
});

test('repetition loop validates spoken cue durations against phase durations', () => {
  const errIssues = validateRepetitionLoopTiming({
    title: 'UP/DOWN',
    phaseAText: 'UP',
    phaseADurationMs: 4000,
    phaseBText: 'DOWN',
    phaseBDurationMs: 4000,
    repetitions: 15,
    visualCueVisible: true,
    spokenCuesEnabled: true,
    phaseAAudioMediaId: '11111111-1111-4111-8111-111111111111',
    phaseAAudioDurationMs: 4500,
    phaseBAudioMediaId: '22222222-2222-4222-8222-222222222222',
    phaseBAudioDurationMs: 3000,
  });
  assert.equal(errIssues.some((i) => i.code === 'PHASE_A_AUDIO_EXCEEDS_PHASE' && i.severity === 'ERROR'), true);
});

test('timeline allows simultaneous overlapping functional elements (timer + repetition loop)', () => {
  const doc = TimelineDocumentV2Schema.parse({
    schemaVersion: 2,
    groups: [],
    items: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        type: 'TIMER',
        track: 'elements',
        laneIndex: 0,
        groupId: null,
        startMs: 0,
        durationMs: 120000,
        config: {
          title: 'Overall Hold Timer',
          durationMs: 120000,
          mode: 'COUNTDOWN',
          participantScreenVisible: true,
        },
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        type: 'REPETITION_LOOP',
        track: 'elements',
        laneIndex: 1,
        groupId: null,
        startMs: 0,
        durationMs: 120000,
        config: {
          title: 'UP/DOWN',
          phaseAText: 'UP',
          phaseADurationMs: 4000,
          phaseBText: 'DOWN',
          phaseBDurationMs: 4000,
          repetitions: 15,
          visualCueVisible: true,
          spokenCuesEnabled: false,
        },
      },
    ],
    totalDurationMs: 120000,
  });

  assert.equal(calculateTimelineDurationMs(doc.items), 120000);
});

test('instantiateElementTemplate creates independent copy without mutating original', () => {
  const normalized = validateAndNormalizeElementConfig('REPETITION_LOOP', {
    title: 'UP/DOWN',
    phaseAText: 'UP',
    phaseADurationMs: 4000,
    phaseBText: 'DOWN',
    phaseBDurationMs: 4000,
    repetitions: 15,
  });
  assert.equal(normalized.defaultDurationMs, 120000);

  const item = instantiateElementTemplate({
    newItemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    templateId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    elementType: 'REPETITION_LOOP',
    config: normalized.config,
    startMs: 5000,
  });

  item.config.repetitions = 5;
  assert.equal(normalized.config.repetitions, 15);
});

test('evaluateRepetitionLoopAt computes exact phase and repetition transitions', () => {
  const cfg = {
    phaseAText: 'UP',
    phaseADurationMs: 4000,
    phaseBText: 'DOWN',
    phaseBDurationMs: 4000,
    repetitions: 15,
  };
  const at0 = evaluateRepetitionLoopAt(cfg, 0);
  assert.equal(at0.currentRepetition, 1);
  assert.equal(at0.activePhase, 'A');
  assert.equal(at0.phaseRemainingMs, 4000);

  const at4500 = evaluateRepetitionLoopAt(cfg, 4500);
  assert.equal(at4500.currentRepetition, 1);
  assert.equal(at4500.activePhase, 'B');
  assert.equal(at4500.phaseRemainingMs, 3500);

  const at8000 = evaluateRepetitionLoopAt(cfg, 8000);
  assert.equal(at8000.currentRepetition, 2);
  assert.equal(at8000.activePhase, 'A');

  const atEnd = evaluateRepetitionLoopAt(cfg, 120000);
  assert.equal(atEnd.completed, true);
  assert.equal(atEnd.overallRemainingMs, 0);
});

test('timeline evaluation returns parallel tracks, timer state, group and progress', () => {
  const doc=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',title:'Warmup'}],items:[
    {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',type:'TIMER',track:'elements',groupId:null,startMs:0,durationMs:10000,config:{title:'Timer',durationMs:10000,mode:'COUNT_UP'}},
    {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',type:'REPETITION_LOOP',track:'elements',groupId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',startMs:0,durationMs:8000,config:{title:'Breath',phaseAText:'In',phaseADurationMs:2000,phaseBText:'Out',phaseBDurationMs:2000,repetitions:2}},
    {id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',type:'SUPPORTING_AUDIO',track:'supporting_audio',groupId:null,startMs:0,durationMs:20000,config:{title:'Music',mediaAssetId:'11111111-1111-4111-8111-111111111111',assignedDurationMs:20000}}
  ],totalDurationMs:20000});
  const s=evaluateTimelineAt(doc,2500); assert.equal(s.activeTimers[0].displayMs,2500); assert.equal(s.activeRepetitionLoops[0].state.activePhase,'B'); assert.equal(s.activeSupportingAudio.length,1); assert.equal(s.currentGroup?.title,'Warmup'); assert.equal(s.progress,.125);
});

test('group-aware movement and ripple deletion preserve independent timing',()=>{
 const group='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'; const make=(id,start,groupId=null)=>({id,type:'TIMER',track:'elements',groupId,startMs:start,durationMs:5000,config:{title:'T',durationMs:5000}});
 const doc=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[{id:group,title:'G'}],items:[make('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1000,group),make('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',7000,group),make('cccccccc-cccc-4ccc-8ccc-cccccccccccc',14000)],totalDurationMs:19000});
 const moved=moveItems(doc,['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],2000,'group-aware'); assert.deepEqual(moved.items.map(i=>i.startMs),[3000,9000,14000]);
 const ripple=rippleDelete(doc,['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']); assert.equal(ripple.items.find(i=>i.id==='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').startMs,2000);
 const independent=moveItems(doc,['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],2000,'independent'); assert.equal(independent.items[1].startMs,7000);
});

test('timeline serialization reloads a normalized v2 document',()=>{
 const doc=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[],totalDurationMs:0}); assert.deepEqual(deserializeTimeline(serializeTimeline(doc)),normalizeTimeline(doc));
});

test('legacy documents receive landscape format without changing timeline timing', () => {
  const old = {schemaVersion:2,groups:[],items:[],totalDurationMs:0};
  assert.deepEqual(deserializeTimeline(JSON.stringify(old)).canvas,{width:1920,height:1080});
});

test('composition formats and visual fit survive save, reload and immutable snapshots', () => {
  const visual = {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',type:'VISUAL',track:'visuals',
    groupId:null,startMs:1250,durationMs:8000,config:{title:'Portrait image',mediaAssetId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',mediaType:'IMAGE',fit:'CONTAIN',position:'TOP',frame:{x:10,y:0,width:80,height:100},caption:'Breathe'}};
  for(const canvas of [{width:1920,height:1080},{width:1080,height:1920},{width:1080,height:1080},{width:1440,height:1080},{width:2000,height:1234}]){
    const doc=normalizeTimeline({schemaVersion:2,canvas,groups:[],items:[visual],totalDurationMs:0});
    const restored=deserializeTimeline(serializeTimeline(doc));
    assert.deepEqual(restored.canvas,canvas);
    assert.equal(restored.items[0].startMs,1250);
    assert.equal(restored.totalDurationMs,9250);
    assert.equal(restored.items[0].config.fit,'CONTAIN');
    assert.equal(restored.items[0].config.position,'TOP');
    assert.deepEqual(restored.items[0].config.frame,visual.config.frame);
    assert.deepEqual(createImmutableTimelineSnapshot(doc).canvas,canvas);
    assert.equal(evaluateTimelineAt(restored,2000).activeVisuals.length,1);
  }
});

test('playback clock supports pause, resume, seek and restart from a single wall clock',async()=>{
 const clock=new PlaybackClock(5000); clock.play(); await new Promise(r=>setTimeout(r,25)); const first=clock.positionMs; assert.ok(first>=15&&first<500); clock.pause(); const paused=clock.positionMs; await new Promise(r=>setTimeout(r,20)); assert.equal(clock.positionMs,paused); clock.play(); await new Promise(r=>setTimeout(r,20)); assert.ok(clock.positionMs>paused); clock.seek(3200); assert.ok(clock.positionMs>=3200&&clock.positionMs<3400); clock.restart(); assert.ok(clock.positionMs<100); clock.pause();
});

test('activity import creates new item and group ids while preserving timing and source',()=>{
 const group='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',itemId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const source=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[{id:group,title:'Block'}],items:[{id:itemId,type:'TIMER',track:'elements',groupId:group,startMs:4000,durationMs:5000,config:{title:'Hold',durationMs:5000,mode:'COUNTDOWN'}}],totalDurationMs:9000});const freshIds=["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"];const copy=instantiateActivityTimeline({timeline:source,newId:()=>freshIds.shift(),startMs:20000});assert.notEqual(copy.items[0].id,itemId);assert.notEqual(copy.groups[0].id,group);assert.equal(copy.items[0].startMs,24000);assert.equal(copy.items[0].groupId,copy.groups[0].id);copy.items[0].config.title='changed';assert.equal(source.items[0].config.title,'Hold');
});
test('published timeline snapshots remain isolated from editable drafts',()=>{const draft=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[],totalDurationMs:0});const published=createImmutableTimelineSnapshot(draft);draft.groups.push({id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',title:'Later'});assert.equal(published.groups.length,0)});
test('legacy V1 sequence data remains separate from V2 timeline snapshot contract',()=>{const legacy={steps:[{stepOrder:1,asanaId:'asana-legacy',durationSeconds:30}]};assert.equal(legacy.steps.length,1);const v2=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[],totalDurationMs:0});assert.equal(v2.schemaVersion,2)});
test('conductor navigation and activity extension update functional timer and only the session copy',()=>{const group='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';const doc=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[{id:group,title:'Flow'}],items:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',type:'TIMER',track:'elements',groupId:group,startMs:0,durationMs:5000,config:{title:'Timer',durationMs:5000}},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',type:'TIMER',track:'elements',groupId:null,startMs:5000,durationMs:3000,config:{title:'Next',durationMs:3000}}],totalDurationMs:8000});assert.equal(navigateTimelineActivityAt(doc,1000,'SKIP'),5000);assert.equal(navigateTimelineActivityAt(doc,6000,'PREVIOUS_ACTIVITY'),0);const extended=extendTimelineAt(doc,1000,30000);assert.equal(extended.totalDurationMs,38000);assert.equal(extended.items[0].config.durationMs,35000);assert.equal(extended.items[1].startMs,35000);assert.equal(doc.totalDurationMs,8000)});

const imageId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const mediaId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const frameId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const visual=(overrides={})=>TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[{id:imageId,type:'VISUAL',track:'visuals',startMs:2000,durationMs:8000,config:{title:'Portrait',mediaAssetId:mediaId,mediaType:'IMAGE',...overrides}}],totalDurationMs:0}).items[0];

test('keyframes interpolate in item-relative time and survive serialization, movement and import',()=>{
  let item=visual({frame:{x:10,y:0,width:80,height:100}});
  item=addItemKeyframe(item,{id:frameId,property:'x',offsetMs:4000,value:50,easing:'LINEAR'});
  assert.equal(evaluateKeyframedValue(item,'x',2000,10),30);
  item={...item,keyframes:[{...item.keyframes[0],easing:'EASE_IN_OUT'}]};
  assert.ok(evaluateKeyframedValue(item,'x',1000,10)<20);
  const moved=moveItemKeyframe(item,frameId,6000);
  assert.equal(moved.keyframes[0].offsetMs,6000);
  const doc=normalizeTimeline({schemaVersion:2,groups:[],items:[moved],totalDurationMs:0});
  assert.deepEqual(deserializeTimeline(serializeTimeline(doc)).items[0].keyframes,moved.keyframes);
  assert.equal(moveItems(doc,[imageId],1000).items[0].keyframes[0].offsetMs,6000);
  let count=0;const imported=instantiateActivityTimeline({timeline:doc,newId:()=>`00000000-0000-4000-8000-${String(++count).padStart(12,'0')}`});
  assert.notEqual(imported.items[0].keyframes[0].id,frameId);
  assert.equal(imported.items[0].keyframes[0].offsetMs,6000);
  assert.equal(doc.items[0].keyframes[0].id,frameId);
  assert.equal(resizeTimelineItem(moved,3000).keyframes.length,0);
});

test('track schema rejects invalid drops and accepts text only on visuals',()=>{
  assert.equal(trackAcceptsItem('visuals','TEXT'),true);
  assert.equal(trackAcceptsItem('voiceover','TEXT'),false);
  assert.equal(trackAcceptsItem('elements','VOICEOVER'),false);
  assert.equal(trackAcceptsItem('supporting_audio','SUPPORTING_AUDIO'),true);
  assert.equal(TimelineDocumentV2Schema.safeParse({schemaVersion:2,groups:[],items:[{...visual(),track:'voiceover'}],totalDurationMs:0}).success,false);
});

test('visual transforms, visibility, z-index and transitions evaluate at playhead',()=>{
  const item=visual({frame:{x:10,y:20,width:60,height:40},rotation:30,opacity:.8,zIndex:3,entrance:{type:'SLIDE',durationMs:2000},exit:{type:'FADE',durationMs:2000}});
  assert.equal(evaluateVisualState(item,1000).translateX,-50);
  assert.equal(evaluateVisualState(item,7000).opacity,.4);
  assert.equal(evaluateVisualState(item,3000).rotation,30);
  assert.equal(evaluateVisualState(item,3000).zIndex,3);
  assert.equal(evaluateVisualState({...item,config:{...item.config,hidden:true}},3000).hidden,true);
  const second={...item,id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',config:{...item.config,zIndex:-2}};
  const snap=evaluateTimelineAt(normalizeTimeline({schemaVersion:2,groups:[],items:[item,second],totalDurationMs:0}),3000);
  assert.deepEqual(snap.activeVisuals.map(i=>i.id),[second.id,item.id]);
});

test('text overlay and dissolve persist, audio volume keyframes and fades evaluate',()=>{
  const text=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[{id:imageId,type:'TEXT',track:'visuals',startMs:0,durationMs:5000,config:{title:'Title',text:'Breathe',fontSize:72,background:'#112233',entrance:{type:'DISSOLVE',durationMs:1000}}}],totalDurationMs:0}).items[0];
  assert.equal(evaluateVisualState(text,500).opacity,.5);
  assert.equal(deserializeTimeline(serializeTimeline(normalizeTimeline({schemaVersion:2,groups:[],items:[text],totalDurationMs:0}))).items[0].config.text,'Breathe');
  const audio=TimelineDocumentV2Schema.parse({schemaVersion:2,groups:[],items:[{id:mediaId,type:'SUPPORTING_AUDIO',track:'supporting_audio',startMs:0,durationMs:4000,config:{title:'Music',mediaAssetId:imageId,assignedDurationMs:4000,volume:1,fadeInMs:1000}}],totalDurationMs:0}).items[0];
  assert.equal(evaluateAudioVolume(audio,500),.5);
  assert.equal(evaluateAudioVolume({...audio,keyframes:[{id:frameId,property:'volume',offsetMs:2000,value:0,easing:'LINEAR'}]},2000),0);
});

test('inspector edits record undo and redo without losing keyframes',()=>{
  const initial=normalizeTimeline({schemaVersion:2,groups:[],items:[visual()],totalDurationMs:0});
  const edited=normalizeTimeline({...initial,items:[{...initial.items[0],config:{...initial.items[0].config,opacity:.25}}]});
  const saved=recordTimelineEdit({present:initial,past:[],future:[]},edited);
  assert.equal(saved.present.items[0].config.opacity,.25);
  assert.equal(undoTimelineEdit(saved).present.items[0].config.opacity,1);
  assert.equal(redoTimelineEdit(undoTimelineEdit(saved)).present.items[0].config.opacity,.25);
});

test('locked items resist movement and resize without blocking unlocked group peers',()=>{
  const group='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const first={...visual(),groupId:group,locked:true};
  const second={...visual(),id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',groupId:group};
  const doc=normalizeTimeline({schemaVersion:2,groups:[{id:group,title:'Flow'}],items:[first,second],totalDurationMs:0});
  const moved=moveItems(doc,[second.id],2000,'group-aware');
  assert.equal(moved.items[0].startMs,2000);
  assert.equal(moved.items[1].startMs,4000);
  assert.deepEqual(resizeTimelineItem(first,4000),first);
});
