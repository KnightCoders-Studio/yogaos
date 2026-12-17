import type { TimelineItem, TimerElementConfig, RepetitionLoopElementConfig } from './schemas.js';

export type PlannedSpokenCue={offsetMs:number;text:string;windowMs:number};
const hindi=['','\u090f\u0915','\u0926\u094b','\u0924\u0940\u0928','\u091a\u093e\u0930','\u092a\u093e\u0901\u091a','\u091b\u0939','\u0938\u093e\u0924','\u0906\u0920','\u0928\u094c','\u0926\u0938'];
const numberText=(n:number,language:string)=>language==='hi'&&n<=10?hindi[n]:String(n);

export function timerCueSpeechText(text:string,language:string):string{
 if(!['en-us','en-gb','hinglish'].includes(language))return text;
 const small=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
 const tens=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
 const words=(n:number):string=>n<20?small[n]:n<100?tens[Math.floor(n/10)]+(n%10?`-${small[n%10]}`:''):n<1000?`${small[Math.floor(n/100)]} hundred${n%100?` ${words(n%100)}`:''}`:n<1000000?`${words(Math.floor(n/1000))} thousand${n%1000?` ${words(n%1000)}`:''}`:String(n);
 return text.replace(/\b\d+\b/g,value=>words(Number(value)));
}

/** Plans cues from item-relative integer milliseconds; no interval callback or accumulated drift. */
export function planFunctionalCues(config:TimerElementConfig|RepetitionLoopElementConfig):PlannedSpokenCue[] {
  if(!config.spokenCuesEnabled)return [];
  const candidates:Array<{offsetMs:number;text:string;priority:number}>=[];
  const add=(offsetMs:number,text:string,priority:number)=>{if(text.trim())candidates.push({offsetMs:Math.round(offsetMs),text:text.trim(),priority})};
  let duration:number;
  if('mode' in config){
    duration=config.durationMs;
    const interval=config.countingIntervalMs;
    const total=Math.ceil(duration/interval);
    // Each interval owns one audible count, including the final second.
    // Announcements share that count's audio instead of replacing it.
    return Array.from({length:total},(_,step)=>{
      let text=numberText(config.mode==='COUNTDOWN'?total-step:step+1,config.spokenLanguage);
      if(step===0&&config.announceStart&&config.startAnnouncementText.trim())text=`${config.startAnnouncementText.trim()}. ${text}`;
      if(step===total-1&&config.announceCompletion&&config.completionText.trim())text=`${text}. ${config.completionText.trim()}`;
      return {offsetMs:step*interval,text,windowMs:Math.min(interval,duration-step*interval)};
    });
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
  let resolved=asset;
  // Older saved templates link phase audio directly instead of a generated text map.
  if(!resolved&&item.type==='REPETITION_LOOP'){
    const c=item.config;const cycle=c.phaseADurationMs+c.phaseBDurationMs;
    const phaseB=cue.offsetMs%cycle===c.phaseADurationMs;
    const phaseA=cue.offsetMs%cycle===0;
    const expectedA=c.announceRepetitions?`${numberText(Math.floor(cue.offsetMs/cycle)+1,c.spokenLanguage)}. ${c.phaseASpokenText||c.phaseAText}`:(c.phaseASpokenText||c.phaseAText);
    const id=phaseA&&cue.text===expectedA?c.phaseAAudioMediaId:phaseB&&cue.text===(c.phaseBSpokenText||c.phaseBText)?c.phaseBAudioMediaId:null;
    const duration=phaseA?c.phaseAAudioDurationMs:c.phaseBAudioDurationMs;
    if(id)resolved={text:cue.text,mediaAssetId:id,durationMs:duration??cue.windowMs};
  }
  if(!resolved||elapsedMs>=cue.offsetMs+Math.min(cue.windowMs,resolved.durationMs))return null;
  return { ...cue,mediaAssetId:resolved.mediaAssetId,durationMs:resolved.durationMs,elapsedMs:elapsedMs-cue.offsetMs,volume:item.config.spokenVolume };
}

export function missingFunctionalCueTexts(config:TimerElementConfig|RepetitionLoopElementConfig):string[]{
  const available=new Set(config.spokenAssets.map(a=>a.text));
  return [...new Set(planFunctionalCues(config).map(c=>c.text))].filter(text=>!available.has(text));
}
