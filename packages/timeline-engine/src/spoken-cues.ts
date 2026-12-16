import type { TimelineItem, TimerElementConfig, RepetitionLoopElementConfig } from './schemas.js';

export type PlannedSpokenCue={offsetMs:number;text:string;windowMs:number};
const hindi=['','\u090f\u0915','\u0926\u094b','\u0924\u0940\u0928','\u091a\u093e\u0930','\u092a\u093e\u0901\u091a','\u091b\u0939','\u0938\u093e\u0924','\u0906\u0920','\u0928\u094c','\u0926\u0938'];
const numberText=(n:number,language:string)=>language==='hi'&&n<=10?hindi[n]:String(n);

/** Plans cues from item-relative integer milliseconds; no interval callback or accumulated drift. */
export function planFunctionalCues(config:TimerElementConfig|RepetitionLoopElementConfig):PlannedSpokenCue[] {
  if(!config.spokenCuesEnabled)return [];
  const candidates:Array<{offsetMs:number;text:string;priority:number}>=[];
  const add=(offsetMs:number,text:string,priority:number)=>{if(text.trim())candidates.push({offsetMs:Math.round(offsetMs),text:text.trim(),priority})};
  let duration:number;
  if('mode' in config){
    duration=config.durationMs;
    const interval=config.countingIntervalMs;
    if(config.mode==='COUNTDOWN'){
      const total=Math.ceil(duration/interval);
      const start=Math.max(0,total-config.spokenLastN);
      for(let step=start;step<total;step++)add(step*interval,numberText(total-step,config.spokenLanguage),1);
    } else {
      for(let step=1;step<=Math.min(60,Math.floor(duration/interval));step++)add(step*interval,numberText(step,config.spokenLanguage),1);
    }
  } else {
    duration=(config.phaseADurationMs+config.phaseBDurationMs)*config.repetitions;
    const cycle=config.phaseADurationMs+config.phaseBDurationMs;
    for(let rep=0;rep<config.repetitions;rep++){
      const a=config.phaseASpokenText||config.phaseAText;
      const b=config.phaseBSpokenText||config.phaseBText;
      add(rep*cycle,config.announceRepetitions?`${numberText(rep+1,config.spokenLanguage)}. ${a}`:a,1);
      add(rep*cycle+config.phaseADurationMs,b,1);
    }
  }
  if(config.announceStart)add(0,config.startAnnouncementText,2);
  if(config.announceCompletion)add(Math.max(0,duration-1000),config.completionText,3);
  // Highest priority wins at a shared boundary. A cue is stopped before the next cue begins.
  const byOffset=new Map<number,{text:string;priority:number}>();
  for(const cue of candidates){
    if(cue.offsetMs>=duration)continue;
    const prior=byOffset.get(cue.offsetMs);
    if(!prior||cue.priority>=prior.priority)byOffset.set(cue.offsetMs,cue);
  }
  const ordered=[...byOffset.entries()].sort((a,b)=>a[0]-b[0]);
  return ordered.map(([offsetMs,cue],index)=>({offsetMs,text:cue.text,windowMs:(ordered[index+1]?.[0]??duration)-offsetMs}));
}

export function evaluateFunctionalCueAt(item:Extract<TimelineItem,{type:'TIMER'|'REPETITION_LOOP'}>,elapsedMs:number){
  if(elapsedMs<0||elapsedMs>=item.durationMs)return null;
  const plan=planFunctionalCues(item.config);
  const cue=[...plan].reverse().find(c=>c.offsetMs<=elapsedMs);
  if(!cue)return null;
  const asset=item.config.spokenAssets.find(a=>a.text===cue.text);
  if(!asset||elapsedMs>=cue.offsetMs+Math.min(cue.windowMs,asset.durationMs))return null;
  return { ...cue,mediaAssetId:asset.mediaAssetId,durationMs:asset.durationMs,elapsedMs:elapsedMs-cue.offsetMs,volume:item.config.spokenVolume };
}

export function missingFunctionalCueTexts(config:TimerElementConfig|RepetitionLoopElementConfig):string[]{
  const available=new Set(config.spokenAssets.map(a=>a.text));
  return [...new Set(planFunctionalCues(config).map(c=>c.text))].filter(text=>!available.has(text));
}
