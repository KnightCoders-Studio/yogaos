import type { AnimatedProperty, TimelineItem, TimelineKeyframe, TimelineTrack } from './schemas.js';

const clamp = (value:number,min:number,max:number) => Math.min(max,Math.max(min,value));
export function trackAcceptsItem(track:TimelineTrack,type:TimelineItem['type']):boolean {
  return (track==='visuals'&&(type==='VISUAL'||type==='TEXT')) ||
    (track==='voiceover'&&type==='VOICEOVER') ||
    (track==='elements'&&(type==='TIMER'||type==='REPETITION_LOOP')) ||
    (track==='supporting_audio'&&type==='SUPPORTING_AUDIO');
}

/** Canonical destination for an item. Rows are insertion targets, not type constraints. */
export function canonicalTrackForItemType(type:TimelineItem['type']):TimelineTrack {
  if(type==='VISUAL'||type==='TEXT') return 'visuals';
  if(type==='VOICEOVER') return 'voiceover';
  if(type==='TIMER'||type==='REPETITION_LOOP') return 'elements';
  return 'supporting_audio';
}

/** Resolves a library asset without changing its semantic media type. */
export function canonicalTrackForMediaAsset(asset:{mediaType?:string;sourceKind?:string;ttsConfig?:unknown;kind?:string}):TimelineTrack|null {
  const kind=String(asset.kind??'').toUpperCase();
  if(kind==='VISUAL'||asset.mediaType==='IMAGE'||asset.mediaType==='VIDEO') return 'visuals';
  if(kind==='TIMER'||kind==='COUNTING'||kind==='REPETITION_LOOP'||kind==='ELEMENT') return 'elements';
  if(kind==='VOICEOVER'||kind==='SCRIPT'||asset.sourceKind==='TTS_GENERATED'||asset.ttsConfig) return 'voiceover';
  if(asset.mediaType==='AUDIO'||kind==='SUPPORTING_AUDIO'||kind==='MUSIC'||kind==='SOUND_EFFECT') return 'supporting_audio';
  return null;
}

export function snapTimelineDropMs(valueMs:number,gridMs:number):number {
  if(!Number.isFinite(valueMs)) return 0;
  const grid=Math.max(1,Math.round(gridMs));
  return Math.max(0,Math.round(valueMs/grid)*grid);
}

export function evaluateKeyframedValue(item:TimelineItem,property:AnimatedProperty,elapsedMs:number,base:number):number {
  const frames=item.keyframes.filter(k=>k.property===property).sort((a,b)=>a.offsetMs-b.offsetMs);
  if(!frames.length)return base;
  const t=clamp(elapsedMs,0,item.durationMs);
  const before=[{offsetMs:0,value:base,easing:'LINEAR' as const},...frames].filter(k=>k.offsetMs<=t).at(-1)!;
  const after=frames.find(k=>k.offsetMs>t);
  if(!after)return before.value;
  const fraction=clamp((t-before.offsetMs)/(after.offsetMs-before.offsetMs),0,1);
  const eased=after.easing==='EASE_IN_OUT'?fraction*fraction*(3-2*fraction):fraction;
  return before.value+(after.value-before.value)*eased;
}

