'use client';

import { useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type { TtsVoiceOption } from '@yogaos/contracts';
import Link from 'next/link';
import { ChevronDown, MousePointerClick } from 'lucide-react';
import { addItemKeyframe, evaluateKeyframedValue, moveItemKeyframe, removeItemKeyframe, resizeTimelineItem, type AnimatedProperty, type TimelineItem } from '@yogaos/timeline-engine';
import { VoiceoverStudioPanel } from './media-library/VoiceoverStudioPanel';
import { AudioWaveform } from './audio-waveform';
import { SpokenFunctionalInspector } from './spoken-functional-inspector';
import { SecondsInput, VideoCutControls } from './asana-media-inspector';

const visualProperties:AnimatedProperty[]=['x','y','width','height','scaleX','scaleY','rotation','opacity'];
const audioProperties:AnimatedProperty[]=['volume'];
const number=(value:unknown,min:number,max:number)=>Math.min(max,Math.max(min,Number(value)||0));
const transitionTypes=['NONE','FADE','DISSOLVE','SLIDE','ZOOM'] as const;

function NumberField({label,value,onChange,min=-10000,max=10000,step=1}:{label:string;value:number;onChange:(value:number)=>void;min?:number;max?:number;step?:number}) {
  const inputRef=useRef<HTMLInputElement>(null);
  const latest=useRef({value,min,max,step,onChange});
  latest.current={value,min,max,step,onChange};
  useEffect(()=>{
    const el=inputRef.current;
    if(!el)return;
    const onWheel=(e:WheelEvent)=>{
      e.preventDefault();
      e.stopPropagation();
      const {value:cur,min:lo,max:hi,step:s,onChange:cb}=latest.current;
      const baseStep=s===1&&hi>=10000?100:s;
      const delta=(e.deltaY<0?1:-1)*baseStep*(e.shiftKey?10:1);
      const next=Math.round((cur+delta)*1000)/1000;
      cb(number(next,lo,hi));
    };
    el.addEventListener('wheel',onWheel,{passive:false});
    return ()=>el.removeEventListener('wheel',onWheel);
  },[]);
  return <label className="block text-xs">{label}<input ref={inputRef} type="number" min={min} max={max} step={step} value={value} onChange={e=>onChange(number(e.target.value,min,max))} className="mt-1 w-full rounded border p-1" /></label>;
}

function RequiredText({label,value,onCommit}:{label:string;value:string;onCommit:(value:string)=>void}) {
  const [draft,setDraft]=useState(value);
  useEffect(()=>setDraft(value),[value]);
  return <label className="block text-xs">{label}<input className="mt-1 w-full rounded border p-1" value={draft} onChange={e=>setDraft(e.target.value)} onBlur={()=>{if(draft.trim())onCommit(draft);else setDraft(value)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} /></label>;
}

const TYPE_NAMES:Record<TimelineItem['type'],string>={VISUAL:'Picture',TEXT:'Text',VOICEOVER:'Voice',TIMER:'Timer',REPETITION_LOOP:'Breathing',SUPPORTING_AUDIO:'Music'};
/** Settings that are rarely needed stay closed until asked for. */
function More({title,children}:{title:string;children:React.ReactNode}){
  return <details className="group rounded-lg border border-stone-200 dark:border-stone-700"><summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:text-stone-200 dark:hover:bg-stone-800 [&::-webkit-details-marker]:hidden">{title}<ChevronDown size={14} className="transition-transform group-open:rotate-180"/></summary><div className="space-y-3 border-t border-stone-100 p-2.5 dark:border-stone-800">{children}</div></details>;
}

export function TimelineToolsInspector({hasSteps=true,item,time,assets,token,tenantId,onChange,onDuplicate,onDelete,onSeek,onAssetSaved}:{
  hasSteps?:boolean;item:TimelineItem|null;time:number;assets:any[];token:string|null;tenantId:string|null;
  onChange:(item:TimelineItem)=>void;onDuplicate:()=>void;onDelete:()=>void;onSeek:(ms:number)=>void;onAssetSaved:(asset:any)=>void;
}) {
  const [property,setProperty]=useState<AnimatedProperty>('x');
  const [showStudio,setShowStudio]=useState(false);
  const [showReplace,setShowReplace]=useState(false);
  const [replaceQuery,setReplaceQuery]=useState('');
  const [voices,setVoices]=useState<TtsVoiceOption[]>([]);
  useEffect(()=>{setShowReplace(false);setReplaceQuery('');},[item?.id]);
  useEffect(()=>{if(!token)return;const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);c.getTtsVoices().then(r=>setVoices(r.voices??[])).catch(()=>setVoices([]));},[token,tenantId]);
  if(!item)return <aside aria-label="Edit panel" className="rounded-xl border border-stone-200 bg-white p-3"><h2 className="text-sm font-semibold">Edit</h2><div className="flex items-center gap-3 py-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><MousePointerClick size={17}/></span><p className="text-xs leading-5 text-stone-500">{hasSteps?'Click any step on the timeline to change its name, time or picture.':'Add a step first. Then click it here to change it.'}</p></div></aside>;
  const config:any=item.config;
  const mediaAsset=assets.find(asset=>asset.id===config.mediaAssetId);
  const mediaDurationMs=Number(mediaAsset?.metadata?.durationMs)||Number(mediaAsset?.durationSeconds)*1000||null;
  const visual=item.type==='VISUAL'||item.type==='TEXT';
  const audio=item.type==='VOICEOVER'||item.type==='SUPPORTING_AUDIO';
  const update=(patch:Record<string,unknown>)=>onChange({...item,config:{...item.config,...patch}} as TimelineItem);
  const frame=config.frame??{x:0,y:0,width:100,height:100};
  const updateFrame=(key:'x'|'y'|'width'|'height',value:number)=>{
    const max=key==='x'?100-frame.width:key==='y'?100-frame.height:key==='width'?100-frame.x:100-frame.y;
    const next={...frame,[key]:number(value,key==='width'||key==='height'?1:0,max)};
    if(config.aspectLocked&&(key==='width'||key==='height')){
      const ratio=frame.width/frame.height;
      if(key==='width')next.height=number(next.width/ratio,1,100-next.y);
      else next.width=number(next.height*ratio,1,100-next.x);
    }
    update({frame:next});
  };
  const field=(label:string,value:number,change:(value:number)=>void,min=-10000,max=10000,step=1)=><NumberField label={label} value={value} onChange={change} min={min} max={max} step={step} />;
  const text=(label:string,value:string,change:(value:string)=>void)=><label className="block text-xs">{label}<input value={value} onChange={e=>change(e.target.value)} className="mt-1 w-full rounded border p-1" /></label>;
  const keyframeProperty=(visual?visualProperties:audio?audioProperties:[]) as AnimatedProperty[];
  const selectedProperty=keyframeProperty.includes(property)?property:keyframeProperty[0];
  const baseValue=(p:AnimatedProperty)=>p==='volume'?config.volume:p==='x'||p==='y'||p==='width'||p==='height'?frame[p]:config[p];
  const currentOffset=Math.max(0,Math.min(item.durationMs,Math.round(time-item.startMs)));
  const addKeyframe=()=>{
    if(!selectedProperty)return;
    onChange(addItemKeyframe(item,{id:crypto.randomUUID(),property:selectedProperty,offsetMs:currentOffset,value:evaluateKeyframedValue(item,selectedProperty,currentOffset,baseValue(selectedProperty)),easing:'LINEAR'}));
  };
  const points=[...item.keyframes].sort((a,b)=>a.offsetMs-b.offsetMs);
  const replaceableAssets=(item.type==='VISUAL'
    ?assets.filter(a=>a.mediaType==='IMAGE'||a.mediaType==='VIDEO')
    :audio
      ?assets.filter(a=>a.mediaType==='AUDIO'||a.mediaType==='VOICEOVER')
      :[]
  ).filter(a=>!replaceQuery.trim()||`${a.title??''} ${a.mediaType??''}`.toLowerCase().includes(replaceQuery.toLowerCase()));
  const replaceWithAsset=(asset:any)=>{
    if(item.type==='VISUAL'){
      update({
        mediaAssetId:asset.id,
        mediaType:asset.mediaType==='VIDEO'?'VIDEO':'IMAGE',
        mediaUrl:asset.url??config.mediaUrl,
        mimeType:asset.mimeType??config.mimeType,
        ...(asset.mediaType==='VIDEO'?{sourceStartMs:0,videoBehavior:config.videoBehavior??'PLAY_ONCE'}:{}),
      });
    }else if(audio){
      const nextDur=Number(asset.metadata?.durationMs)||(asset.durationSeconds?Math.round(Number(asset.durationSeconds)*1000):undefined);
      update({
        mediaAssetId:asset.id,
        ...(nextDur?{audioDurationMs:nextDur}:{}),
      });
    }
    setShowReplace(false);
    setReplaceQuery('');
  };
  return <aside aria-label="Edit panel" className="rounded-xl border border-stone-200 bg-white p-3 text-stone-900">
    <h2 className="text-sm font-semibold">Edit</h2>
    <div className="mt-2 flex items-center justify-between gap-2"><strong className="truncate text-sm">{config.title}</strong><span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600">{item.type==='VISUAL'&&config.mediaType==='VIDEO'?'Video':TYPE_NAMES[item.type]}</span></div>
    <div className="mt-3 flex flex-wrap gap-2 text-xs"><button type="button" className="rounded border px-2 py-1" onClick={()=>onChange({...item,locked:!item.locked})}>{item.locked?'Unlock':'Lock'}</button><button type="button" className="rounded border px-2 py-1" onClick={onDuplicate}>Duplicate</button>{(item.type==='VISUAL'||audio)&&<button type="button" disabled={item.locked} className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer" onClick={()=>setShowReplace(v=>!v)}>{showReplace?'Cancel Replace':'Replace'}</button>}<button type="button" disabled={item.locked} className="rounded border px-2 py-1 text-rose-700 disabled:opacity-40" onClick={onDelete}>Delete</button></div>
    {showReplace&&!item.locked&&(item.type==='VISUAL'||audio)&&(
      <div className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-emerald-950">Replace {item.type==='VISUAL'?'Visual':'Audio'} (keeps all settings)</span>
        </div>
        <input
          type="search"
          value={replaceQuery}
          onChange={e=>setReplaceQuery(e.target.value)}
          placeholder="Search library assets..."
          className="w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs focus:border-emerald-600 focus:outline-none"
        />
        <div className="max-h-40 space-y-1 overflow-y-auto">
          {replaceableAssets.length===0?(
            <p className="py-2 text-center text-stone-500">No matching assets found.</p>
          ):replaceableAssets.map(a=>(
            <button
              key={a.id}
              type="button"
              onClick={()=>replaceWithAsset(a)}
              className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left transition-colors cursor-pointer ${a.id===config.mediaAssetId?'border-emerald-600 bg-emerald-100/70 font-semibold':'border-stone-200 bg-white hover:bg-stone-50'}`}
            >
              <span className="truncate">{a.title}</span>
              <span className="shrink-0 text-[10px] uppercase text-stone-500">{a.mediaType}</span>
            </button>
          ))}
        </div>
      </div>
    )}
    <fieldset disabled={item.locked} className="mt-4 space-y-3 disabled:opacity-50">
      <RequiredText key={item.id+'title'} label="Name" value={config.title??''} onCommit={v=>update({title:v.trim()})}/>
      <div className="grid grid-cols-2 gap-2"><SecondsInput label="Starts at" value={item.startMs} min={0} max={86400} onCommit={v=>onChange({...item,startMs:Math.round(v)})}/><SecondsInput label="Length" value={item.durationMs} min={0} max={14400} onCommit={v=>onChange(resizeTimelineItem(item,v))}/></div>
      {visual&&<>{item.type==='VISUAL'&&config.mediaType==='VIDEO'&&<VideoCutControls item={item} assetDurationMs={mediaDurationMs} onChange={onChange}/>}{item.type==='TEXT'&&<><h3 className="border-b pb-1 text-sm font-semibold">Text</h3><label className="block text-xs">Content<textarea className="mt-1 w-full rounded border p-1" value={config.text} onChange={e=>update({text:e.target.value})}/></label><RequiredText key={item.id+'font'} label="Font family" value={config.fontFamily} onCommit={v=>update({fontFamily:v})}/><div className="grid grid-cols-2 gap-2">{field('Font size',config.fontSize,v=>update({fontSize:v}),8,500)}{field('Weight',config.fontWeight,v=>update({fontWeight:Math.round(v/100)*100}),100,900,100)}{field('Outline width',config.outlineWidth,v=>update({outlineWidth:v}),0,30)}</div><label className="block text-xs">Text color<input type="color" value={config.color} onChange={e=>update({color:e.target.value})} className="w-full"/></label><label className="block text-xs">Alignment<select value={config.textAlign} onChange={e=>update({textAlign:e.target.value})} className="mt-1 w-full rounded border p-1"><option>left</option><option>center</option><option>right</option></select></label><label className="block text-xs"><input type="checkbox" checked={Boolean(config.background)} onChange={e=>update({background:e.target.checked?'#000000':null})}/> Background</label>{config.background&&<input aria-label="Background color" type="color" value={config.background} onChange={e=>update({background:e.target.value})}/>}<label className="block text-xs"><input type="checkbox" checked={Boolean(config.outlineColor)} onChange={e=>update({outlineColor:e.target.checked?'#000000':null})}/> Outline</label>{config.outlineColor&&<input aria-label="Outline color" type="color" value={config.outlineColor} onChange={e=>update({outlineColor:e.target.value})}/>}<label className="block text-xs"><input type="checkbox" checked={config.shadow} onChange={e=>update({shadow:e.target.checked})}/> Shadow</label></>}
        <More title="Position and size"><div className="grid grid-cols-2 gap-2">{(['x','y','width','height'] as const).map(k=><div key={k}>{field(`${k.toUpperCase()} (%)`,frame[k],v=>updateFrame(k,v),k==='width'||k==='height'?1:0,100,.1)}</div>)}{field('Scale X',config.scaleX,v=>update({scaleX:v,scaleY:config.aspectLocked?v:config.scaleY}),.01,20,.01)}{field('Scale Y',config.scaleY,v=>update({scaleY:v,scaleX:config.aspectLocked?v:config.scaleX}),.01,20,.01)}{field('Rotation (deg)',config.rotation,v=>update({rotation:v}),-3600,3600,.1)}{field('Opacity',config.opacity,v=>update({opacity:v}),0,1,.01)}{field('Z-index',config.zIndex,v=>update({zIndex:Math.round(v)}),-1000,1000)}</div>
        <label className="block text-xs"><input type="checkbox" checked={config.aspectLocked} onChange={e=>update({aspectLocked:e.target.checked})}/> Lock aspect ratio</label>
        <label className="block text-xs"><input type="checkbox" checked={config.hidden} onChange={e=>update({hidden:e.target.checked})}/> Hidden</label>
        <div className="flex gap-2 text-xs"><button className="rounded border px-2 py-1" onClick={()=>update({zIndex:Math.min(1000,config.zIndex+1)})}>Bring Forward</button><button className="rounded border px-2 py-1" onClick={()=>update({zIndex:Math.max(-1000,config.zIndex-1)})}>Send Backward</button></div>
        {item.type==='VISUAL'&&<><label className="block text-xs">Fit<select value={config.fit} onChange={e=>update({fit:e.target.value})} className="mt-1 w-full rounded border p-1"><option value="CONTAIN">Contain</option><option value="COVER">Cover</option><option value="STRETCH">Stretch (distorts)</option></select></label><label className="block text-xs">Alignment<select value={config.position} onChange={e=>update({position:e.target.value})} className="mt-1 w-full rounded border p-1">{['CENTER','TOP','BOTTOM','LEFT','RIGHT','TOP_LEFT','TOP_RIGHT','BOTTOM_LEFT','BOTTOM_RIGHT'].map(p=><option key={p}>{p}</option>)}</select></label><div className="grid grid-cols-2 gap-2">{(['top','right','bottom','left'] as const).map(k=><div key={k}>{field(`Crop ${k} (%)`,config.crop?.[k]??0,v=>update({crop:{top:0,right:0,bottom:0,left:0,...config.crop,[k]:v}}),0,99,.1)}</div>)}</div>{text('Caption',config.caption??'',v=>update({caption:v}))}</>}</More>
        <More title="How it appears and leaves">{(['entrance','exit'] as const).map(k=><div key={k} className="grid grid-cols-2 gap-2"><label className="text-xs">{k}<select value={config[k].type} onChange={e=>update({[k]:{...config[k],type:e.target.value}})} className="mt-1 w-full rounded border p-1">{transitionTypes.map(t=><option key={t}>{t}</option>)}</select></label>{field('Duration (ms)',config[k].durationMs,v=>update({[k]:{...config[k],durationMs:Math.round(v)}}),0,Math.min(item.durationMs,60000))}</div>)}</More></>}
      {audio&&<><h3 className="border-b pb-1 text-sm font-semibold">Audio</h3><label className="block text-xs">Source<select value={config.mediaAssetId??''} onChange={e=>update({mediaAssetId:e.target.value||null})} className="mt-1 w-full rounded border p-1"><option value="">No source</option>{assets.filter(a=>a.mediaType==='AUDIO'||a.mediaType==='VOICEOVER').map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select></label><Link className="text-xs text-emerald-700 underline" href="/media-library">Upload or browse audio</Link><div className="grid grid-cols-2 gap-2">{field('Volume',config.volume,v=>update({volume:v}),0,1,.01)}</div><More title="Speed, trim and fade"><div className="grid grid-cols-2 gap-2">{field('Speed',config.playbackSpeed,v=>update({playbackSpeed:v}),.25,4,.05)}{field('Trim start (ms)',config.trimStartMs,v=>update({trimStartMs:Math.round(v)}),0,7200000)}{field('Trim end (ms)',config.trimEndMs,v=>update({trimEndMs:Math.round(v)}),0,7200000)}{field('Fade in (ms)',config.fadeInMs,v=>update({fadeInMs:Math.round(v)}),0,item.durationMs)}{field('Fade out (ms)',config.fadeOutMs,v=>update({fadeOutMs:Math.round(v)}),0,item.durationMs)}</div></More><label className="block text-xs"><input type="checkbox" checked={config.muted} onChange={e=>update({muted:e.target.checked})}/> Mute</label>{item.type==='SUPPORTING_AUDIO'&&<><label className="block text-xs"><input type="checkbox" checked={config.loop} onChange={e=>update({loop:e.target.checked})}/> Loop</label><label className="block text-xs"><input type="checkbox" checked={config.duckDuringVoiceover} onChange={e=>update({duckDuringVoiceover:e.target.checked})}/> Lower the music while someone speaks</label></>}{item.type==='VOICEOVER'&&<><label className="block text-xs">Language<select value={config.language??''} onChange={e=>update({language:e.target.value,voice:''})} className="mt-1 w-full rounded border p-1"><option value="">Select language</option><option value="en-us">English (US)</option><option value="en-gb">English (UK)</option><option value="hi">Hindi</option><option value="hinglish">Hinglish</option></select></label><label className="block text-xs">Voice<select value={config.voice??''} onChange={e=>update({voice:e.target.value})} className="mt-1 w-full rounded border p-1"><option value="">Select voice</option>{voices.filter(v=>!config.language||v.language===config.language).map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label><button type="button" className="rounded border px-2 py-1 text-xs" onClick={()=>setShowStudio(!showStudio)}>Generate voiceover</button>{showStudio&&token&&<VoiceoverStudioPanel token={token} tenantId={tenantId} canManage compact initialText={config.text} onSaved={asset=>{onAssetSaved(asset);update({mediaAssetId:asset.id,audioDurationMs:asset.metadata?.durationMs??config.audioDurationMs});setShowStudio(false)}}/>}</>}{config.mediaAssetId&&<><AudioWaveform url={assets.find(a=>a.id===config.mediaAssetId)?.url}/><audio controls className="w-full" src={assets.find(a=>a.id===config.mediaAssetId)?.url}/></>}</>}
      {item.type==='TIMER'&&<><h3 className="border-b pb-1 text-sm font-semibold">Timer</h3><label className="block text-xs">Mode<select value={config.mode} onChange={e=>update({mode:e.target.value})} className="mt-1 w-full rounded border p-1"><option value="COUNTDOWN">Countdown</option><option value="COUNT_UP">Count up</option></select></label>{field('Counting interval (ms)',config.countingIntervalMs,v=>update({countingIntervalMs:Math.round(v)}),100,600000)}{text('Display text',config.displayText??'',v=>update({displayText:v}))}<label className="block text-xs"><input type="checkbox" checked={config.participantScreenVisible} onChange={e=>update({participantScreenVisible:e.target.checked})}/> Visible to participants</label></>}
      {item.type==='REPETITION_LOOP'&&<><h3 className="border-b pb-1 text-sm font-semibold">Breathing</h3><RequiredText key={item.id+'phaseA'} label="First breath text" value={config.phaseAText} onCommit={v=>update({phaseAText:v})}/><SecondsInput label="First breath length" value={config.phaseADurationMs} min={.5} max={600} onCommit={v=>update({phaseADurationMs:v})}/><RequiredText key={item.id+'phaseB'} label="Second breath text" value={config.phaseBText} onCommit={v=>update({phaseBText:v})}/><SecondsInput label="Second breath length" value={config.phaseBDurationMs} min={.5} max={600} onCommit={v=>update({phaseBDurationMs:v})}/>{field('Rounds',config.repetitions,v=>update({repetitions:Math.round(v)}),1,500)}<label className="block text-xs"><input type="checkbox" checked={config.visualCueVisible} onChange={e=>update({visualCueVisible:e.target.checked})}/> Visual cue</label></>}
      {(item.type === 'TIMER' || item.type === 'REPETITION_LOOP') && <SpokenFunctionalInspector item={item} token={token} tenantId={tenantId} voices={voices} assets={assets} onChange={onChange} onAssetSaved={onAssetSaved}/>}
      {!!keyframeProperty.length&&<More title={`Movement over time${item.keyframes.length?` (${item.keyframes.length})`:""}`}><div className="flex gap-1"><select aria-label="Animated property" value={selectedProperty} onChange={e=>setProperty(e.target.value as AnimatedProperty)} className="min-w-0 flex-1 rounded border p-1 text-xs">{keyframeProperty.map(p=><option key={p}>{p}</option>)}</select><button type="button" onClick={addKeyframe} disabled={item.keyframes.length>=500} className="rounded border px-2 text-xs disabled:opacity-40">+ At red line</button></div><div className="flex gap-2 text-xs"><button type="button" onClick={()=>{const p=points.filter(k=>k.offsetMs<currentOffset).at(-1);if(p)onSeek(item.startMs+p.offsetMs)}}>Previous</button><button type="button" onClick={()=>{const p=points.find(k=>k.offsetMs>currentOffset);if(p)onSeek(item.startMs+p.offsetMs)}}>Next</button></div>{points.map(k=><div key={k.id} className="rounded border p-2 text-xs"><b>{k.property}</b><div className="grid grid-cols-2 gap-1">{field('Offset (ms)',k.offsetMs,v=>onChange(moveItemKeyframe(item,k.id,v)),0,item.durationMs)}{field('Value',k.value,v=>onChange({...item,keyframes:item.keyframes.map(x=>x.id===k.id?{...x,value:v}:x)}),-10000,10000,.01)}</div><select aria-label="Keyframe easing" value={k.easing} onChange={e=>onChange({...item,keyframes:item.keyframes.map(x=>x.id===k.id?{...x,easing:e.target.value as typeof x.easing}:x)})} className="rounded border p-1"><option value="LINEAR">Linear</option><option value="EASE_IN_OUT">Ease in/out</option></select><button type="button" onClick={()=>onChange(removeItemKeyframe(item,k.id))} className="ml-2 text-rose-700">Remove</button></div>)}</More>}
    </fieldset>
  </aside>;
}
