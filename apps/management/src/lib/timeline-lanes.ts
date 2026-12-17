type Item={id:string;track:string;startMs:number;durationMs:number};
export type TimelineLane={lane:number;laneCount:number};
/** Display-only interval lanes: touching endpoints reuse space, persisted stacking stays intact. */
export function layoutTimelineLanes(items:Item[]):Map<string,TimelineLane>{
 const result=new Map<string,TimelineLane>();
 for(const track of new Set(items.map(item=>item.track))){
  const sorted=items.filter(item=>item.track===track).sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id));
  let cluster:Item[]=[];let clusterEnd=-Infinity;
  const flush=()=>{const ends:number[]=[];const lanes=new Map<string,number>();for(const item of cluster){let lane=ends.findIndex(end=>end<=item.startMs);if(lane<0)lane=ends.length;ends[lane]=item.startMs+item.durationMs;lanes.set(item.id,lane)}for(const item of cluster)result.set(item.id,{lane:lanes.get(item.id)!,laneCount:ends.length});cluster=[]};
  for(const item of sorted){if(cluster.length&&item.startMs>=clusterEnd){flush();clusterEnd=-Infinity}cluster.push(item);clusterEnd=Math.max(clusterEnd,item.startMs+item.durationMs)}
  flush();
 }
 return result;
}