export function evaluateVisualState(item:Extract<TimelineItem,{type:'VISUAL'|'TEXT'}>,elapsedMs:number){
  const config=item.config;
  const frame=config.frame??{x:0,y:0,width:100,height:100};
  const value=(property:AnimatedProperty,base:number)=>evaluateKeyframedValue(item,property,elapsedMs,base);
  const t=clamp(elapsedMs,0,item.durationMs);
  const entrance=config.entrance;
  const exit=config.exit;
  const entering=entrance.type!=='NONE'&&entrance.durationMs>0?t<entrance.durationMs?clamp(t/entrance.durationMs,0,1):1:1;
  const remaining=item.durationMs-t;
  const exiting=exit.type!=='NONE'&&exit.durationMs>0?remaining<exit.durationMs?clamp(remaining/exit.durationMs,0,1):1:1;
  const opacity=clamp(value('opacity',config.opacity),0,1)*(entrance.type==='FADE'||entrance.type==='DISSOLVE'?entering:1)*(exit.type==='FADE'||exit.type==='DISSOLVE'?exiting:1);
  return {
    x:value('x',frame.x),y:value('y',frame.y),width:Math.max(1,value('width',frame.width)),height:Math.max(1,value('height',frame.height)),
    scaleX:Math.max(.01,value('scaleX',config.scaleX))*(entrance.type==='ZOOM'?.75+.25*entering:1)*(exit.type==='ZOOM'?.75+.25*exiting:1),
    scaleY:Math.max(.01,value('scaleY',config.scaleY))*(entrance.type==='ZOOM'?.75+.25*entering:1)*(exit.type==='ZOOM'?.75+.25*exiting:1),
    rotation:value('rotation',config.rotation),opacity,
    translateX:(entrance.type==='SLIDE'?(entering-1)*100:0)+(exit.type==='SLIDE'?(1-exiting)*100:0),
    hidden:config.hidden,zIndex:config.zIndex,
  };
}

export function evaluateAudioVolume(item:Extract<TimelineItem,{type:'VOICEOVER'|'SUPPORTING_AUDIO'}>,elapsedMs:number):number {
  const c=item.config;
  if(c.muted)return 0;
  const t=clamp(elapsedMs,0,item.durationMs);
  const fadeIn=c.fadeInMs>0?clamp(t/c.fadeInMs,0,1):1;
  const fadeOut=c.fadeOutMs>0?clamp((item.durationMs-t)/c.fadeOutMs,0,1):1;
  return clamp(evaluateKeyframedValue(item,'volume',t,c.volume)*fadeIn*fadeOut,0,1);
}

export function addItemKeyframe(item:TimelineItem,keyframe:TimelineKeyframe):TimelineItem {
  return {...item,keyframes:[...item.keyframes,keyframe].sort((a,b)=>a.offsetMs-b.offsetMs)};
}
export function moveItemKeyframe(item:TimelineItem,id:string,offsetMs:number):TimelineItem {
  return {...item,keyframes:item.keyframes.map(k=>k.id===id?{...k,offsetMs:clamp(Math.round(offsetMs),0,item.durationMs)}:k).sort((a,b)=>a.offsetMs-b.offsetMs)};
}
export function removeItemKeyframe(item:TimelineItem,id:string):TimelineItem {
  return {...item,keyframes:item.keyframes.filter(k=>k.id!==id)};
}

export function resizeTimelineItem(item:TimelineItem,durationMs:number):TimelineItem {
  if(item.locked)return item;
  const max=item.type==='VOICEOVER'?3600000:item.type==='TIMER'?7200000:item.type==='SUPPORTING_AUDIO'?14400000:86400000;
  let duration=clamp(Math.round(durationMs),1000,max);
  if(item.type==='REPETITION_LOOP'){
    const config=item.config;
    const repetitions=clamp(Math.round(duration/(config.phaseADurationMs+config.phaseBDurationMs)),1,500);
    duration=repetitions*(config.phaseADurationMs+config.phaseBDurationMs);
    return {...item,durationMs:duration,config:{...config,repetitions},keyframes:item.keyframes.filter(k=>k.offsetMs<=duration)};
  }
  const keyframes=item.keyframes.filter(k=>k.offsetMs<=duration);
  if(item.type==='TIMER')return {...item,durationMs:duration,config:{...item.config,durationMs:duration},keyframes};
  if(item.type==='VOICEOVER'||item.type==='SUPPORTING_AUDIO')return {...item,durationMs:duration,config:{...item.config,assignedDurationMs:duration,fadeInMs:Math.min(item.config.fadeInMs,duration),fadeOutMs:Math.min(item.config.fadeOutMs,duration)},keyframes} as TimelineItem;
  return {...item,durationMs:duration,config:{...item.config,entrance:{...item.config.entrance,durationMs:Math.min(item.config.entrance.durationMs,duration)},exit:{...item.config.exit,durationMs:Math.min(item.config.exit.durationMs,duration)}},keyframes} as TimelineItem;
}
