export type PlayableFunctionalCue={mediaAssetId:string;offsetMs:number;elapsedMs:number;volume:number;playbackRate?:number};
/** One audio element follows the scheduler, including pause, seek and delayed metadata. */
export class FunctionalCuePlayer{
 private key='';private generation=0;private pending=false;private blocked=false;
 private desired:PlayableFunctionalCue|null=null;private metadata:(()=>void)|null=null;
 private audio:HTMLAudioElement;private onError:(message:string)=>void;
 constructor(audio:HTMLAudioElement,onError:(message:string)=>void){this.audio=audio;this.onError=onError}
 stop(){this.generation++;this.desired=null;this.key='';this.pending=false;this.blocked=false;this.audio.pause();try{this.audio.currentTime=0}catch{}if(this.metadata)this.audio.removeEventListener('loadedmetadata',this.metadata);this.metadata=null}
 sync(cue:PlayableFunctionalCue|null,url?:string){
  if(!cue){this.stop();return}
  if(!url){this.stop();this.onError('Spoken cue audio could not be loaded. Generate speech or check the linked audio asset.');return}
  const key=`${cue.mediaAssetId}:${cue.offsetMs}`;
  if(key!==this.key){this.stop();this.key=key;this.desired=cue;this.audio.src=url;this.audio.volume=cue.volume;
   this.metadata=()=>{this.metadata=null;this.apply()};this.audio.addEventListener('loadedmetadata',this.metadata,{once:true});this.audio.load();
  }else this.desired=cue;
  this.apply();
 }
 private apply(){
  const cue=this.desired;if(!cue||this.audio.readyState<1)return;
  this.audio.volume=cue.volume;
  this.audio.playbackRate=cue.playbackRate??1;
  const target=cue.elapsedMs/1000*(cue.playbackRate??1);
  if(Math.abs(this.audio.currentTime-target)>.2)try{this.audio.currentTime=target}catch{}
  if(!this.audio.paused||this.audio.ended||this.pending||this.blocked)return;
  const generation=this.generation;this.pending=true;
  void this.audio.play().then(()=>{if(generation!==this.generation&&!this.desired)this.audio.pause()}).catch(()=>{if(generation===this.generation){this.blocked=true;this.onError('Speech playback was blocked or failed. Pause and resume to retry, or check browser audio permissions.')}}).finally(()=>{if(generation===this.generation)this.pending=false});
 }
}
