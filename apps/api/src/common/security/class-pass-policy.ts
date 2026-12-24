export const ATTENDANCE_GRACE_MS = 15 * 60 * 1000;
/** Joining an online class more than this after its start counts as late. */
export const ONLINE_LATE_AFTER_MS = 10 * 60 * 1000;
/** Audit entry: staff were connected to the video room during the class, so the class really took place online. */
export const ONLINE_CLASS_HELD = 'ONLINE_CLASS_HELD';

/** The video room is open once the teacher starts the class, or at its scheduled time, until it ends. */
export function onlineClassIsOpen(session: { status: string; startTimestamp: Date; endTimestamp: Date }, now: Date) {
  return now < session.endTimestamp &&
    (session.status === 'IN_PROGRESS' || (session.status === 'SCHEDULED' && now >= session.startTimestamp));
}

export function studioCheckInIsOpen(session: { status: string; startTimestamp: Date; endTimestamp: Date }, now: Date) {
  return ['SCHEDULED', 'IN_PROGRESS'].includes(session.status) &&
    now.getTime() >= session.startTimestamp.getTime() - ATTENDANCE_GRACE_MS && now < session.endTimestamp;
}

export function classPassUsable(input:{bookingStatus:string;sessionStatus:string;studentStatus:string;studentDeleted:boolean;organizationDeleted:boolean;start:Date;end:Date},now:Date,forCheckIn=false){
 if(input.studentDeleted||input.organizationDeleted||input.studentStatus!=='ACTIVE'||!['BOOKED','ATTENDED'].includes(input.bookingStatus)||!(forCheckIn?['SCHEDULED','IN_PROGRESS']:['SCHEDULED','IN_PROGRESS','COMPLETED']).includes(input.sessionStatus))return false;
 const t=now.getTime();return t>=input.start.getTime()-15*60000&&t<(input.end.getTime()+(forCheckIn?0:15*60000));
}

/** Client heartbeat indicates connectivity, not verified human participation. */
export function creditedHeartbeatSeconds(previous:Date,now:Date,start:Date,end:Date){
 const from=Math.max(previous.getTime(),start.getTime());const to=Math.min(now.getTime(),end.getTime());
 return now.getTime()-previous.getTime()>90000?0:Math.max(0,Math.floor((to-from)/1000));
}
