'use client';
import {useEffect,useRef} from 'react';
import {evaluateFunctionalCueAt,type TimelineItem} from '@yogaos/timeline-engine';
import {FunctionalCuePlayer} from '../lib/functional-cue-player';
export function FunctionalCueAudio({item,elapsedMs,playing,playbackRate=1,masterVolume=1,assetUrl,onError}:{item:Extract<TimelineItem,{type:'TIMER'|'REPETITION_LOOP'}>;elapsedMs:number;playing:boolean;playbackRate?:number;masterVolume?:number;assetUrl:(id:string)=>string|undefined;onError:(message:string)=>void}){
 const audio=useRef<HTMLAudioElement>(null);const player=useRef<FunctionalCuePlayer|null>(null);const error=useRef(onError);error.current=onError;
 useEffect(()=>{if(!audio.current)return;const current=new FunctionalCuePlayer(audio.current,message=>error.current(message));player.current=current;return()=>{current.stop();player.current=null}},[]);
 const scheduled=playing?evaluateFunctionalCueAt(item,elapsedMs):null;
 const cue=scheduled?{...scheduled,volume:scheduled.volume*masterVolume,playbackRate:(item.type==='TIMER'?Math.min(4,Math.max(1,scheduled.durationMs/scheduled.windowMs)):1)*playbackRate}:null;const url=cue?assetUrl(cue.mediaAssetId):undefined;
 useEffect(()=>{player.current?.sync(cue,url)},[cue?.mediaAssetId,cue?.offsetMs,cue?.elapsedMs,cue?.volume,cue?.playbackRate,url,playing]);
 return <audio ref={audio} preload="auto" onError={()=>error.current('Spoken cue media could not be played. Check its saved audio URL.')}/>;
}
