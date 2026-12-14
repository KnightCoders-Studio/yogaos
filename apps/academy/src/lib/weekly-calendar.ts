// UTC dates represent calendar day labels only, never session timestamps.
export function localDay(value: string|Date,timezone:string): string {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
 const part=(type:string)=>parts.find(p=>p.type===type)?.value||'';
 return `${part('year')}-${part('month')}-${part('day')}`;
}
export function weekDays(now:Date,timezone:string,offset=0):string[]{
 const day=new Date(`${localDay(now,timezone)}T00:00:00Z`);
 day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7)+offset*7);
 return Array.from({length:7},(_,i)=>{const d=new Date(day);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)});
}
export type CalendarSession = {
 id: string;
 start: string;
 end: string;
 className: string;
 branch: string;
 instructor: string;
 mode: string;
 status: string;
 booked: boolean;
 full: boolean;
 originalDate?: string | null;
 cancellationReason?: string | null;
 bookingStatus?: string | null;
 completionStatus?: string | null;
 waitlisted?: boolean;
 joinToken?: string;
};
export type RecurringTimetable={name:string;className:string;branch:string;days:number[];startTime:string;endTime:string;startDate:string;endDate:string|null};
export type CalendarMembership={id:string;name:string;institute:string;studentId:string;status:string;canOpen:boolean;startDate:string;expiryDate:string;timezone?:string;batch:string|null;timetable?:RecurringTimetable|null;sessions?:CalendarSession[]};
export function entriesForDay(m:CalendarMembership,day:string,now:Date){
 const zone=m.timezone||'Asia/Kolkata';
 const sessions=(m.sessions||[]).filter(s=>localDay(s.start,zone)===day).sort((a,b)=>a.start.localeCompare(b.start));
 const moved=(m.sessions||[]).filter(s=>s.originalDate===day&&localDay(s.start,zone)!==day);
 const t=m.timetable;
 // An actual cancelled or moved session wins over the template. The template is
 // never treated as a booking, a published instance or a class-access token.
 const planned=!sessions.length&&!moved.length&&m.sessions!==undefined&&t&&day>=localDay(now,zone)&&day>=localDay(m.startDate,zone)&&day<=localDay(m.expiryDate,zone)&&day>=t.startDate.slice(0,10)&&(!t.endDate||day<=t.endDate.slice(0,10))&&t.days.includes(new Date(`${day}T00:00:00Z`).getUTCDay())?t:null;
 const restDay=!!t&&day>=localDay(m.startDate,zone)&&day<=localDay(m.expiryDate,zone)&&day>=t.startDate.slice(0,10)&&(!t.endDate||day<=t.endDate.slice(0,10))&&!t.days.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
 return {sessions,planned,moved,restDay};
}
export function calendarStatus(s:CalendarSession,now:Date){
 if(s.status==='CANCELLED')return 'Cancelled';
 if(s.bookingStatus==='LATE_CANCEL')return 'Late cancellation';
 if(s.bookingStatus==='CANCELLED')return 'Booking cancelled';
 if(s.bookingStatus==='NO_SHOW')return 'Missed';
 if(s.completionStatus==='LEFT_EARLY')return 'Left early';
 if(s.completionStatus==='COMPLETED')return 'Attended';
 if(s.bookingStatus==='ATTENDED'){
  if(s.completionStatus==='IN_PROGRESS')return new Date(s.end)>now?'Checked in':'Left early';
  return 'Attended';
 }
 if(s.booked&&new Date(s.end).getTime()+15*60000<=now.getTime())return 'Missed';
 if(s.status==='COMPLETED'||new Date(s.end)<=now)return 'Ended';
 if(s.booked)return s.status==='IN_PROGRESS'||new Date(s.start)<=now?'Live / booked':'Booked';
 if(s.waitlisted)return 'Waitlisted';
 if(s.full)return 'Full';
 return 'Booking required';
}
