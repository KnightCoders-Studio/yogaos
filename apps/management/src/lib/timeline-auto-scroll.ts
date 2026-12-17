/** Pixels per second; speed increases as the pointer approaches or passes an edge. */
export function timelineEdgeScrollSpeed(pointerY:number,top:number,bottom:number){
 if(bottom<=top)return 0;
 const zone=Math.min(64,(bottom-top)/3);
 if(pointerY<top+zone)return -900*Math.min(1,Math.max(0,(top+zone-pointerY)/zone));
 if(pointerY>bottom-zone)return 900*Math.min(1,Math.max(0,(pointerY-bottom+zone)/zone));
 return 0;
}

/** Keeps scrolling with a stationary captured pointer; callers supply the timeline scroll container. */
export function startTimelineAutoScroll({getPointerY,getViewport,scrollBy,onScroll,requestFrame,cancelFrame}:{getPointerY:()=>number;getViewport:()=>{top:number;bottom:number};scrollBy:(pixels:number)=>boolean;onScroll:()=>void;requestFrame:(callback:(time:number)=>void)=>number;cancelFrame:(id:number)=>void}){
 let stopped=false;let frame=0;let previous:number|undefined;
 const tick=(time:number)=>{
  if(stopped)return;
  const elapsed=previous===undefined?16:Math.max(0,Math.min(32,time-previous));previous=time;
  const {top,bottom}=getViewport();const pixels=timelineEdgeScrollSpeed(getPointerY(),top,bottom)*elapsed/1000;
  if(pixels&&scrollBy(pixels))onScroll();
  if(!stopped)frame=requestFrame(tick);
 };
 frame=requestFrame(tick);
 return ()=>{stopped=true;cancelFrame(frame)};
}
