import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import {allowsCourse,journeyCourseFilter} from '../../common/guards/academy-role.js';
import {assertStudentSessionOrigin} from '../../common/security/student-session-policy.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { prisma } from '@yogaos/database';
import { instituteResources, InstituteResource } from '@yogaos/contracts';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertAllBranchesAccess, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { InvoicesService } from '../billing/invoices.service.js';
import { isProgramInstructorParticipant } from './event-eligibility.js';
import { markYttcTrainee } from './yttc-trainee.js';
import { yttcProgress } from './yttc-progress.js';
import { sellableUnits, stockFigures } from './shop-stock.js';
import { assertSkuFree, normalizeSku, skuMaker } from './sku.js';
import { SafeUrlSchema } from '@yogaos/contracts';
import { batchHeldByOther, batchOnReturn } from './course-batch.js';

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
/** Today's date (YYYY-MM-DD) in India time, matching how institute dates are entered. */
const instituteToday = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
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
/** Fills the optional product fields the shop needs. */
function productDefaults(data:Record<string,any>){
  data.usage??='SALE';
  data.keepForStudio=data.usage==='BOTH'?data.keepForStudio??0:0;
  data.unit=data.unit?.trim()||'pcs';
  if(data.unit.length>20)bad('Unit can have up to 20 characters');
  for(const key of ['supplier','barcode'] as const){data[key]=data[key]?.trim()||null;if(data[key]&&data[key].length>120)bad('Supplier and barcode can have up to 120 characters');}
  if(data.sku)data.sku=normalizeSku(data.sku);else delete data.sku;
  if(data.imageUrl&&!SafeUrlSchema.safeParse(data.imageUrl).success)bad('Invalid photo address');
  return data;
}
@Injectable()
export class InstituteService {
  constructor(private readonly crypto:CryptoService,private readonly invoices:InvoicesService){}
  private context(user:AuthenticatedUser,key?:string){
    if(!user.activeTenantId||!user.activeRole)throw new ForbiddenException('Select an institute');
    assertAllBranchesAccess(extractUserBranchScope(user),'Institute-wide management');
    if(key){const spec=getSpec(key);if(!user.effectivePermissions?.some(p=>p===spec.permission))throw new ForbiddenException('Permission required: '+spec.permission);}
    return user.activeTenantId;
  }
  resources(user:AuthenticatedUser){this.context(user);return Object.entries(instituteResources).filter(([,s])=>user.effectivePermissions?.some(p=>p===s.permission)).map(([key,s])=>({key,...s}));}
  async academicsWorkspace(user:AuthenticatedUser,courseId?:string){
    const tenantId=this.context(user,'courses');
    const permissions=user.effectivePermissions??[];
    const [categories,courseRows,traineeGroups]=await Promise.all([
      prisma.instituteCourseCategory.findMany({where:{tenantId},orderBy:{name:'asc'}}),
      prisma.instituteCourse.findMany({where:{tenantId},orderBy:{createdAt:'desc'}}),
      prisma.instituteEnrollment.groupBy({by:['courseId','status'],where:{tenantId},_count:{_all:true}}),
    ]);
    // Trainee counts per course for the course cards. "Joined" uses the same rule as seat counting: everyone except WITHDRAWN.
    const courses=courseRows.map(row=>{
      const groups=traineeGroups.filter(g=>g.courseId===row.id);
      const count=(status:string)=>groups.filter(g=>g.status===status).reduce((n,g)=>n+g._count._all,0);
      const total=groups.reduce((n,g)=>n+g._count._all,0);
      return {...row,traineeCounts:{joined:total-count('WITHDRAWN'),active:count('ACTIVE'),completed:count('COMPLETED'),withdrawn:count('WITHDRAWN')}};
    });
    const course=courseId?courses.find(item=>item.id===courseId):undefined;
    if(courseId&&!course)throw new NotFoundException('Course not found');
    if(!course)return {categories,courses,course:null,enrollments:[],assignments:[],submissions:[],exams:[],results:[],practice:[],certificates:[],canBill:permissions.includes('institute:admissions_manage')&&permissions.includes('billing:record_payment')};
    const canManageAdmissions=permissions.includes('institute:admissions_manage');
    const canViewCertificates=permissions.includes('institute:certificates_issue');
    const [enrollments,assignments,exams]=await Promise.all([
      prisma.instituteEnrollment.findMany({where:{tenantId,courseId:course.id},orderBy:{createdAt:'desc'}}),
      prisma.instituteAssignment.findMany({where:{tenantId,courseId:course.id},orderBy:{createdAt:'desc'}}),
      prisma.instituteExam.findMany({where:{tenantId,courseId:course.id},orderBy:{createdAt:'desc'}}),
    ]);
    const enrollmentIds=enrollments.map(row=>row.id);
    const [students,batches,linkedInvoices,submissions,results,practice,certificates]=await Promise.all([
      prisma.student.findMany({where:{tenantId,id:{in:enrollments.map(row=>row.studentId)}},select:{id:true,fullName:true}}),
      prisma.classBatch.findMany({where:{tenantId,id:{in:enrollments.flatMap(row=>row.batchId?[row.batchId]:[])}},select:{id:true,name:true}}),
      canManageAdmissions?prisma.taxInvoice.findMany({where:{tenantId,id:{in:enrollments.flatMap(row=>row.invoiceId?[row.invoiceId]:[])}},select:{id:true,invoiceNumber:true,status:true}}):Promise.resolve([]),
      prisma.instituteSubmission.findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}},orderBy:{createdAt:'desc'}}),
      prisma.instituteResult.findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}},orderBy:{createdAt:'desc'}}),
      prisma.institutePractice.findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}},orderBy:{createdAt:'desc'}}),
      canViewCertificates?prisma.instituteCertificate.findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}},orderBy:{createdAt:'desc'}}):Promise.resolve([]),
    ]);
    const studentNames=new Map(students.map(row=>[row.id,row.fullName]));
    const batchNames=new Map(batches.map(row=>[row.id,row.name]));
    const invoiceLabels=new Map(linkedInvoices.map(row=>[row.id,{number:row.invoiceNumber,status:row.status}]));
    return {
      categories,courses,course,
      enrollments:enrollments.map(row=>{
        const summary={id:row.id,courseId:row.courseId,studentName:studentNames.get(row.studentId)??'Student',batchName:row.batchId?batchNames.get(row.batchId)??null:null,trainingMinutes:row.trainingMinutes,attendancePercent:row.attendancePercent,status:row.status};
        return canManageAdmissions?{...row,...summary,invoiceNumber:row.invoiceId?invoiceLabels.get(row.invoiceId)?.number??null:null,invoiceStatus:row.invoiceId?invoiceLabels.get(row.invoiceId)?.status??null:null}:summary;
      }),
      assignments,submissions,exams,results,practice,certificates,
      canBill:permissions.includes('institute:admissions_manage')&&permissions.includes('billing:record_payment'),
    };
  }
  async trainingInvoices(user:AuthenticatedUser,courseId:string,studentId:string){
    const tenantId=this.context(user,'enrollments');
    const [course,student]=await Promise.all([prisma.instituteCourse.findFirst({where:{tenantId,id:courseId},select:{id:true}}),prisma.student.findFirst({where:{tenantId,id:studentId,deletedAt:null},select:{id:true}})]);
    if(!course||!student)throw new NotFoundException('Course or student not found');
    const invoices=await prisma.taxInvoice.findMany({where:{tenantId,studentId,membershipPlanId:null,studentMembershipId:null,academyCourseApplicationId:null,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['courseId'],equals:courseId}}}},select:{id:true,invoiceNumber:true,status:true,totalAmount:true,balanceDue:true},orderBy:{createdAt:'desc'}});
    return invoices.map(row=>({...row,totalAmount:Number(row.totalAmount),balanceDue:Number(row.balanceDue)}));
  }
  async createTrainingInvoice(user:AuthenticatedUser,courseId:string,studentId:string){
    const tenantId=this.context(user,'enrollments');
    if(!user.effectivePermissions?.includes('billing:record_payment'))throw new ForbiddenException('Billing permission required');
    const [course,student]=await Promise.all([prisma.instituteCourse.findFirst({where:{tenantId,id:courseId}}),prisma.student.findFirst({where:{tenantId,id:studentId,deletedAt:null,status:'ACTIVE'}})]);
    if(!course||!student)throw new NotFoundException('Course or student not found');
    if(course.status!=='OPEN')bad('Course admissions are closed');
    if(course.feeMinor<=0)bad('This course is free and does not need an invoice');
    if(await prisma.instituteEnrollment.count({where:{tenantId,courseId,studentId,status:{not:'WITHDRAWN'}}}))bad('Student is already enrolled');
    if(await prisma.courseApplication.findFirst({where:{tenantId,studentId,status:{in:['APPROVED','CONFIRMED']},offering:{courseId},checkoutInvoice:{is:{status:{not:'VOID'}}}},select:{id:true}}))bad('This student already has an admission invoice for this course. Complete the payment in Admissions.');
    if(await prisma.instituteEnrollment.count({where:{tenantId,courseId,status:{not:'WITHDRAWN'}}})>=course.capacity)bad('Course is full');
    return this.invoices.createInvoice(tenantId,{studentId,branchId:student.homeBranchId,discountAmount:0,notes:`Training fee · ${course.name}`,lineItems:[{description:`Training: ${course.name}`,quantity:1,unitPrice:course.feeMinor/100,discountAmount:0}]},user.id,undefined,undefined,undefined,course.id);
  }
  /** One step for staff: put a studio student on a YTTC course. A paid course gets its fee invoice (due), collected later in Billing. */
  async enrollTrainee(user:AuthenticatedUser,courseId:string,studentId:string){
    const tenantId=this.context(user,'enrollments');
    const [course,student]=await Promise.all([prisma.instituteCourse.findFirst({where:{tenantId,id:courseId}}),prisma.student.findFirst({where:{tenantId,id:studentId,deletedAt:null,status:'ACTIVE'}})]);
    if(!course||!student)throw new NotFoundException('Course or student not found');
    if(course.kind!=='YTTC')bad('Choose a YTTC course');
    if(course.status!=='OPEN')bad('Course admissions are closed');
    const existing=await prisma.instituteEnrollment.findFirst({where:{tenantId,courseId,studentId}});
    if(existing&&existing.status!=='WITHDRAWN')bad('Student is already enrolled in this course');
    if(await prisma.instituteEnrollment.count({where:{tenantId,courseId,status:{not:'WITHDRAWN'}}})>=course.capacity)bad('Course is full');
    let invoiceId:string|null=null;
    if(course.feeMinor>0&&user.effectivePermissions?.includes('billing:record_payment')){
      const open=await prisma.taxInvoice.findFirst({where:{tenantId,studentId,membershipPlanId:null,studentMembershipId:null,academyCourseApplicationId:null,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['courseId'],equals:courseId}}}},select:{id:true}});
      invoiceId=open?.id??(await this.invoices.createInvoice(tenantId,{studentId,branchId:student.homeBranchId,discountAmount:0,notes:`Training fee · ${course.name}`,lineItems:[{description:`Training: ${course.name}`,quantity:1,unitPrice:course.feeMinor/100,discountAmount:0}]},user.id,undefined,undefined,undefined,course.id) as any).id;
    }
    return this.transaction(async db=>{
      if(invoiceId&&await db.instituteEnrollment.count({where:{tenantId,invoiceId,...(existing?{id:{not:existing.id}}:{})}}))invoiceId=null;
      const data={status:'ACTIVE',invoiceId,batchId:await batchOnReturn(db,tenantId,courseId,studentId,existing?.batchId),trainingMinutes:existing?.trainingMinutes??0,attendancePercent:existing?.attendancePercent??0};
      const record=existing?await db.instituteEnrollment.update({where:{id:existing.id},data}):await db.instituteEnrollment.create({data:{...data,tenantId,courseId,studentId}});
      await markYttcTrainee(db,tenantId,studentId,user.id);
      // End open portal logins so the next sign-in opens the YTTC workspace.
      await db.studentPortalSession.updateMany({where:{tenantId,studentId,revokedAt:null,academyJourney:'student'},data:{revokedAt:new Date()}});
      await db.auditLog.create({data:{tenantId,userId:user.id,action:'INSTITUTE_TRAINEE_ENROLLED',resourceType:'InstituteEnrollment',resourceId:record.id}});
      return {enrollmentId:record.id,invoiceId,feeMinor:course.feeMinor};
    });
  }
  private eventsAccess(user:AuthenticatedUser){
    const tenantId=this.context(user);
    const permissions=user.effectivePermissions??[];
    if(!permissions.includes('institute:programs_manage')&&!permissions.includes('institute:admissions_manage'))throw new ForbiddenException('Events permission required');
    return {tenantId,permissions};
  }
  async eventsWorkspace(user:AuthenticatedUser,programId?:string,studentId?:string){
    const {tenantId,permissions}=this.eventsAccess(user);
    const programs=await prisma.instituteProgram.findMany({where:{tenantId},include:{rel_instructorId:{select:{userId:true,displayName:true,user:{select:{email:true,phone:true}}}}},orderBy:{startDate:'desc'}});
    const selected=programId?programs.find(row=>row.id===programId):undefined;
    if(programId&&!selected)throw new NotFoundException('Program not found');
    const canBook=permissions.includes('institute:admissions_manage');
    const [bookings,students,invoices,instructors,activeBookingCount,totalBookingCount]=await Promise.all([
      selected&&canBook?prisma.instituteProgramBooking.findMany({where:{tenantId,programId:selected.id},include:{rel_studentId:{select:{fullName:true}},rel_invoiceId:{select:{invoiceNumber:true,status:true}}},orderBy:{createdAt:'desc'}}):Promise.resolve([]),
      selected&&canBook?prisma.student.findMany({where:{tenantId,deletedAt:null,status:'ACTIVE'},select:{id:true,fullName:true,academyUserId:true,email:true,mobilePhone:true},orderBy:{fullName:'asc'}}):Promise.resolve([]),
      selected&&studentId&&canBook&&permissions.includes('billing:record_payment')?prisma.taxInvoice.findMany({where:{tenantId,studentId,membershipPlanId:null,studentMembershipId:null,academyCourseApplicationId:null,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['programId'],equals:selected.id}}}},select:{id:true,invoiceNumber:true,status:true,totalAmount:true,balanceDue:true},orderBy:{createdAt:'desc'}}):Promise.resolve([]),
      permissions.includes('institute:programs_manage')?prisma.instructorProfile.findMany({where:{tenantId,isActive:true},select:{id:true,displayName:true},orderBy:{displayName:'asc'}}):Promise.resolve([]),
      selected?prisma.instituteProgramBooking.count({where:{tenantId,programId:selected.id,status:{not:'CANCELLED'}}}):Promise.resolve(0),
      selected?prisma.instituteProgramBooking.count({where:{tenantId,programId:selected.id}}):Promise.resolve(0),
    ]);
    return {
      programs:programs.map(({rel_instructorId,...row})=>({...row,instructorName:rel_instructorId?.displayName??null})),
      program:selected?((({rel_instructorId,...row})=>({...row,instructorName:rel_instructorId?.displayName??null}))(selected)):null,
      bookings:bookings.map(({rel_studentId,rel_invoiceId,...row})=>({...row,studentName:rel_studentId.fullName,invoiceNumber:rel_invoiceId?.invoiceNumber??null,invoiceStatus:rel_invoiceId?.status??null})),
      students:students.filter(row=>!isProgramInstructorParticipant(row,selected?.rel_instructorId)).map(({id,fullName,mobilePhone})=>({id,name:fullName,phoneHint:mobilePhone?.slice(-4)??''})),
      invoices:invoices.map(row=>({...row,totalAmount:Number(row.totalAmount),balanceDue:Number(row.balanceDue)})),
      instructors,
      canBill:canBook&&permissions.includes('billing:record_payment'),
      activeBookingCount,totalBookingCount,
    };
  }
  async createProgramInvoice(user:AuthenticatedUser,programId:string,studentId:string){
    const {tenantId,permissions}=this.eventsAccess(user);
    if(!permissions.includes('institute:admissions_manage')||!permissions.includes('billing:record_payment'))throw new ForbiddenException('Admissions and billing permissions required');
    const [program,student]=await Promise.all([
      prisma.instituteProgram.findFirst({where:{tenantId,id:programId},include:{rel_instructorId:{select:{userId:true,displayName:true,user:{select:{email:true,phone:true}}}}}}),
      prisma.student.findFirst({where:{tenantId,id:studentId,deletedAt:null,status:'ACTIVE'}}),
    ]);
    if(!program||!student)throw new NotFoundException('Program or participant not found');
    if(isProgramInstructorParticipant(student,program.rel_instructorId))bad('The assigned instructor cannot join as a participant');
    if(program.status!=='OPEN'||program.endDate<new Date().toISOString().slice(0,10))bad('Program bookings closed');
    if(program.feeMinor<=0)bad('This program is free and does not need an invoice');
    if(await prisma.instituteProgramBooking.count({where:{tenantId,programId,studentId,status:{not:'CANCELLED'}}}))bad('Participant is already booked');
    if(await prisma.instituteProgramBooking.count({where:{tenantId,programId,status:{not:'CANCELLED'}}})>=program.capacity)bad('Program is full');
    return this.invoices.createInvoice(tenantId,{studentId,branchId:student.homeBranchId,discountAmount:0,notes:`Event fee · ${program.name}`,lineItems:[{description:`${program.kind}: ${program.name}`,quantity:1,unitPrice:program.feeMinor/100,discountAmount:0}]},user.id,undefined,undefined,program.id);
  }
  async inventoryCategories(user:AuthenticatedUser){
    const tenantId=this.context(user,'products');
    const categories=await prisma.instituteProductCategory.findMany({where:{tenantId},orderBy:[{sortOrder:'asc'},{name:'asc'}],include:{_count:{select:{products:true}}}});
    return categories.map(category=>({id:category.id,code:category.code,name:category.name,status:category.status,sortOrder:category.sortOrder,productCount:category._count.products}));
  }
  async saveInventoryCategory(user:AuthenticatedUser,raw:unknown,id?:string){
    const tenantId=this.context(user,'products');
    if(!raw||typeof raw!=='object'||Array.isArray(raw))bad('Expected a category');
    const body=raw as Record<string,unknown>;
    if(Object.keys(body).some(key=>!['name','status','sortOrder'].includes(key)))bad('Unknown category field');
    const name=typeof body.name==='string'?body.name.trim().replace(/\s+/g,' '):'';
    const status=body.status??'ACTIVE';
    const sortOrder=body.sortOrder??100;
    if(name.length<2||name.length>80||!['ACTIVE','INACTIVE'].includes(String(status))||typeof sortOrder!=='number'||!Number.isSafeInteger(sortOrder)||sortOrder<0||sortOrder>10000)bad('Invalid category name, status or display order');
    const code=name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,50);
    if(!id&&!code)bad('Category name must contain a letter or number');
    return this.transaction(async db=>{
      const existing=id?await db.instituteProductCategory.findFirst({where:{tenantId,id}}):null;
      if(id&&!existing)throw new NotFoundException('Category not found');
      const all=await db.instituteProductCategory.findMany({where:{tenantId},select:{id:true,name:true,code:true}});
      if(all.some((category:{id:string;name:string})=>category.id!==id&&category.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw new ConflictException('Category name already exists');
      if(!id&&all.some((category:{code:string})=>category.code===code))throw new ConflictException('Category code already exists');
      const category=id?await db.instituteProductCategory.update({where:{tenantId,id},data:{name,status,sortOrder}}):await db.instituteProductCategory.create({data:{tenantId,code,name,status,sortOrder}});
      await db.auditLog.create({data:{tenantId,userId:user.id,action:id?'INVENTORY_CATEGORY_UPDATE':'INVENTORY_CATEGORY_CREATE',resourceType:'InstituteProductCategory',resourceId:category.id}});
      return category;
    });
  }
  async inventorySummary(user:AuthenticatedUser){
    const tenantId=this.context(user,'products');
    const products=await prisma.instituteProduct.findMany({where:{tenantId},orderBy:{createdAt:'desc'}});
    const ids=products.map(product=>product.id);
    const movements=await prisma.instituteStockMovement.groupBy({by:['productId','kind'],where:{tenantId,productId:{in:ids}},_max:{createdAt:true}});
    const stock=await stockFigures(prisma,tenantId);
    const sales=await prisma.instituteStoreOrder.groupBy({by:['productId'],where:{tenantId,status:{in:['CONFIRMED','HANDED_OVER']},paidAt:{gte:new Date(Date.now()-30*86400000)}},_sum:{quantity:true}});
    const sold=new Map(sales.map(row=>[row.productId,row._sum.quantity??0]));
    const lastMovement=new Map<string,Date>();
    for(const movement of movements){const at=movement._max.createdAt;if(at&&at>(lastMovement.get(movement.productId)??new Date(0)))lastMovement.set(movement.productId,at);}
    return products.map(product=>({
      id:product.id,sku:product.sku,name:product.name,category:product.category,
      priceMinor:product.priceMinor,reorderLevel:product.reorderLevel,status:product.status,
      description:product.description,imageUrl:product.imageUrl,usage:product.usage,keepForStudio:product.keepForStudio,
      costMinor:product.costMinor,unit:product.unit,supplier:product.supplier,barcode:product.barcode,sold30Days:sold.get(product.id)??0,
      onHand:stock.get(product.id)?.onHand??0,reserved:stock.get(product.id)?.reserved??0,
      sellable:sellableUnits(product,stock.get(product.id)),
      lowStock:product.status==='ACTIVE'&&(stock.get(product.id)?.onHand??0)<=product.reorderLevel,
      lastMovementAt:lastMovement.get(product.id)?.toISOString()??null,
    }));
  }
  /** A free, readable SKU for the product form. */
  async suggestSku(user:AuthenticatedUser,category:unknown,name:unknown){
    const tenantId=this.context(user,'products');
    return {sku:(await skuMaker(prisma,tenantId))(String(category??''),String(name??''))};
  }
  /** Stock ledger, newest first. */
  async stockLedger(user:AuthenticatedUser,query:Record<string,unknown>){
    const tenantId=this.context(user,'products');const page=Math.max(1,Math.min(10000,Number(query.page)||1));
    const rows=await prisma.instituteStockMovement.findMany({where:{tenantId,...(query.type?{type:String(query.type)}:{}),...(query.productId?{productId:String(query.productId)}:{})},orderBy:{createdAt:'desc'},skip:(page-1)*50,take:51,include:{rel_productId:{select:{name:true,sku:true,unit:true}}}});
    const users=await prisma.user.findMany({where:{id:{in:[...new Set(rows.flatMap(row=>row.userId?[row.userId]:[]))]}},select:{id:true,fullName:true}});
    const names=new Map(users.map(person=>[person.id,person.fullName]));
    return {hasMore:rows.length>50,movements:rows.slice(0,50).map(({rel_productId:product,...row})=>({id:row.id,createdAt:row.createdAt,productId:row.productId,productName:product.name,sku:product.sku,unit:product.unit,kind:row.kind,type:row.type,quantity:row.quantity,reason:row.reason,unitCostMinor:row.unitCostMinor,by:row.userId?names.get(row.userId)??null:null}))};
  }
  /** Receive, write off or count stock. A count records only the difference. */
  async adjustStock(user:AuthenticatedUser,raw:unknown){
    const tenantId=this.context(user,'stock');
    const body=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as Record<string,unknown>;
    const actions:Record<string,{kind:'IN'|'OUT';type:string;label:string}>={
      RECEIVE:{kind:'IN',type:'PURCHASE',label:'Stock received'},SUPPLIER_RETURN:{kind:'OUT',type:'SUPPLIER_RETURN',label:'Returned to supplier'},
      DAMAGE:{kind:'OUT',type:'DAMAGE',label:'Damaged or lost'},STUDIO_USE:{kind:'OUT',type:'STUDIO_USE',label:'Used in the studio'},COUNT:{kind:'IN',type:'COUNT',label:'Stock count'},
    };
    const action=actions[String(body.action)];if(!action)throw new BadRequestException('Choose what happened to the stock');
    const quantity=body.quantity;const counting=action.type==='COUNT';
    if(typeof quantity!=='number'||!Number.isSafeInteger(quantity)||quantity<(counting?0:1)||quantity>100000)throw new BadRequestException(`Enter a whole number from ${counting?0:1} to 100000`);
    const cost=action.type==='PURCHASE'?body.unitCostMinor??null:null;
    if(cost!==null&&(typeof cost!=='number'||!Number.isSafeInteger(cost)||cost<0||cost>100000000))throw new BadRequestException('Enter a valid cost price');
    const note=typeof body.note==='string'?body.note.trim().slice(0,200):'';
    return this.transaction(async db=>{
      const product=await this.byId(db,tenantId,'products',String(body.productId??''));
      const onHand=await this.stockBalance(db,tenantId,product.id);
      const change=counting?quantity-onHand:action.kind==='IN'?quantity:-quantity;
      if(!change)return {onHand,message:`${product.name}: the count matches, nothing to change.`};
      if(onHand+change<0)bad(`Only ${onHand} ${product.unit} on hand`);
      const movement=await db.instituteStockMovement.create({data:{tenantId,productId:product.id,kind:change>0?'IN':'OUT',type:action.type,quantity:Math.abs(change),unitCostMinor:cost,userId:user.id,reason:note?`${action.label} · ${note}`:counting?`${action.label} · ${onHand} → ${quantity}`:action.label}});
      if(cost!==null){
        // Weighted average, so stock bought at different prices is valued fairly.
        const costMinor=product.costMinor===null||onHand<=0?cost:Math.round((product.costMinor*onHand+(cost as number)*change)/(onHand+change));
        await db.instituteProduct.update({where:{id:product.id,tenantId},data:{costMinor}});
      }
      await db.auditLog.create({data:{tenantId,userId:user.id,action:'INVENTORY_STOCK_ADJUST',resourceType:'InstituteStockMovement',resourceId:movement.id}});
      return {onHand:onHand+change,message:`${product.name}: ${onHand+change} ${product.unit} on hand now.`};
    });
  }
  async inventoryProduct(user:AuthenticatedUser,id:string){
    const tenantId=this.context(user,'products');
    const product=await prisma.instituteProduct.findFirst({where:{tenantId,id}});
    if(!product)throw new NotFoundException('Product not found');
    const [movements,movementCount]=await Promise.all([
      prisma.instituteStockMovement.findMany({where:{tenantId,productId:id},orderBy:{createdAt:'desc'},take:200}),
      prisma.instituteStockMovement.count({where:{tenantId,productId:id}}),
    ]);
    const totals=await prisma.instituteStockMovement.groupBy({by:['kind'],where:{tenantId,productId:id},_sum:{quantity:true}});
    const onHand=totals.reduce((n,row)=>n+(row.kind==='IN'?1:-1)*(row._sum.quantity??0),0);
    return {product,onHand,movements,movementCount};
  }
  async inventoryBulk(user:AuthenticatedUser,raw:unknown){
    const tenantId=this.context(user,'products');
    if(!raw||typeof raw!=='object'||Array.isArray(raw))bad('Expected an import request');
    const body=raw as Record<string,unknown>;
    const type=body.type;
    if(type!=='PRODUCTS'&&type!=='STOCK')bad('Choose products or stock movements');
    const sourceRows=body.rows;
    if(!Array.isArray(sourceRows))throw new BadRequestException('Import rows must be an array');
    if(sourceRows.length<1||sourceRows.length>500)bad('Import 1 to 500 rows at a time');
    const seen=new Set<string>(),skus=new Set<string>();
    const rows:Record<string,any>[]=sourceRows.map((item:unknown,index:number)=>{
      if(!item||typeof item!=='object'||Array.isArray(item))bad(`Row ${index+1}: invalid data`);
      const row=item as Record<string,unknown>;
      if(type==='PRODUCTS'){
        if(Object.keys(row).some(key=>!['name','category','priceMinor','reorderLevel','status','openingStock','sku','costMinor','unit','supplier','barcode'].includes(key)))bad(`Row ${index+1}: unknown column`);
        const data=productDefaults(validateInstituteInput(getSpec('products'),{name:row.name,category:row.category,priceMinor:row.priceMinor,reorderLevel:row.reorderLevel??0,status:row.status??'ACTIVE',...Object.fromEntries(['sku','costMinor','unit','supplier','barcode'].filter(key=>row[key]!==undefined&&row[key]!=='').map(key=>[key,row[key]]))}));
        if(data.sku){if(skus.has(data.sku))bad(`Row ${index+1}: SKU ${data.sku} is used twice in the file`);skus.add(data.sku);}
        const openingStock=row.openingStock??0;
        if(typeof openingStock!=='number'||!Number.isSafeInteger(openingStock)||openingStock<0||openingStock>100000)bad(`Row ${index+1}: invalid opening stock`);
        const signature=`${data.name.toLowerCase()}|${data.category}`;
        if(seen.has(signature))bad(`Row ${index+1}: duplicate product in file`);
        seen.add(signature);
        return {...data,openingStock};
      }
      if(Object.keys(row).some(key=>!['sku','kind','quantity','reason'].includes(key)))bad(`Row ${index+1}: unknown column`);
      const sku=typeof row.sku==='string'?row.sku.trim().toUpperCase():'';
      const kind=row.kind;
      const quantity=row.quantity;
      const reason=typeof row.reason==='string'?row.reason.trim():'';
      if(!sku||sku.length>100||!['IN','OUT'].includes(String(kind))||typeof quantity!=='number'||!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!reason||reason.length>2048)bad(`Row ${index+1}: invalid stock movement`);
      return {sku,kind,quantity,reason};
    });
    return this.transaction(async db=>{
      if(type==='PRODUCTS'){
        const codes=[...new Set(rows.map(row=>row.category))];
        const categories=await db.instituteProductCategory.findMany({where:{tenantId,code:{in:codes},status:'ACTIVE'},select:{code:true}});
        const active=new Set(categories.map((category:{code:string})=>category.code));
        for(const code of codes)if(!active.has(code))bad(`Category is unavailable: ${code}`);
        for(const sku of skus)await assertSkuFree(db,tenantId,sku);
        const nextSku=await skuMaker(db,tenantId,skus);
        for(const row of rows){
          const {openingStock,...data}=row;
          const record=await db.instituteProduct.create({data:{...data,sku:data.sku??nextSku(data.category,data.name),tenantId}});
          if(openingStock)await db.instituteStockMovement.create({data:{tenantId,productId:record.id,kind:'IN',type:'OPENING',unitCostMinor:data.costMinor??null,userId:user.id,quantity:openingStock,reason:'Opening stock · bulk import'}});
          await db.auditLog.create({data:{tenantId,userId:user.id,action:'INVENTORY_BULK_CREATE',resourceType:'InstituteProduct',resourceId:record.id}});
        }
      }else{
        const skus=[...new Set(rows.map(row=>row.sku))];
        const products=await db.instituteProduct.findMany({where:{tenantId,sku:{in:skus}},select:{id:true,sku:true}});
        const bySku=new Map<string,string>(products.map((product:any)=>[product.sku,product.id]));
        for(const row of rows){
          const productId=bySku.get(row.sku);
          if(!productId)throw new BadRequestException(`Unknown SKU: ${row.sku}`);
          if(row.kind==='OUT'&&await this.stockBalance(db,tenantId,productId)<row.quantity)bad(`Insufficient stock: ${row.sku}`);
          const record=await db.instituteStockMovement.create({data:{tenantId,productId,kind:row.kind,quantity:row.quantity,reason:row.reason,userId:user.id}});
          await db.auditLog.create({data:{tenantId,userId:user.id,action:'INVENTORY_BULK_MOVEMENT',resourceType:'InstituteStockMovement',resourceId:record.id}});
        }
      }
      return {imported:rows.length,type};
    });
  }
  async yttcProgress(user:AuthenticatedUser){
    const tenantId=this.context(user,'courses');
    return yttcProgress(tenantId);
  }
  async syncYttcProgress(user:AuthenticatedUser,id:string,replaceExisting:boolean){
    const tenantId=this.context(user,'courses');
    const [progress]=await yttcProgress(tenantId,id);
    if(!progress)throw new NotFoundException('Active YTTC enrollment not found');
    if(progress.hasSyllabus)bad('This course has a syllabus: hours are counted from the attendance of each class');
    if(!progress.hasClassEvidence)bad('No completed classes are available to sync yet');
    const existing=await prisma.instituteEnrollment.findFirst({where:{id,tenantId},include:{InstituteCertificate_enrollmentId_back:{select:{id:true}}}});
    if(!existing)throw new NotFoundException('Enrollment not found');
    if(existing.InstituteCertificate_enrollmentId_back)bad('Certified enrollment cannot be changed');
    if(!replaceExisting&&(existing.trainingMinutes!==0||existing.attendancePercent!==0))bad('Confirm replacement of the existing verified progress');
    const updated=await prisma.instituteEnrollment.update({
      where:{id,tenantId},
      data:{trainingMinutes:progress.classMinutes,attendancePercent:progress.classAttendance},
    });
    await prisma.auditLog.create({data:{tenantId,userId:user.id,action:'YTTC_PROGRESS_SYNC',resourceType:'InstituteEnrollment',resourceId:id}});
    return {id:updated.id,trainingMinutes:updated.trainingMinutes,attendancePercent:updated.attendancePercent};
  }
  async list(user:AuthenticatedUser,key:string,page:number){const tenantId=this.context(user,key);return table(prisma,key).findMany({where:{tenantId},orderBy:{createdAt:'desc'},skip:(page-1)*100,take:100});}
  async options(user:AuthenticatedUser,key:string,fieldKey:string){
    const tenantId=this.context(user,key);const field=getSpec(key).fields.find(f=>f.key===fieldKey&&f.ref);if(!field?.ref)throw new NotFoundException('Unknown reference');
    const ext=external[field.ref];if(field.ref==='invoices'){if(!user.effectivePermissions?.includes('billing:record_payment')&&!user.effectivePermissions?.includes('billing:view_financials'))return [];const rows=await prisma.taxInvoice.findMany({where:{tenantId,status:{notIn:['VOID','CREDITED']},...(key==='programBookings'?{membershipPlanId:null,studentMembershipId:null,academyCourseApplicationId:null,lineItems:{some:{metadata:{path:['kind'],equals:'INSTITUTE_PROGRAM'}}}}:key==='enrollments'?{membershipPlanId:null,studentMembershipId:null,academyCourseApplicationId:null,lineItems:{some:{metadata:{path:['kind'],equals:'INSTITUTE_TRAINING'}}}}:{})},select:{id:true,invoiceNumber:true,customerName:true},orderBy:{createdAt:'desc'},take:1000});return rows.map(r=>({id:r.id,label:`${r.invoiceNumber} — ${r.customerName}`}));}if(field.ref==='products'){const products=await prisma.instituteProduct.findMany({where:{tenantId,...(key==='orders'?{status:'ACTIVE'}:{})},select:{id:true,name:true,sku:true},orderBy:{name:'asc'},take:1000});const balances=await prisma.instituteStockMovement.groupBy({by:['productId','kind'],where:{tenantId,productId:{in:products.map(p=>p.id)}},_sum:{quantity:true}});const stock=new Map<string,number>();for(const row of balances)stock.set(row.productId,(stock.get(row.productId)??0)+(row.kind==='IN'?1:-1)*(row._sum.quantity??0));return products.map(p=>({id:p.id,label:`${p.name} · ${p.sku} · ${stock.get(p.id)??0} in stock`}));}if(ext)return (prisma as any)[ext.model].findMany({where:{tenantId,...ext.filter},select:{id:true,[ext.label]:true},orderBy:{[ext.label]:'asc'},take:1000}).then((rows:any[])=>rows.map(r=>({id:r.id,label:r[ext.label]})));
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
    if(key==='products'&&data.category!==previous?.category){const category=await db.instituteProductCategory.findUnique({where:{tenantId_code:{tenantId,code:data.category}}});if(!category||category.status!=='ACTIVE')bad('Choose an active inventory category');}
    if(['enrollments','programBookings'].includes(key)&&data.invoiceId){const invoice=await this.byId(db,tenantId,'invoices',data.invoiceId);if(data.invoiceId!==previous?.invoiceId&&['VOID','CREDITED'].includes(invoice.status))bad('Cannot link a void or credited invoice');if(invoice.studentId!==data.studentId)bad('Invoice belongs to a different student');const other=key==='enrollments'?'programBookings':'enrollments';if(await table(db,other).count({where:{tenantId,invoiceId:data.invoiceId}}))bad('Invoice is already linked to another booking or enrollment');if(key==='programBookings'){
      if(invoice.membershipPlanId||invoice.studentMembershipId||invoice.academyCourseApplicationId)bad('Use an invoice created for this event, not a membership or course invoice');
      const tagged=await db.invoiceLineItem.count({where:{tenantId,invoiceId:data.invoiceId,metadata:{path:['programId'],equals:data.programId}}});
      if(!tagged)bad('Invoice does not belong to this event. Create an event invoice first');
    }else{
      if(invoice.membershipPlanId||invoice.studentMembershipId)bad('Membership invoice cannot pay for training');
      if(invoice.academyCourseApplicationId){
        if(!previous)bad('Confirm this applicant through Admissions using the paid admission invoice');
        const application=await db.courseApplication.findFirst({where:{tenantId,id:invoice.academyCourseApplicationId,studentId:data.studentId,offering:{courseId:data.courseId}},select:{id:true}});
        if(!application)bad('Admission invoice belongs to another training course');
      }else{
        const tagged=await db.invoiceLineItem.count({where:{tenantId,invoiceId:data.invoiceId,metadata:{path:['courseId'],equals:data.courseId}}});
        if(!tagged)bad('Invoice does not belong to this training course. Create a training invoice first');
      }
    }}
    if(key==='expenses'){
      // Expenses are recorded after they happen; a future date would distort the month's books.
      if(data.expenseDate>instituteToday())bad('Expense date cannot be in the future');
      if(data.expenseDate<'2000-01-01')bad('Expense date is too far in the past');
    }
    if(key==='courses'){
      if(data.kind==='YTTC'&&![50,100,200,300,500].includes(data.hours))bad('YTTC hours must be 50, 100, 200, 300 or 500');
      if(previous&&await table(db,'enrollments').count({where:{tenantId,courseId:previous.id,status:{not:'WITHDRAWN'}}})>data.capacity)bad('Capacity below current enrollment count');
      if(previous&&data.feeMinor!==previous.feeMinor){
        const [enrollments,invoices]=await Promise.all([db.instituteEnrollment.count({where:{tenantId,courseId:previous.id}}),db.taxInvoice.count({where:{tenantId,status:{notIn:['VOID','CREDITED']},OR:[{lineItems:{some:{metadata:{path:['courseId'],equals:previous.id}}}},{academyCourseApplication:{offering:{courseId:previous.id}}}]}})]);
        if(enrollments||invoices)bad('Training fee cannot change after enrollments or invoices exist');
      }
    }
    if(['assignments','exams'].includes(key)&&await table(db,'certificates').count({where:{tenantId,rel_enrollmentId:{courseId:data.courseId}}}))bad('Assessment requirements cannot change after certification');
    if(key==='enrollments'){
      const c=await this.byId(db,tenantId,'courses',data.courseId);
      if(c.feeMinor===0&&data.invoiceId)bad('Free training does not need an invoice');
      if(!previous&&c.status!=='OPEN')bad('Admissions are not open');
      if(!previous&&data.status!=='ACTIVE')bad('New enrollments must be active');
      if(!previous&&c.feeMinor>0){const inv=data.invoiceId?await this.byId(db,tenantId,'invoices',data.invoiceId):null;if(!inv||inv.status!=='PAID'||inv.currency!=='INR'||Number(inv.balanceDue)!==0||Math.round(Number(inv.amountPaid)*100)<c.feeMinor||inv.membershipPlanId||inv.studentMembershipId)bad('Paid course requires a verified course invoice');}
      if(previous&&previous.invoiceId!==data.invoiceId&&previous.status!=='WITHDRAWN')bad('Active enrollment invoice cannot be changed; contact finance');
      if(previous&&previous.status==='COMPLETED'&&data.status!=='COMPLETED')bad('Completed enrollment cannot be reopened');
      if(previous&&await table(db,'certificates').count({where:{tenantId,enrollmentId:previous.id}}))bad('Certified enrollments cannot be edited');
      if(previous&&(data.trainingMinutes!==previous.trainingMinutes||data.attendancePercent!==previous.attendancePercent)&&await db.courseLesson.count({where:{tenantId,courseId:c.id}}))bad('This course has a syllabus: hours and attendance come from the class attendance, so they cannot be typed in');
      if(data.status!=='WITHDRAWN'&&await table(db,'enrollments').count({where:{tenantId,courseId:c.id,status:{not:'WITHDRAWN'},...(previous?{id:{not:previous.id}}:{})}})>=c.capacity)bad('Course is full');
      if(data.batchId){const batch=await this.byId(db,tenantId,'batches',data.batchId);const student=await this.byId(db,tenantId,'students',data.studentId);if(batch.branchId!==student.homeBranchId)bad('Batch and student must share a branch');if(data.status!=='WITHDRAWN'&&(!previous||previous.batchId!==data.batchId||previous.courseId!==data.courseId)){const taken=await batchHeldByOther(db,tenantId,data.batchId,data.courseId);if(taken)bad(`This batch belongs to "${taken}". One batch can only run one course.`)}if(data.status!=='WITHDRAWN'&&await table(db,'enrollments').count({where:{tenantId,batchId:data.batchId,status:{not:'WITHDRAWN'},...(previous?{id:{not:previous.id}}:{})}})>=(batch.capacity??Infinity))bad('Batch is full');}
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
      if(c.kind==='YTTC'&&(!exams.some((x:any)=>x.kind==='THEORY')||!exams.some((x:any)=>x.kind==='PRACTICAL')||(!await table(db,'practice').count({where:{tenantId,enrollmentId:e.id,status:'APPROVED'}})&&!await db.courseLessonProgress.count({where:{tenantId,enrollmentId:e.id,verifiedAt:{not:null},lesson:{kind:'TEACHING'}}}))))bad('YTTC requires theory, practical and approved teaching practice');
      const assignments=await table(db,'assignments').findMany({where:{tenantId,courseId:c.id}});const submissions=await table(db,'submissions').findMany({where:{tenantId,enrollmentId:e.id,status:'PASSED'}});
      if(assignments.some((a:any)=>!submissions.some((s:any)=>s.assignmentId===a.id&&s.score>=c.passPercent)))bad('All assignments must be passed');
      if(data.completionDate>new Date().toISOString().slice(0,10))bad('Completion date cannot be in the future');
      const org=await db.organization.findUnique({where:{id:tenantId}});
      Object.assign(data,{number:randomUUID(),studentName:student.fullName,courseName:c.name,trainingHours:c.hours,instituteName:org.name});
    }
    if(key==='programs'){
      if(data.endDate<data.startDate)bad('End date precedes start date');
      if(previous&&await table(db,'programBookings').count({where:{tenantId,programId:previous.id,status:{not:'CANCELLED'}}})>data.capacity)bad('Capacity below booking count');
      if(previous&&data.feeMinor!==previous.feeMinor){
        const [bookings,invoices]=await Promise.all([db.instituteProgramBooking.count({where:{tenantId,programId:previous.id,status:{not:'CANCELLED'}}}),db.taxInvoice.count({where:{tenantId,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['programId'],equals:previous.id}}}}})]);
        if(bookings||invoices)bad('Event fee cannot change after bookings or invoices exist');
      }
      if(data.instructorId&&data.instructorId!==previous?.instructorId&&previous){
        const instructor=await db.instructorProfile.findFirst({where:{tenantId,id:data.instructorId},select:{userId:true,displayName:true,user:{select:{email:true,phone:true}}}});
        const booked=await db.instituteProgramBooking.findMany({where:{tenantId,programId:previous.id,status:{not:'CANCELLED'}},include:{rel_studentId:{select:{academyUserId:true,fullName:true,email:true,mobilePhone:true}}}});
        if(booked.some((row:any)=>isProgramInstructorParticipant(row.rel_studentId,instructor)))bad('This instructor is already booked as a participant. Cancel that booking first');
      }
    }
    if(key==='programBookings'&&data.status!=='CANCELLED'){
      const p=await this.byId(db,tenantId,'programs',data.programId);
      if(p.instructorId){const [instructor,participant]=await Promise.all([db.instructorProfile.findFirst({where:{tenantId,id:p.instructorId},select:{userId:true,displayName:true,user:{select:{email:true,phone:true}}}}),db.student.findFirst({where:{tenantId,id:data.studentId},select:{academyUserId:true,fullName:true,email:true,mobilePhone:true}})]);if(isProgramInstructorParticipant(participant,instructor))bad('The assigned instructor cannot join as a participant');}
      if((!previous||previous.status==='CANCELLED')&&(p.status!=='OPEN'||p.endDate<new Date().toISOString().slice(0,10)))bad('Program bookings closed');
      if(!previous&&data.status!=='CONFIRMED')bad('New booking must be confirmed');
      if((!previous||previous.status==='CANCELLED')&&p.feeMinor>0){const inv=data.invoiceId?await this.byId(db,tenantId,'invoices',data.invoiceId):null;if(!inv||inv.status!=='PAID'||inv.currency!=='INR'||Number(inv.balanceDue)!==0||Math.round(Number(inv.amountPaid)*100)<p.feeMinor||inv.membershipPlanId||inv.studentMembershipId)bad('Paid event requires a verified invoice. Contact the institute to confirm booking');}
      if(await table(db,'programBookings').count({where:{tenantId,programId:p.id,status:{not:'CANCELLED'},...(previous?{id:{not:previous.id}}:{})}})>=p.capacity)bad('Program is full');
    }
    if(key==='stock'){
      const p=await this.byId(db,tenantId,'products',data.productId);
      const balance=await this.stockBalance(db,tenantId,p.id);
      if(data.kind==='OUT'&&balance<data.quantity)bad('Insufficient inventory');
    }
  }
  private async stockBalance(db:any,tenantId:string,productId:string){const rows=await table(db,'stock').groupBy({by:['kind'],where:{tenantId,productId},_sum:{quantity:true}});return rows.reduce((n:number,r:any)=>n+(r.kind==='IN'?1:-1)*(r._sum.quantity??0),0);}
  private async transaction<T>(fn:(db:any)=>Promise<T>):Promise<T>{
    try{return await serializableTransaction(fn);}catch(e:any){if(e.code==='P2034')throw new ConflictException('Concurrent change detected. Refresh and retry.');if(e.code==='P2002')throw new ConflictException('Duplicate record');if(e.code==='P2003')throw new ConflictException('Record is used by another module');throw e;}
  }
  async save(user:AuthenticatedUser,key:string,body:unknown,id?:string){
    const tenantId=this.context(user,key);const spec=getSpec(key);if(key==='orders')bad('Record sales in Inventory & Shop');if(id&&spec.createOnly)bad('This record is immutable');
    let openingStock=0;
    if(key==='products'&&!id&&body&&typeof body==='object'&&'openingStock' in body){const {openingStock:units,...rest}=body as Record<string,unknown>;if(typeof units!=='number'||!Number.isSafeInteger(units)||units<0||units>100000)throw new BadRequestException('Opening stock must be a whole number up to 100000');openingStock=units;body=rest;}
    return this.transaction(async db=>{const previous=id?await this.byId(db,tenantId,key,id):undefined;const data=validateInstituteInput(spec,body,previous);if(key==='products'){productDefaults(data);if(data.sku&&data.sku!==previous?.sku)await assertSkuFree(db,tenantId,data.sku);if(!id)data.sku??=(await skuMaker(db,tenantId))(data.category,data.name);}if(['enrollments','programBookings'].includes(key)&&data.invoiceId!==(previous?.invoiceId??null)&&!user.effectivePermissions?.includes('billing:record_payment'))throw new ForbiddenException('Billing permission required to change invoice link');if(key==='enrollments'&&!user.effectivePermissions?.includes('institute:academics_manage')){if(data.trainingMinutes!==(previous?.trainingMinutes??0)||data.attendancePercent!==(previous?.attendancePercent??0)||(data.status==='COMPLETED'&&previous?.status!=='COMPLETED'))throw new ForbiddenException('Academic permission required for progress or completion');}await this.rules(db,tenantId,key,data,previous);const record=id?await table(db,key).update({where:{id,tenantId},data}):await table(db,key).create({data:{...data,tenantId}});if(openingStock)await db.instituteStockMovement.create({data:{tenantId,productId:record.id,kind:'IN',type:'OPENING',quantity:openingStock,unitCostMinor:data.costMinor??null,userId:user.id,reason:'Opening stock'}});await db.auditLog.create({data:{tenantId,userId:user.id,action:id?'INSTITUTE_UPDATE':'INSTITUTE_CREATE',resourceType:spec.model,resourceId:record.id}});return record;});
  }
  async remove(user:AuthenticatedUser,key:string,id:string){const tenantId=this.context(user,key);if(getSpec(key).createOnly||['products','orders','enrollments','programBookings','submissions','results','practice'].includes(key))bad('Historical records cannot be deleted; retire products by marking them inactive');return this.transaction(async db=>{const previous=await this.byId(db,tenantId,key,id);if(['assignments','exams'].includes(key)&&await table(db,'certificates').count({where:{tenantId,rel_enrollmentId:{courseId:previous.courseId}}}))bad('Assessment requirements cannot change after certification');if(key==='programs'&&await db.taxInvoice.count({where:{tenantId,lineItems:{some:{metadata:{path:['programId'],equals:id}}}}}))bad('Event has invoices; close it instead of deleting');await table(db,key).delete({where:{id,tenantId}});await db.auditLog.create({data:{tenantId,userId:user.id,action:'INSTITUTE_DELETE',resourceType:getSpec(key).model,resourceId:id}});return {deleted:true};});}
  /**
   * Finance summary for a date range (defaults to the current month, India time).
   * Money in = fees collected (net of refunds) + store sales. Money out = expenses + payslips marked paid in Payroll.
   * Amounts are in paise.
   */
  async reports(user:AuthenticatedUser,fromRaw?:string,toRaw?:string){
    const tenantId=this.context(user);
    if(!user.effectivePermissions?.includes('billing:view_financials'))throw new ForbiddenException('Financial reports permission required');
    const today=instituteToday();
    const isDay=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
    const from=fromRaw?String(fromRaw):today.slice(0,8)+'01',to=toRaw?String(toRaw):today;
    if(!isDay(from)||!isDay(to))bad('Dates must be valid YYYY-MM-DD values');
    if(from>to)bad('Start date must be on or before the end date');
    if((Date.parse(to)-Date.parse(from))/86400000>366*3)bad('Choose a range of at most 3 years');
    // India is UTC+5:30, so a local day starts at 18:30 UTC the day before.
    const start=new Date(Date.parse(from+'T00:00:00+05:30')),end=new Date(Date.parse(to+'T00:00:00+05:30')+86400000);
    const where={tenantId};
    const paise=(v:unknown)=>Math.round(Number(v??0)*100);
    const [courses,enrollments,programs,bookings,certificates,products]=await Promise.all(['courses','enrollments','programs','programBookings','certificates','products'].map(key=>table(prisma,key).count({where})));
    const [payments,orders,expenses,salaries,openInvoices,items]=await Promise.all([
      prisma.paymentTransaction.findMany({where:{tenantId,status:{in:['COMPLETED','PARTIALLY_REFUNDED','REFUNDED']},paidAt:{gte:start,lt:end}},select:{amount:true,refundedAmount:true,invoice:{select:{membershipPlanId:true,studentMembershipId:true,academyCourseApplicationId:true}}}}),
      prisma.instituteStoreOrder.aggregate({where:{tenantId,status:{in:['CONFIRMED','HANDED_OVER']},paidAt:{gte:start,lt:end}},_sum:{totalMinor:true},_count:true}),
      prisma.instituteExpense.groupBy({by:['category'],where:{tenantId,expenseDate:{gte:from,lte:to}},_sum:{amountMinor:true},_count:true}),
      // Salaries come from Payroll only: paid ones by payment date, plus every payslip still unpaid today.
      prisma.teacherPayout.findMany({where:{tenantId,OR:[{status:'PAID',paidAt:{gte:start,lt:end}},{status:{in:['DRAFT','APPROVED']}}]},select:{status:true,netAmount:true}}),
      prisma.taxInvoice.aggregate({where:{tenantId,status:{in:['ISSUED','PARTIALLY_PAID']}},_sum:{balanceDue:true},_count:true}),
      table(prisma,'products').findMany({where,select:{id:true,name:true,sku:true,reorderLevel:true}}),
    ]);
    const fees={courseAdmissionsMinor:0,membershipsMinor:0,otherInvoicesMinor:0,refundsMinor:0};
    for(const p of payments){
      const net=paise(p.amount)-paise(p.refundedAmount);fees.refundsMinor+=paise(p.refundedAmount);
      if(p.invoice?.academyCourseApplicationId)fees.courseAdmissionsMinor+=net;
      else if(p.invoice?.membershipPlanId||p.invoice?.studentMembershipId)fees.membershipsMinor+=net;
      else fees.otherInvoicesMinor+=net;
    }
    const storeSalesMinor=orders._sum.totalMinor??0;
    const feesCollectedMinor=fees.courseAdmissionsMinor+fees.membershipsMinor+fees.otherInvoicesMinor;
    const expensesByCategory=expenses.map(e=>({category:e.category,count:e._count,amountMinor:e._sum.amountMinor??0})).sort((a,b)=>b.amountMinor-a.amountMinor);
    const expensesMinor=expensesByCategory.reduce((sum,e)=>sum+e.amountMinor,0);
    const paidSlips=salaries.filter(row=>row.status==='PAID'),unpaidSlips=salaries.filter(row=>row.status!=='PAID');
    const total=(rows:typeof salaries)=>rows.reduce((sum,row)=>sum+paise(row.netAmount),0);
    const salariesPaidMinor=total(paidSlips),salariesPendingMinor=total(unpaidSlips);
    const moneyInMinor=feesCollectedMinor+storeSalesMinor,moneyOutMinor=expensesMinor+salariesPaidMinor;
    const inventory=await Promise.all(items.map(async(p:any)=>({...p,onHand:await this.stockBalance(prisma,tenantId,p.id)})));
    return {
      range:{from,to},
      moneyInMinor,moneyOutMinor,netMinor:moneyInMinor-moneyOutMinor,
      income:{...fees,feesCollectedMinor,paymentCount:payments.length,storeSalesMinor,storeOrderCount:orders._count},
      outgoings:{expensesMinor,expensesByCategory,salariesPaidMinor,salariesPaidCount:paidSlips.length,salariesPendingMinor,salariesPendingCount:unpaidSlips.length},
      outstanding:{invoiceCount:openInvoices._count,balanceDueMinor:paise(openInvoices._sum.balanceDue)},
      activity:{courses,enrollments,programs,bookings,certificates,products},
      inventory,
    };
  }
  async verify(number:string){if(!/^[0-9a-f-]{36}$/i.test(number))throw new NotFoundException('Certificate not found');const c=await table(prisma,'certificates').findFirst({where:{number,organization:{deletedAt:null}},select:{number:true,studentName:true,courseName:true,trainingHours:true,instituteName:true,signatureName:true,completionDate:true}});if(!c)throw new NotFoundException('Certificate not found');return c;}
  async publicSite(slug:string){const org=await prisma.organization.findFirst({where:{slug,deletedAt:null},select:{id:true,name:true,slug:true,currency:true}});if(!org)throw new NotFoundException('Institute not found');const tenantId=org.id;const [pages,courses,programs]=await Promise.all([table(prisma,'pages').findMany({where:{tenantId,status:'PUBLISHED'},select:{slug:true,title:true,content:true,imageUrl:true}}),table(prisma,'courses').findMany({where:{tenantId,status:'OPEN'},select:{name:true,kind:true,hours:true,syllabus:true,feeMinor:true,imageUrl:true}}),table(prisma,'programs').findMany({where:{tenantId,status:'OPEN'},select:{name:true,kind:true,location:true,startDate:true,endDate:true,feeMinor:true,imageUrl:true}})]);return {name:org.name,slug:org.slug,currency:org.currency,pages,courses,programs};}
  private async portal(auth?:string){if(!auth?.startsWith('Bearer '))throw new UnauthorizedException('Student sign-in required');const session=await prisma.studentPortalSession.findUnique({where:{tokenHash:this.crypto.hashToken(auth.slice(7))},include:{student:true,organization:true}});if(!session||session.revokedAt||session.expiresAt<new Date()||session.student.deletedAt||session.student.status!=='ACTIVE'||session.organization.deletedAt||session.student.tenantId!==session.tenantId)throw new UnauthorizedException('Student session expired or inactive');await assertStudentSessionOrigin(session);return session;}
  async studentOverview(auth?:string){const session=await this.portal(auth);const tenantId=session.tenantId;const studentId=session.studentId;const enrollments=await table(prisma,'enrollments').findMany({where:{tenantId,studentId,status:{not:'WITHDRAWN'},rel_courseId:{kind:journeyCourseFilter(session.academyJourney)}}});const ids=enrollments.map((e:any)=>e.id),courseIds=enrollments.map((e:any)=>e.courseId);const [courses,assignments,submissions,exams,results,certificates,programs,bookings,practices]=await Promise.all([table(prisma,'courses').findMany({where:{tenantId,id:{in:courseIds}}}),table(prisma,'assignments').findMany({where:{tenantId,courseId:{in:courseIds}}}),table(prisma,'submissions').findMany({where:{tenantId,enrollmentId:{in:ids}}}),table(prisma,'exams').findMany({where:{tenantId,courseId:{in:courseIds}}}),table(prisma,'results').findMany({where:{tenantId,enrollmentId:{in:ids}}}),table(prisma,'certificates').findMany({where:{tenantId,enrollmentId:{in:ids}}}),prisma.instituteProgram.findMany({where:{tenantId,status:'OPEN'},include:{rel_instructorId:{select:{userId:true,displayName:true,user:{select:{email:true,phone:true}}}}}}),table(prisma,'programBookings').findMany({where:{tenantId,studentId}}),table(prisma,'practice').findMany({where:{tenantId,enrollmentId:{in:ids}}})]);return {enrollments,courses,assignments,submissions,exams,results,certificates,programs:programs.map(({rel_instructorId,...row})=>({...row,isInstructor:isProgramInstructorParticipant(session.student,rel_instructorId)})),bookings,practices};}
  async submit(auth:string|undefined,body:any){const session=await this.portal(auth);const tenantId=session.tenantId;return this.transaction(async db=>{const data=validateInstituteInput(getSpec('submissions'),{assignmentId:body?.assignmentId,enrollmentId:body?.enrollmentId,answer:body?.answer,score:0,status:'SUBMITTED'});const e=await this.byId(db,tenantId,'enrollments',data.enrollmentId);if(e.studentId!==session.studentId||e.status!=='ACTIVE')throw new ForbiddenException('Enrollment not available');const course=await this.byId(db,tenantId,'courses',e.courseId);if(!allowsCourse(session.academyJourney,course.kind))throw new ForbiddenException('Course not available for this account type');await this.rules(db,tenantId,'submissions',data);const previous=await table(db,'submissions').findFirst({where:{tenantId,assignmentId:data.assignmentId,enrollmentId:e.id}});if(previous&&previous.status!=='NEEDS_REVISION')bad('Submission already recorded');const record=previous?await table(db,'submissions').update({where:{id:previous.id,tenantId},data}):await table(db,'submissions').create({data:{...data,tenantId}});await db.auditLog.create({data:{tenantId,action:'STUDENT_SUBMISSION',resourceType:'InstituteSubmission',resourceId:record.id}});return record;});}
  async bookProgram(auth:string|undefined,body:any){const s=await this.portal(auth);return this.transaction(async db=>{const data=validateInstituteInput(getSpec('programBookings'),{programId:body?.programId,studentId:s.studentId,status:'CONFIRMED'});const previous=await table(db,'programBookings').findFirst({where:{tenantId:s.tenantId,programId:data.programId,studentId:s.studentId}});if(previous&&previous.status!=='CANCELLED')bad('Already booked');if(previous?.invoiceId)data.invoiceId=previous.invoiceId;await this.rules(db,s.tenantId,'programBookings',data,previous);const result=previous?await table(db,'programBookings').update({where:{id:previous.id,tenantId:s.tenantId},data}):await table(db,'programBookings').create({data:{...data,tenantId:s.tenantId}});await db.auditLog.create({data:{tenantId:s.tenantId,action:'STUDENT_PROGRAM_BOOKING',resourceType:'InstituteProgramBooking',resourceId:result.id}});return result;});}
  async studentFeedback(auth:string|undefined,body:any){const session=await this.portal(auth);const data=validateInstituteInput(getSpec('feedback'),{studentId:session.studentId,subject:body?.subject,rating:body?.rating,message:body?.message});return this.transaction(async db=>{const record=await table(db,'feedback').create({data:{...data,tenantId:session.tenantId}});await db.auditLog.create({data:{tenantId:session.tenantId,action:'STUDENT_FEEDBACK',resourceType:'InstituteFeedback',resourceId:record.id}});return {id:record.id};});}
  private async teacherContext(user:AuthenticatedUser){
    if(!user.activeTenantId||!user.effectivePermissions?.includes('institute:teach_assigned'))throw new ForbiddenException('Assigned teaching permission required');
    const tenantId=user.activeTenantId;const profile=await prisma.instructorProfile.findFirst({where:{tenantId,userId:user.id,isActive:true}});
    if(!profile)throw new ForbiddenException('Active teacher profile required');return {tenantId,profile,scope:extractUserBranchScope(user)};
  }
  async teaching(user:AuthenticatedUser){
    const tenantId=user.activeTenantId;
    if(!tenantId)throw new ForbiddenException('Assigned teaching permission required');
    const hasTeachPerm=Boolean(user.effectivePermissions?.includes('institute:teach_assigned'));
    const scope=extractUserBranchScope(user);
    const assignedBatches=await prisma.classBatch.findMany({
      where:{
        tenantId,
        deletedAt:null,
        ...(scope.allBranches?{}:{branchId:{in:scope.allowedBranchIds}}),
        OR:[
          {instructorId:user.id},
          {sessions:{some:{tenantId,instructorId:user.id,status:{in:['SCHEDULED','IN_PROGRESS']}}}},
        ],
      },
      include:{
        branch:{select:{name:true}},
        weeklySlots:{where:{isActive:true},orderBy:[{dayOfWeek:'asc'},{startTime:'asc'}],select:{id:true,dayOfWeek:true,startTime:true,endTime:true}},
        _count:{select:{enrollments:{where:{status:'ACTIVE'}}}},
      },
      orderBy:[{startDate:'desc'},{name:'asc'}],
    });
    if(!hasTeachPerm && assignedBatches.length===0){
      throw new ForbiddenException('Assigned teaching permission required');
    }
    const profile=hasTeachPerm
      ? await prisma.instructorProfile.findFirst({where:{tenantId,userId:user.id,isActive:true}})
      : null;
    const batches=assignedBatches.map((b)=>({
      id:b.id,
      name:b.name,
      category:b.category,
      deliveryMode:b.deliveryMode,
      status:b.status,
      branchName:b.branch.name,
      startDate:b.startDate.toISOString(),
      endDate:b.endDate?b.endDate.toISOString():null,
      activeEnrollmentCount:b._count.enrollments,
      weeklySlots:b.weeklySlots,
    }));
    if(!hasTeachPerm || !profile){
      return {canManageCourses:hasTeachPerm && Boolean(profile),batches,courses:[],enrollments:[],students:[],assignments:[],exams:[],submissions:[],results:[]};
    }
    const courses=await table(prisma,'courses').findMany({where:{tenantId,instructorId:profile.id}});const ids=courses.map((c:any)=>c.id);
    const withSyllabus=new Set((await prisma.courseLesson.findMany({where:{tenantId,courseId:{in:ids}},distinct:['courseId'],select:{courseId:true}})).map(l=>l.courseId));
    const enrollments=await table(prisma,'enrollments').findMany({where:{tenantId,courseId:{in:ids},status:{not:'WITHDRAWN'},rel_studentId:{deletedAt:null,...(scope.allBranches?{}:{homeBranchId:{in:scope.allowedBranchIds}})}}});
    const studentIds=enrollments.map((e:any)=>e.studentId),enrollmentIds=enrollments.map((e:any)=>e.id);
    const [students,assignments,exams,submissions,results]=await Promise.all([prisma.student.findMany({where:{tenantId,id:{in:studentIds}},select:{id:true,fullName:true}}),table(prisma,'assignments').findMany({where:{tenantId,courseId:{in:ids}}}),table(prisma,'exams').findMany({where:{tenantId,courseId:{in:ids}}}),table(prisma,'submissions').findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}}}),table(prisma,'results').findMany({where:{tenantId,enrollmentId:{in:enrollmentIds}}})]);
    return {canManageCourses:true,batches,courses:courses.map((c:any)=>({...c,hasSyllabus:withSyllabus.has(c.id)})),enrollments,students,assignments,exams,submissions,results};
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
