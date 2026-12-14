import type { Prisma } from '@yogaos/database';
import type { ClassAttendanceMode } from '@yogaos/contracts';

type ScheduleMembership = {
 tenantId:string; studentId:string; status:string; startDate:Date; expiryDate:Date;
 batchIdSnapshot:string|null; homeBranchId:string|null; isMultiBranchSnapshot:boolean; attendanceModeSnapshot?:ClassAttendanceMode|null;
};

// Read-only schedule: never create bookings, debit credits or expose join URLs.
export function membershipScheduleWhere(m:ScheduleMembership,now:Date,weekly=false):Prisma.ClassSessionInstanceWhereInput|null {
 if(m.status!=='ACTIVE'||m.expiryDate<now||(!m.isMultiBranchSnapshot&&!m.homeBranchId))return null;
 const until=new Date(Math.min(m.expiryDate.getTime(),now.getTime()+(weekly?15:7)*86400000));
 if(m.startDate>until)return null;
 return {
  tenantId:m.tenantId,
  ...(m.attendanceModeSnapshot?{deliveryMode:{in:[m.attendanceModeSnapshot,'HYBRID']}}:{}),
  ...(m.batchIdSnapshot?{batchId:m.batchIdSnapshot}:{}),
  ...(!m.isMultiBranchSnapshot&&m.homeBranchId?{branchId:m.homeBranchId}:{}),
  branch:{isActive:true,deletedAt:null},
  status:{in:weekly?['SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED']:['SCHEDULED','IN_PROGRESS']},
  startTimestamp:{gte:m.startDate,lte:until},
  endTimestamp:{gt:weekly?new Date(now.getTime()-15*86400000):now},
  OR:[{batchId:null},{batch:{tenantId:m.tenantId,status:'ACTIVE',deletedAt:null,courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}],
 };
}
