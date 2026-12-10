import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { prisma } from '@yogaos/database';
import { instituteResources, InstituteResource } from '@yogaos/contracts';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertAllBranchesAccess, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { CryptoService } from '../../common/services/crypto.service.js';

const external: Record<string, { model: string; label: string; filter: Record<string, unknown> }> = {
  invoices: {model:'taxInvoice',label:'invoiceNumber',filter:{}},
  students: {model:'student',label:'fullName',filter:{deletedAt:null,status:'ACTIVE'}},
  batches: {model:'classBatch',label:'name',filter:{deletedAt:null}},
  instructors: {model:'instructorProfile',label:'displayName',filter:{isActive:true}},
};
const getSpec = (key:string):InstituteResource => {
  if (!Object.prototype.hasOwnProperty.call(instituteResources,key)) throw new NotFoundException('Unknown resource');
  return instituteResources[key]!;
};
const table = (db:any,key:string) => {
  const model=getSpec(key).model;
  return db[model[0]!.toLowerCase()+model.slice(1)];
};
const bad = (message:string):never => {throw new BadRequestException(message);};
export function validateInstituteInput(spec:InstituteResource, raw:unknown, previous?:Record<string,any>) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('Expected an object');
  const body=raw as Record<string,unknown>;
  if (Object.keys(body).some(k=>!spec.fields.some(f=>f.key===k))) return bad('Unknown field');
  const result:Record<string,any>={};
  for(const field of spec.fields){
    const value=Object.prototype.hasOwnProperty.call(body,field.key)?body[field.key]:previous?.[field.key];
    if (value===null || value===undefined || value==='') {
      if(field.required) return bad(`${field.label} is required`);
      result[field.key]=null; continue;
    }
    if(field.type==='int'){
      if(typeof value!=='number'||!Number.isSafeInteger(value)||value<(field.min??0)||value>(field.max??100000000)) return bad(`Invalid ${field.label}`);
      result[field.key]=value;
    }else{
      if(typeof value!=='string'||!value.trim()||value.length>(field.type==='textarea'?20000:2048)) return bad(`Invalid ${field.label}`);
      const str=value.trim();
      if(field.type==='select'&&!field.options?.includes(str)) return bad(`Invalid ${field.label}`);
      if(field.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(str)||!Number.isFinite(Date.parse(str))||new Date(str).toISOString().slice(0,10)!==str)) return bad(`Invalid ${field.label}`);
      if(field.type==='month'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(str)) return bad(`Invalid ${field.label}`);
      if(field.type==='url') {try {if(new URL(str).protocol!=='https:')return bad('Only HTTPS URLs allowed');}catch{return bad('Invalid HTTPS URL');}}
      result[field.key]=str;
    }
    if(previous&&spec.immutable.includes(field.key)&&result[field.key]!==previous[field.key]) return bad(`${field.label} cannot be changed`);
  }
  return result;
}
@Injectable()
export class InstituteService {
  constructor(private readonly crypto:CryptoService){}
  private context(user:AuthenticatedUser,key?:string){
    if(!user.activeTenantId||!user.activeRole)throw new ForbiddenException('Select an institute');
    assertAllBranchesAccess(extractUserBranchScope(user),'Institute-wide management');
    if(key){const spec=getSpec(key);if(!user.effectivePermissions?.some(p=>p===spec.permission))throw new ForbiddenException('Permission required: '+spec.permission);}
    return user.activeTenantId;
  }
  resources(user:AuthenticatedUser){this.context(user);return Object.entries(instituteResources).filter(([,s])=>user.effectivePermissions?.some(p=>p===s.permission)).map(([key,s])=>({key,...s}));}
  async list(user:AuthenticatedUser,key:string,page:number){const tenantId=this.context(user,key);return table(prisma,key).findMany({where:{tenantId},orderBy:{createdAt:'desc'},skip:(page-1)*100,take:100});}
  async options(user:AuthenticatedUser,key:string,fieldKey:string){
    const tenantId=this.context(user,key);const field=getSpec(key).fields.find(f=>f.key===fieldKey&&f.ref);if(!field?.ref)throw new NotFoundException('Unknown reference');
    const ext=external[field.ref];if(field.ref==='invoices'){if(!user.effectivePermissions?.includes('billing:record_payment')&&!user.effectivePermissions?.includes('billing:view_financials'))return [];const rows=await prisma.taxInvoice.findMany({where:{tenantId,status:{notIn:['VOID','CREDITED']}},select:{id:true,invoiceNumber:true,customerName:true},orderBy:{createdAt:'desc'},take:1000});return rows.map(r=>({id:r.id,label:`${r.invoiceNumber} — ${r.customerName}`}));}if(ext)return (prisma as any)[ext.model].findMany({where:{tenantId,...ext.filter},select:{id:true,[ext.label]:true},orderBy:{[ext.label]:'asc'},take:1000}).then((rows:any[])=>rows.map(r=>({id:r.id,label:r[ext.label]})));
    const fields=getSpec(field.ref).fields;const label=fields.find(f=>['name','title','subject','sku'].includes(f.key))?.key;
    const rows=await table(prisma,field.ref).findMany({where:{tenantId},take:1000,orderBy:{createdAt:'desc'}});
    if(field.ref==='enrollments'){
      const students=await prisma.student.findMany({where:{tenantId,id:{in:rows.map((r:any)=>r.studentId)}},select:{id:true,fullName:true}});
      const courses=await table(prisma,'courses').findMany({where:{tenantId,id:{in:rows.map((r:any)=>r.courseId)}},select:{id:true,name:true}});
      return rows.map((r:any)=>({id:r.id,label:`${students.find(s=>s.id===r.studentId)?.fullName??r.studentId} — ${courses.find((c:any)=>c.id===r.courseId)?.name??r.courseId} (${r.status})`}));
    }
    return rows.map((r:any)=>({id:r.id,label:label?r[label]:r.id}));
  }
  private async byId(db:any,tenantId:string,key:string,id:string){
    const ext=external[key];const record=await (ext?db[ext.model]:table(db,key)).findFirst({where:{tenantId,id,...(ext?.filter??{})}});if(!record)throw new NotFoundException(`Referenced ${key} record not found`);return record;
  }
  private async rules(db:any,tenantId:string,key:string,data:Record<string,any>,previous?:any){
    const spec=getSpec(key);for(const f of spec.fields)if(f.ref&&data[f.key])await this.byId(db,tenantId,f.ref,data[f.key]);
    if(['enrollments','programBookings'].includes(key)&&data.invoiceId){const invoice=await this.byId(db,tenantId,'invoices',data.invoiceId);if(data.invoiceId!==previous?.invoiceId&&['VOID','CREDITED'].includes(invoice.status))bad('Cannot link a void or credited invoice');if(invoice.studentId!==data.studentId)bad('Invoice belongs to a different student');const other=key==='enrollments'?'programBookings':'enrollments';if(await table(db,other).count({where:{tenantId,invoiceId:data.invoiceId}}))bad('Invoice is already linked to another booking or enrollment');}
    if(key==='courses'){
      if(data.kind==='YTTC'&&![50,100,200,300,500].includes(data.hours))bad('YTTC hours must be 50, 100, 200, 300 or 500');
      if(previous&&await table(db,'enrollments').count({where:{tenantId,courseId:previous.id,status:{not:'WITHDRAWN'}}})>data.capacity)bad('Capacity below current enrollment count');
    }
    if(['assignments','exams'].includes(key)&&await table(db,'certificates').count({where:{tenantId,rel_enrollmentId:{courseId:data.courseId}}}))bad('Assessment requirements cannot change after certification');
    if(key==='enrollments'){
      const c=await this.byId(db,tenantId,'courses',data.courseId);
      if(!previous&&c.status!=='OPEN')bad('Admissions are not open');
      if(!previous&&data.status!=='ACTIVE')bad('New enrollments must be active');
      if(previous&&previous.status==='COMPLETED'&&data.status!=='COMPLETED')bad('Completed enrollment cannot be reopened');
      if(previous&&await table(db,'certificates').count({where:{tenantId,enrollmentId:previous.id}}))bad('Certified enrollments cannot be edited');
      if(data.status!=='WITHDRAWN'&&await table(db,'enrollments').count({where:{tenantId,courseId:c.id,status:{not:'WITHDRAWN'},...(previous?{id:{not:previous.id}}:{})}})>=c.capacity)bad('Course is full');
      if(data.batchId){const batch=await this.byId(db,tenantId,'batches',data.batchId);const student=await this.byId(db,tenantId,'students',data.studentId);if(batch.branchId!==student.homeBranchId)bad('Batch and student must share a branch');}
    }
    if(['submissions','results','practice'].includes(key)){
      const enrollment=await this.byId(db,tenantId,'enrollments',data.enrollmentId);
      if(enrollment.status==='WITHDRAWN'||await table(db,'certificates').count({where:{tenantId,enrollmentId:enrollment.id}}))bad('Enrollment is closed for assessment changes');
      if(key!=='practice'){
        const record=await this.byId(db,tenantId,key==='results'?'exams':'assignments',data[key==='results'?'examId':'assignmentId']);
        if(record.courseId!==enrollment.courseId)bad('Assessment must belong to the enrolled course');
        if(key==='submissions'&&data.status==='PASSED'){const course=await this.byId(db,tenantId,'courses',enrollment.courseId);if(data.score<course.passPercent)bad('Passing score is below course requirement');}
      }
    }
    if(key==='certificates'){
      const e=await this.byId(db,tenantId,'enrollments',data.enrollmentId);const c=await this.byId(db,tenantId,'courses',e.courseId);const student=await this.byId(db,tenantId,'students',e.studentId);
      if(e.status!=='COMPLETED'||e.trainingMinutes<c.hours*60||e.attendancePercent<c.requiredAttendance)bad('Training hours, attendance or completion requirement not met');
      const exams=await table(db,'exams').findMany({where:{tenantId,courseId:c.id}});const results=await table(db,'results').findMany({where:{tenantId,enrollmentId:e.id}});
      if(exams.some((exam:any)=>!results.some((r:any)=>r.examId===exam.id&&r.score>=c.passPercent)))bad('All exams must be passed');
      if(c.kind==='YTTC'&&(!exams.some((x:any)=>x.kind==='THEORY')||!exams.some((x:any)=>x.kind==='PRACTICAL')||!await table(db,'practice').count({where:{tenantId,enrollmentId:e.id,status:'APPROVED'}})))bad('YTTC requires theory, practical and approved teaching practice');
      const assignments=await table(db,'assignments').findMany({where:{tenantId,courseId:c.id}});const submissions=await table(db,'submissions').findMany({where:{tenantId,enrollmentId:e.id,status:'PASSED'}});
      if(assignments.some((a:any)=>!submissions.some((s:any)=>s.assignmentId===a.id&&s.score>=c.passPercent)))bad('All assignments must be passed');
      if(data.completionDate>new Date().toISOString().slice(0,10))bad('Completion date cannot be in the future');
      const org=await db.organization.findUnique({where:{id:tenantId}});
      Object.assign(data,{number:randomUUID(),studentName:student.fullName,courseName:c.name,trainingHours:c.hours,instituteName:org.name});
    }
    if(key==='programs'){
      if(data.endDate<data.startDate)bad('End date precedes start date');
      if(previous&&await table(db,'programBookings').count({where:{tenantId,programId:previous.id,status:{not:'CANCELLED'}}})>data.capacity)bad('Capacity below booking count');
    }
    if(key==='programBookings'&&data.status!=='CANCELLED'){
      const p=await this.byId(db,tenantId,'programs',data.programId);
      if((!previous||previous.status==='CANCELLED')&&(p.status!=='OPEN'||p.endDate<new Date().toISOString().slice(0,10)))bad('Program bookings closed');
      if(!previous&&data.status!=='CONFIRMED')bad('New booking must be confirmed');
      if(await table(db,'programBookings').count({where:{tenantId,programId:p.id,status:{not:'CANCELLED'},...(previous?{id:{not:previous.id}}:{})}})>=p.capacity)bad('Program is full');
    }
    if(key==='stock'||key==='orders'){
      const p=await this.byId(db,tenantId,'products',data.productId);
      if(key==='orders'&&p.status!=='ACTIVE')bad('Product inactive');
      const balance=await this.stockBalance(db,tenantId,p.id);
      if((key==='orders'||data.kind==='OUT')&&balance<data.quantity)bad('Insufficient inventory');
      if(key==='orders'){
        const total=p.priceMinor*data.quantity;if(total>2147483647)bad('Order total exceeds supported range');
        Object.assign(data,{unitPriceMinor:p.priceMinor,totalMinor:total});
        await table(db,'stock').create({data:{tenantId,productId:p.id,kind:'OUT',quantity:data.quantity,reason:'Store sale'}});
      }
    }
  }
  private async stockBalance(db:any,tenantId:string,productId:string){const rows=await table(db,'stock').groupBy({by:['kind'],where:{tenantId,productId},_sum:{quantity:true}});return rows.reduce((n:number,r:any)=>n+(r.kind==='IN'?1:-1)*(r._sum.quantity??0),0);}
  private async transaction<T>(fn:(db:any)=>Promise<T>):Promise<T>{
    try{return await prisma.$transaction(fn,{isolationLevel:'Serializable'});}catch(e:any){if(e.code==='P2034')throw new ConflictException('Concurrent change detected. Refresh and retry.');if(e.code==='P2002')throw new ConflictException('Duplicate record');if(e.code==='P2003')throw new ConflictException('Record is used by another module');throw e;}
  }
  async save(user:AuthenticatedUser,key:string,body:unknown,id?:string){
    const tenantId=this.context(user,key);const spec=getSpec(key);if(id&&spec.createOnly)bad('This record is immutable');
    return this.transaction(async db=>{const previous=id?await this.byId(db,tenantId,key,id):undefined;const data=validateInstituteInput(spec,body,previous);if(['enrollments','programBookings'].includes(key)&&data.invoiceId!==(previous?.invoiceId??null)&&!user.effectivePermissions?.includes('billing:record_payment'))throw new ForbiddenException('Billing permission required to change invoice link');if(key==='enrollments'&&!user.effectivePermissions?.includes('institute:academics_manage')){if(data.trainingMinutes!==(previous?.trainingMinutes??0)||data.attendancePercent!==(previous?.attendancePercent??0)||(data.status==='COMPLETED'&&previous?.status!=='COMPLETED'))throw new ForbiddenException('Academic permission required for progress or completion');}await this.rules(db,tenantId,key,data,previous);const record=id?await table(db,key).update({where:{id,tenantId},data}):await table(db,key).create({data:{...data,tenantId}});await db.auditLog.create({data:{tenantId,userId:user.id,action:id?'INSTITUTE_UPDATE':'INSTITUTE_CREATE',resourceType:spec.model,resourceId:record.id}});return record;});
  }
  async remove(user:AuthenticatedUser,key:string,id:string){const tenantId=this.context(user,key);if(getSpec(key).createOnly||['staffSalaries','enrollments','programBookings','submissions','results','practice'].includes(key))bad('Historical records cannot be deleted');return this.transaction(async db=>{const previous=await this.byId(db,tenantId,key,id);if(['assignments','exams'].includes(key)&&await table(db,'certificates').count({where:{tenantId,rel_enrollmentId:{courseId:previous.courseId}}}))bad('Assessment requirements cannot change after certification');await table(db,key).delete({where:{id,tenantId}});await db.auditLog.create({data:{tenantId,userId:user.id,action:'INSTITUTE_DELETE',resourceType:getSpec(key).model,resourceId:id}});return {deleted:true};});}
  async reports(user:AuthenticatedUser){const tenantId=this.context(user);if(!user.effectivePermissions?.includes('billing:view_financials'))throw new ForbiddenException('Financial reports permission required');const where={tenantId};const [courses,enrollments,programs,bookings,certificates,products,orders,expenses,salaries]=await Promise.all(['courses','enrollments','programs','programBookings','certificates','products','orders','expenses','staffSalaries'].map(key=>table(prisma,key).count({where})));const [sales,cost,payroll,items]=await Promise.all([table(prisma,'orders').aggregate({where,_sum:{totalMinor:true}}),table(prisma,'expenses').aggregate({where,_sum:{amountMinor:true}}),table(prisma,'staffSalaries').aggregate({where:{...where,status:'PAID'},_sum:{amountMinor:true}}),table(prisma,'products').findMany({where,select:{id:true,name:true,sku:true,reorderLevel:true}})]);const inventory=await Promise.all(items.map(async(p:any)=>({...p,onHand:await this.stockBalance(prisma,tenantId,p.id)})));return {courses,enrollments,programs,bookings,certificates,products,orders,expenses,salaries,storeSalesMinor:sales._sum.totalMinor??0,recordedExpensesMinor:cost._sum.amountMinor??0,paidStaffSalaryMinor:payroll._sum.amountMinor??0,inventory};}
  async verify(number:string){if(!/^[0-9a-f-]{36}$/i.test(number))throw new NotFoundException('Certificate not found');const c=await table(prisma,'certificates').findFirst({where:{number,organization:{deletedAt:null}},select:{number:true,studentName:true,courseName:true,trainingHours:true,instituteName:true,signatureName:true,completionDate:true}});if(!c)throw new NotFoundException('Certificate not found');return c;}
  async publicSite(slug:string){const org=await prisma.organization.findFirst({where:{slug,deletedAt:null},select:{id:true,name:true,slug:true,currency:true}});if(!org)throw new NotFoundException('Institute not found');const tenantId=org.id;const [pages,courses,programs]=await Promise.all([table(prisma,'pages').findMany({where:{tenantId,status:'PUBLISHED'},select:{slug:true,title:true,content:true,imageUrl:true}}),table(prisma,'courses').findMany({where:{tenantId,status:'OPEN'},select:{name:true,kind:true,hours:true,syllabus:true,feeMinor:true,imageUrl:true}}),table(prisma,'programs').findMany({where:{tenantId,status:'OPEN'},select:{name:true,kind:true,location:true,startDate:true,endDate:true,feeMinor:true,imageUrl:true}})]);return {name:org.name,slug:org.slug,currency:org.currency,pages,courses,programs};}
  private async portal(auth?:string){if(!auth?.startsWith('Bearer '))throw new UnauthorizedException('Student sign-in required');const session=await prisma.studentPortalSession.findUnique({where:{tokenHash:this.crypto.hashToken(auth.slice(7))},include:{student:true,organization:true}});if(!session||session.revokedAt||session.expiresAt<new Date()||session.student.deletedAt||session.student.status!=='ACTIVE'||session.organization.deletedAt||session.student.tenantId!==session.tenantId)throw new UnauthorizedException('Student session expired or inactive');return session;}
  async studentOverview(auth?:string){const session=await this.portal(auth);const tenantId=session.tenantId;const studentId=session.studentId;const enrollments=await table(prisma,'enrollments').findMany({where:{tenantId,studentId,status:{not:'WITHDRAWN'},rel_courseId:{kind:session.academyJourney==='student'?{not:'YTTC'}:'YTTC'}}});const ids=enrollments.map((e:any)=>e.id),courseIds=enrollments.map((e:any)=>e.courseId);const [courses,assignments,submissions,exams,results,certificates,programs,bookings,practices]=await Promise.all([table(prisma,'courses').findMany({where:{tenantId,id:{in:courseIds}}}),table(prisma,'assignments').findMany({where:{tenantId,courseId:{in:courseIds}}}),table(prisma,'submissions').findMany({where:{tenantId,enrollmentId:{in:ids}}}),table(prisma,'exams').findMany({where:{tenantId,courseId:{in:courseIds}}}),table(prisma,'results').findMany({where:{tenantId,enrollmentId:{in:ids}}}),table(prisma,'certificates').findMany({where:{tenantId,enrollmentId:{in:ids}}}),table(prisma,'programs').findMany({where:{tenantId,status:'OPEN'}}),table(prisma,'programBookings').findMany({where:{tenantId,studentId}}),table(prisma,'practice').findMany({where:{tenantId,enrollmentId:{in:ids}}})]);return {enrollments,courses,assignments,submissions,exams,results,certificates,programs,bookings,practices};}
  async submit(auth:string|undefined,body:any){const session=await this.portal(auth);const tenantId=session.tenantId;return this.transaction(async db=>{const data=validateInstituteInput(getSpec('submissions'),{assignmentId:body?.assignmentId,enrollmentId:body?.enrollmentId,answer:body?.answer,score:0,status:'SUBMITTED'});const e=await this.byId(db,tenantId,'enrollments',data.enrollmentId);if(e.studentId!==session.studentId||e.status!=='ACTIVE')throw new ForbiddenException('Enrollment not available');const course=await this.byId(db,tenantId,'courses',e.courseId);if((course.kind==='YTTC')!==(session.academyJourney!=='student'))throw new ForbiddenException('Course not available for this account type');await this.rules(db,tenantId,'submissions',data);const previous=await table(db,'submissions').findFirst({where:{tenantId,assignmentId:data.assignmentId,enrollmentId:e.id}});if(previous&&previous.status!=='NEEDS_REVISION')bad('Submission already recorded');const record=previous?await table(db,'submissions').update({where:{id:previous.id,tenantId},data}):await table(db,'submissions').create({data:{...data,tenantId}});await db.auditLog.create({data:{tenantId,action:'STUDENT_SUBMISSION',resourceType:'InstituteSubmission',resourceId:record.id}});return record;});}
  async bookProgram(auth:string|undefined,body:any){const s=await this.portal(auth);return this.transaction(async db=>{const data=validateInstituteInput(getSpec('programBookings'),{programId:body?.programId,studentId:s.studentId,status:'CONFIRMED'});const previous=await table(db,'programBookings').findFirst({where:{tenantId:s.tenantId,programId:data.programId,studentId:s.studentId}});if(previous&&previous.status!=='CANCELLED')bad('Already booked');if(previous?.invoiceId)data.invoiceId=previous.invoiceId;await this.rules(db,s.tenantId,'programBookings',data,previous);const result=previous?await table(db,'programBookings').update({where:{id:previous.id,tenantId:s.tenantId},data}):await table(db,'programBookings').create({data:{...data,tenantId:s.tenantId}});await db.auditLog.create({data:{tenantId:s.tenantId,action:'STUDENT_PROGRAM_BOOKING',resourceType:'InstituteProgramBooking',resourceId:result.id}});return result;});}
  async studentFeedback(auth:string|undefined,body:any){const session=await this.portal(auth);const data=validateInstituteInput(getSpec('feedback'),{studentId:session.studentId,subject:body?.subject,rating:body?.rating,message:body?.message});return this.transaction(async db=>{const record=await table(db,'feedback').create({data:{...data,tenantId:session.tenantId}});await db.auditLog.create({data:{tenantId:session.tenantId,action:'STUDENT_FEEDBACK',resourceType:'InstituteFeedback',resourceId:record.id}});return {id:record.id};});}
  private async teacherContext(user:AuthenticatedUser){
    if(!user.activeTenantId||!user.effectivePermissions?.includes('institute:teach_assigned'))throw new ForbiddenException('Assigned teaching permission required');
    const tenantId=user.activeTenantId;const profile=await prisma.instructorProfile.findFirst({where:{tenantId,userId:user.id,isActive:true}});
    if(!profile)throw new ForbiddenException('Active teacher profile required');return {tenantId,profile,scope:extractUserBranchScope(user)};
  }
  async teaching(user:AuthenticatedUser){
    const {tenantId,profile,scope}=await this.teacherContext(user);const courses=await table(prisma,'courses').findMany({where:{tenantId,instructorId:profile.id}});const ids=courses.map((c:any)=>c.id);
    const enrollments=await table(prisma,'enrollments').findMany({where:{tenantId,courseId:{in:ids},status:{not:'WITHDRAWN'},rel_studentId:{deletedAt:null,...(scope.allBranches?{}:{homeBranchId:{in:scope.allowedBranchIds}})}}});
    const studentIds=enrollments.map((e:any)=>e.studentId),enrollmentIds=enrollments.map((e:any)=>e.id);
    const [students,assignments,exams,submissions,results]=await Promise.all([prisma.student.findMany({where:{tenantId,id:{in:studentIds}},select:{id:true,fullName:true}}),table(prisma,'assignments').findMany({where:{tenantId,courseId:{in:ids}}}),table(prisma,'exams').findMany({where:{tenantId,courseId:{in:ids}}}),table(prisma,'submissions').findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}}}),table(prisma,'results').findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}}})]);return {courses,enrollments,students,assignments,exams,submissions,results};
  }
  async teach(user:AuthenticatedUser,action:string,body:any){
    const {tenantId,profile,scope}=await this.teacherContext(user);if(!body||typeof body!=='object'||Array.isArray(body))bad('Expected an object');
    return this.transaction(async db=>{
      const course=await this.byId(db,tenantId,'courses',String(body?.courseId??''));if(course.instructorId!==profile.id)throw new ForbiddenException('Course is not assigned to you');
      const checkEnrollment=async (id:string)=>{const e=await this.byId(db,tenantId,'enrollments',id);const st=await this.byId(db,tenantId,'students',e.studentId);if(e.courseId!==course.id||(!scope.allBranches&&!scope.allowedBranchIds.includes(st.homeBranchId)))throw new ForbiddenException('Enrollment is outside your assigned scope');if(e.status!=='ACTIVE')bad('Enrollment is not active');return e;};
      let record:any,resourceType:string;
      if(action==='material'){
        if(!scope.allBranches)throw new ForbiddenException('Course-wide material updates require all-branch access');
        const d=validateInstituteInput(getSpec('courses'),{materialUrl:body.materialUrl??null},course);record=await table(db,'courses').update({where:{id:course.id,tenantId},data:{materialUrl:d.materialUrl}});resourceType='InstituteCourse';
      }else if(action==='assignment'){
        if(!scope.allBranches)throw new ForbiddenException('Course-wide assignment creation requires all-branch access');
        if(await table(db,'certificates').count({where:{tenantId,rel_enrollmentId:{courseId:course.id}}}))bad('Cannot add requirements after a certificate has been issued');
        const data=validateInstituteInput(getSpec('assignments'),{courseId:course.id,title:body.title,instructions:body.instructions,dueDate:body.dueDate});record=await table(db,'assignments').create({data:{...data,tenantId}});resourceType='InstituteAssignment';
      }else if(action==='progress'){
        const e=await checkEnrollment(String(body.enrollmentId??''));const data=validateInstituteInput(getSpec('enrollments'),{trainingMinutes:body.trainingMinutes,attendancePercent:body.attendancePercent},e);await this.rules(db,tenantId,'enrollments',data,e);record=await table(db,'enrollments').update({where:{id:e.id,tenantId},data:{trainingMinutes:data.trainingMinutes,attendancePercent:data.attendancePercent}});resourceType='InstituteEnrollment';
      }else if(action==='grade'){
        const previous=await this.byId(db,tenantId,'submissions',String(body.submissionId??''));await checkEnrollment(previous.enrollmentId);const data=validateInstituteInput(getSpec('submissions'),{score:body.score,status:body.status},previous);await this.rules(db,tenantId,'submissions',data,previous);record=await table(db,'submissions').update({where:{id:previous.id,tenantId},data:{score:data.score,status:data.status}});resourceType='InstituteSubmission';
      }else if(action==='examResult'){
        const e=await checkEnrollment(String(body.enrollmentId??''));const data=validateInstituteInput(getSpec('results'),{examId:body.examId,enrollmentId:e.id,score:body.score,remarks:body.remarks??null});await this.rules(db,tenantId,'results',data);const previous=await table(db,'results').findFirst({where:{tenantId,examId:data.examId,enrollmentId:e.id}});record=previous?await table(db,'results').update({where:{id:previous.id,tenantId},data}):await table(db,'results').create({data:{...data,tenantId}});resourceType='InstituteResult';
      }else throw new NotFoundException('Unknown teaching operation');
      await db.auditLog.create({data:{tenantId,userId:user.id,action:'INSTITUTE_TEACH_'+action.toUpperCase(),resourceType,resourceId:record.id}});return record;
    });
  }

}
