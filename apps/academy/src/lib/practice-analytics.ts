/** Calendar day streaks (studio local dates) are distinct from backend consecutive-class streaks. */
export type PracticeRecord={sessionDate:string;trackingOutcome:string;attendedMinutes?:number};
export type PracticeDay='attended'|'partial'|'missed'|'none';
const DAY=86400000;
export function dateShift(key:string,offset:number){return new Date(Date.parse(key+'T00:00:00Z')+offset*DAY).toISOString().slice(0,10)}
export function studioDate(now:Date,timezone:string){let formatter:Intl.DateTimeFormat;try{formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'})}catch{formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'})}const p=formatter.formatToParts(now);const part=(type:string)=>p.find(x=>x.type===type)?.value;return `${part('year')}-${part('month')}-${part('day')}`}
export function practiceAnalytics(records:PracticeRecord[],today:string){
 const days=new Map<string,PracticeDay>();let minutes=0;
 const rank={none:0,missed:1,partial:2,attended:3};
 for(const r of records){if(!/^\d{4}-\d{2}-\d{2}$/.test(r.sessionDate)||r.sessionDate>today)continue;const state:PracticeDay=r.trackingOutcome==='ATTEMPTED'?'attended':r.trackingOutcome==='LEFT_EARLY'?'partial':r.trackingOutcome==='MISSED'?'missed':'none';if(state==='none')continue;if(state==='attended'||state==='partial')minutes+=Math.max(0,r.attendedMinutes||0);if(rank[state]>rank[days.get(r.sessionDate)||'none'])days.set(r.sessionDate,state)}
 const attended=[...days].filter(([,v])=>v==='attended').map(([k])=>k).sort();const set=new Set(attended);let best=0,run=0,prev='';for(const d of attended){run=prev&&dateShift(prev,1)===d?run+1:1;best=Math.max(best,run);prev=d}
 let current=0,key=set.has(today)?today:dateShift(today,-1);while(set.has(key)){current++;key=dateShift(key,-1)}
 return {current,best,attendedDays:attended.length,missedDays:[...days.values()].filter(v=>v==='missed').length,partialDays:[...days.values()].filter(v=>v==='partial').length,minutes,calendar:Array.from({length:28},(_,i)=>{const date=dateShift(today,i-27);return {date,state:days.get(date)||'none' as PracticeDay}})};
}
