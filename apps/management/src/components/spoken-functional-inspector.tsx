'use client';
import { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type { TtsVoiceOption } from '@yogaos/contracts';
import { missingFunctionalCueTexts, planFunctionalCues, type TimelineItem } from '@yogaos/timeline-engine';

export function SpokenFunctionalInspector({item,token,tenantId,voices,onChange,onAssetSaved}:{item:Extract<TimelineItem,{type:'TIMER'|'REPETITION_LOOP'}>;token:string|null;tenantId:string|null;voices:TtsVoiceOption[];onChange:(item:TimelineItem)=>void;onAssetSaved:(asset:any)=>void}){
 const config:any=item.config;const [working,setWorking]=useState(false);const [error,setError]=useState('');const [preview,setPreview]=useState<string|null>(null);
 const cues=useMemo(()=>planFunctionalCues(config),[config]);const missing=missingFunctionalCueTexts(config);
 const update=(patch:Record<string,unknown>)=>onChange({...item,config:{...config,...patch}} as TimelineItem);
 const generate=async()=>{
   setError('');if(!token||!tenantId){setError('Select a studio to generate cues');return}
   if(!config.spokenVoiceId){setError('Choose a voice first');return}
   if(!missing.length)return;
   setWorking(true);
   try{
     const c=getApiClient();c.setAuthToken(token);c.setTenantId(tenantId);
     const generated:Array<{text:string;mediaAssetId:string;durationMs:number}>=[];
     for(let index=0;index<missing.length;index+=100){
       const result=await c.generateFunctionalCues({texts:missing.slice(index,index+100),language:config.spokenLanguage,voiceId:config.spokenVoiceId});
       generated.push(...result.assets);
     }
     const saved=await Promise.all(generated.map(async asset=>{const record:any=await c.getMediaAsset(asset.mediaAssetId);onAssetSaved(record);return {text:asset.text,mediaAssetId:asset.mediaAssetId,durationMs:asset.durationMs}}));
     const previous=config.spokenAssets.filter((a:any)=>!saved.some(x=>x.text===a.text));
     update({spokenAssets:[...previous,...saved]});
   }catch(e:any){setError(e.message||'Cue generation failed. Check TTS backend and voice support.')}finally{setWorking(false)}
 };
 return <div className="space-y-2 border-t pt-3 text-xs"><h3 className="font-semibold">Spoken cues</h3><label className="block"><input type="checkbox" checked={config.spokenCuesEnabled} onChange={e=>update({spokenCuesEnabled:e.target.checked})}/> Enable spoken cues</label>
 {config.spokenCuesEnabled&&<><label className="block">Language<select className="mt-1 w-full rounded border p-1" value={config.spokenLanguage} onChange={e=>update({spokenLanguage:e.target.value,spokenVoiceId:'',spokenAssets:[]})}><option value="en-us">English (US)</option><option value="en-gb">English (UK)</option><option value="hi">Hindi</option><option value="hinglish">Hinglish</option></select></label><label className="block">Voice<select className="mt-1 w-full rounded border p-1" value={config.spokenVoiceId} onChange={e=>update({spokenVoiceId:e.target.value,spokenAssets:[]})}><option value="">Choose voice</option>{voices.filter(v=>v.language===config.spokenLanguage).map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label><label className="block">Volume <input aria-label="Cue volume" className="w-full" type="range" min="0" max="1" step="0.05" value={config.spokenVolume} onChange={e=>update({spokenVolume:Number(e.target.value)})}/></label>
 {item.type==='TIMER'?<label className="block">Last countdown numbers <input className="w-full rounded border p-1" type="number" min="1" max="60" value={config.spokenLastN} onChange={e=>update({spokenLastN:Math.max(1,Math.min(60,Number(e.target.value)||1))})}/></label>:<><label className="block">Phase A speech<input className="mt-1 w-full rounded border p-1" value={config.phaseASpokenText} placeholder={config.phaseAText} onChange={e=>update({phaseASpokenText:e.target.value})}/></label><label className="block">Phase B speech<input className="mt-1 w-full rounded border p-1" value={config.phaseBSpokenText} placeholder={config.phaseBText} onChange={e=>update({phaseBSpokenText:e.target.value})}/></label><label className="block"><input type="checkbox" checked={config.announceRepetitions} onChange={e=>update({announceRepetitions:e.target.checked})}/> Announce repetition number</label></>}
 <label className="block"><input type="checkbox" checked={config.announceStart} onChange={e=>update({announceStart:e.target.checked})}/> Start announcement</label>{config.announceStart&&<input aria-label="Start speech" className="w-full rounded border p-1" value={config.startAnnouncementText} onChange={e=>update({startAnnouncementText:e.target.value})}/>}<label className="block"><input type="checkbox" checked={config.announceCompletion} onChange={e=>update({announceCompletion:e.target.checked})}/> Completion announcement</label>{config.announceCompletion&&<input aria-label="Completion speech" className="w-full rounded border p-1" value={config.completionText} onChange={e=>update({completionText:e.target.value})}/>}
 <div>{cues.length} scheduled cues · {missing.length} need audio</div>{cues.some(c=>{const a=config.spokenAssets.find((a:any)=>a.text===c.text);return a&&a.durationMs>c.windowMs})&&<p className="text-amber-700">Some speech is longer than its cue window and will stop at the next cue. Shorten the text or lengthen the phase.</p>}<button type="button" disabled={working||!missing.length} onClick={generate} className="rounded bg-emerald-700 px-2 py-1 text-white disabled:opacity-50">{working?'Generating…':'Generate missing speech'}</button>{error&&<p role="alert" className="text-rose-700">{error}</p>}
 <div className="max-h-32 overflow-auto">{[...new Set(cues.map(c=>c.text))].map(text=><div key={text} className="flex justify-between gap-2 border-b py-1"><span>{text}</span><button type="button" disabled={!config.spokenAssets.some((a:any)=>a.text===text)} className="text-emerald-700 disabled:opacity-40" onClick={()=>setPreview(preview===text?null:text)}>Preview</button></div>)}</div>{preview&&<CueAudio key={preview} text={preview} assetId={config.spokenAssets.find((a:any)=>a.text===preview)?.mediaAssetId} token={token} tenantId={tenantId}/>}</>}
 </div>;
}
function CueAudio({assetId,text,token,tenantId}:{assetId?:string;text:string;token:string|null;tenantId:string|null}){
 const [url,setUrl]=useState('');const [error,setError]=useState('');
 useEffect(()=>{if(!assetId||!token)return;const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);void c.getMediaAsset(assetId).then((a:any)=>setUrl(a.url)).catch((e:any)=>setError(e.message))},[assetId,token,tenantId]);
 return error?<p role="alert">{error}</p>:<audio aria-label={`Preview ${text}`} autoPlay controls src={url} className="w-full"/>;
}
