export type TimelineOrientation='vertical'|'horizontal';
export const TIMELINE_VIEW_KEY='yogaos:timeline-view';
export const MIN_ZOOM=0.05;export const MAX_ZOOM=140;
export const clampZoom=(zoom:number)=>Math.min(MAX_ZOOM,Math.max(MIN_ZOOM,zoom));
const STEPS=[1,2,5,10,15,30,60,120,300,600,1200,1800,3600];
/** Seconds between two time marks so that labels never touch each other. */
export const rulerStepSeconds=(zoom:number,minPixels:number)=>STEPS.find(step=>step*zoom>=minPixels)??3600;
/** Pixels per second that show the whole class at once. */
export const fitZoom=(totalMs:number,pixels:number)=>clampZoom(Math.max(40,pixels-24)/Math.max(1,totalMs/1000));
/** Opening zoom: a typical step is big enough to read, but a short class still fills the space. */
export function readableZoom(durationsMs:number[],totalMs:number,pixels:number,stepPixels:number){
 const fit=fitZoom(totalMs,pixels);if(!durationsMs.length)return Math.min(20,Math.max(fit,4));
 const sorted=[...durationsMs].sort((a,b)=>a-b);const typical=Math.max(1000,sorted[Math.floor(sorted.length/3)]);
 return clampZoom(Math.min(60,Math.max(fit,stepPixels/(typical/1000))));
}
/** While dragging, a step sticks to the start or end of a neighbour that is only a few pixels away. */
export function magnetDelta(deltaMs:number,startMs:number,endMs:number,edgesMs:number[],reachMs:number){
 let best=deltaMs,distance=reachMs;
 for(const edge of edgesMs)for(const own of [startMs,endMs]){const gap=Math.abs(edge-(own+deltaMs));if(gap<distance){distance=gap;best=edge-own}}
 return best;
}
