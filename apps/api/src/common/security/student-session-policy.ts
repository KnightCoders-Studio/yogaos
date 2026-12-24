import {prisma} from '@yogaos/database';
import {UnauthorizedException} from '@nestjs/common';
import {isLearningJourney,journeyCourseFilter} from '../guards/academy-role.js';
import {isYttcTrainee} from '../../modules/institute/yttc-trainee.js';
export async function assertStudentSessionOrigin(s:{parentSessionId:string|null;viewerSessionId?:string|null;tenantId:string;studentId:string;academyJourney:string;student:{academyUserId:string|null}}){
 if(!isLearningJourney(s.academyJourney))throw new UnauthorizedException('Invalid student account type');
 // A studio owner looking at the student's dashboard: valid only while that owner is signed in and still owns the studio.
 if(s.viewerSessionId){
  const v=await prisma.session.findUnique({where:{id:s.viewerSessionId},include:{user:{select:{deletedAt:true,memberships:{where:{tenantId:s.tenantId,role:'OWNER',status:'ACTIVE'},select:{id:true}}}}}});
  if(!v||v.portal!=='MANAGEMENT'||v.revokedAt||v.expiresAt<=new Date()||v.user.deletedAt||!v.user.memberships.length)throw new UnauthorizedException('This owner view has ended. Open the dashboard again from the Students page.');
  return;
 }
 if(!s.parentSessionId){
  if(s.student.academyUserId||await prisma.courseApplication.count({where:{tenantId:s.tenantId,studentId:s.studentId}}))throw new UnauthorizedException('Sign in to your Academy account');
  if(s.academyJourney==='student')return;
  // PIN sign-in of a trainee the studio enrolled on a YTTC course: valid only while that enrollment is active.
  if(s.academyJourney==='training'&&await isYttcTrainee(prisma,s.tenantId,s.studentId))return;
  throw new UnauthorizedException('YTTC trainee access is no longer active. Contact your studio.');
 }
 const p=await prisma.session.findUnique({where:{id:s.parentSessionId},include:{user:true}});
 if(!p||p.portal!=='ACADEMY'||p.revokedAt||p.expiresAt<=new Date()||p.user.deletedAt||p.user.academyJourney!==s.academyJourney)throw new UnauthorizedException('Academy session expired. Sign in again.');
 if(s.academyJourney==='student'&&s.student.academyUserId===p.userId)return;
 const application=await prisma.courseApplication.findFirst({where:{tenantId:s.tenantId,studentId:s.studentId,userId:p.userId,status:'CONFIRMED',offering:{course:{kind:journeyCourseFilter(s.academyJourney)}},enrollment:{is:{status:{in:['ACTIVE','COMPLETED']}}}},select:{id:true}});
 if(!application)throw new UnauthorizedException('Course enrollment or account link is no longer active');
}
