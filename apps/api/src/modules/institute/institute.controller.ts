import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { InstituteService } from './institute.service.js';
import { CoursePurchaseService } from './course-purchase.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimitGuard, RateLimit } from '../../common/guards/rate-limit.guard.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
const ok=(data:unknown)=>({success:true,data,timestamp:new Date().toISOString()});
@Controller('institute')
@UseGuards(AuthGuard)
export class InstituteController{
 constructor(private readonly service:InstituteService,private readonly purchases:CoursePurchaseService){}
 @Get('course-purchases') async coursePurchases(@CurrentUser() u:AuthenticatedUser){return ok(await this.purchases.list(u));}
 @Post('course-purchases/:id/confirm') async confirmCoursePurchase(@CurrentUser() u:AuthenticatedUser,@Param('id') id:string,@Body() body:unknown){return ok(await this.purchases.confirm(u,id,body));}
 @Post('course-purchases/:id/reject') async rejectCoursePurchase(@CurrentUser() u:AuthenticatedUser,@Param('id') id:string){return ok(await this.purchases.reject(u,id));}
 @Post('trainees/:studentId/mark') async markTrainee(@CurrentUser() u:AuthenticatedUser,@Param('studentId') studentId:string){return ok(await this.purchases.markTrainee(u,studentId));}
 @Get('resources') resources(@CurrentUser() u:AuthenticatedUser){return ok(this.service.resources(u));}
 @Get('inventory/categories') async inventoryCategories(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.inventoryCategories(u));}
 @Post('inventory/categories') async createInventoryCategory(@CurrentUser() u:AuthenticatedUser,@Body() body:unknown){return ok(await this.service.saveInventoryCategory(u,body));}
 @Patch('inventory/categories/:id') async updateInventoryCategory(@CurrentUser() u:AuthenticatedUser,@Param('id') id:string,@Body() body:unknown){return ok(await this.service.saveInventoryCategory(u,body,id));}
 @Get('inventory/summary') async inventorySummary(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.inventorySummary(u));}
 @Get('inventory/sku') async suggestSku(@CurrentUser() u:AuthenticatedUser,@Query('category') category?:string,@Query('name') name?:string){return ok(await this.service.suggestSku(u,category,name));}
 @Get('inventory/movements') async stockLedger(@CurrentUser() u:AuthenticatedUser,@Query() query:Record<string,unknown>){return ok(await this.service.stockLedger(u,query));}
 @Post('inventory/adjust') async adjustStock(@CurrentUser() u:AuthenticatedUser,@Body() body:unknown){return ok(await this.service.adjustStock(u,body));}
 @Get('inventory/product/:id') async inventoryProduct(@CurrentUser() u:AuthenticatedUser,@Param('id') id:string){return ok(await this.service.inventoryProduct(u,id));}
 @Post('inventory/bulk') async inventoryBulk(@CurrentUser() u:AuthenticatedUser,@Body() body:unknown){return ok(await this.service.inventoryBulk(u,body));}
 @Get('reports') async reports(@CurrentUser() u:AuthenticatedUser,@Query('from') from?:string,@Query('to') to?:string){return ok(await this.service.reports(u,from,to));}
 @Get('teaching') async teaching(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.teaching(u));}
 @Get('academics/workspace') async academicsWorkspace(@CurrentUser() u:AuthenticatedUser,@Query('courseId') courseId?:string){return ok(await this.service.academicsWorkspace(u,courseId));}
 @Get('academics/training-invoices') async trainingInvoices(@CurrentUser() u:AuthenticatedUser,@Query('courseId') courseId:string,@Query('studentId') studentId:string){return ok(await this.service.trainingInvoices(u,courseId,studentId));}
 @Post('academics/courses/:courseId/invoices') async createTrainingInvoice(@CurrentUser() u:AuthenticatedUser,@Param('courseId') courseId:string,@Body() body:{studentId?:string}){return ok(await this.service.createTrainingInvoice(u,courseId,String(body?.studentId??'')));}
 @Post('academics/courses/:courseId/trainees') async enrollTrainee(@CurrentUser() u:AuthenticatedUser,@Param('courseId') courseId:string,@Body() body:{studentId?:string}){return ok(await this.service.enrollTrainee(u,courseId,String(body?.studentId??'')));}
 @Get('events/workspace') async eventsWorkspace(@CurrentUser() u:AuthenticatedUser,@Query('programId') programId?:string,@Query('studentId') studentId?:string){return ok(await this.service.eventsWorkspace(u,programId,studentId));}
 @Post('events/:programId/invoices') async createProgramInvoice(@CurrentUser() u:AuthenticatedUser,@Param('programId') programId:string,@Body() body:{studentId?:string}){return ok(await this.service.createProgramInvoice(u,programId,String(body?.studentId??'')));}
 @Get('yttc/progress') async yttcProgress(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.yttcProgress(u));}
 @Post('yttc/progress/:id/sync') async syncYttcProgress(@CurrentUser() u:AuthenticatedUser,@Param('id') id:string,@Body() body:{replaceExisting?:boolean}){return ok(await this.service.syncYttcProgress(u,id,body?.replaceExisting===true));}
 @Post('teaching/:action') async teach(@CurrentUser() u:AuthenticatedUser,@Param('action') action:string,@Body() body:unknown){return ok(await this.service.teach(u,action,body));}
 @Get(':key/options/:field') async options(@CurrentUser() u:AuthenticatedUser,@Param('key') key:string,@Param('field') field:string){return ok(await this.service.options(u,key,field));}
 @Get(':key') async list(@CurrentUser() u:AuthenticatedUser,@Param('key') key:string,@Query('page') page?:string){return ok(await this.service.list(u,key,Math.max(1,Math.min(100000,Math.floor(Number(page)||1)))));}
 @Post(':key') async create(@CurrentUser() u:AuthenticatedUser,@Param('key') key:string,@Body() body:unknown){return ok(await this.service.save(u,key,body));}
 @Patch(':key/:id') async update(@CurrentUser() u:AuthenticatedUser,@Param('key') key:string,@Param('id') id:string,@Body() body:unknown){return ok(await this.service.save(u,key,body,id));}
 @Delete(':key/:id') async remove(@CurrentUser() u:AuthenticatedUser,@Param('key') key:string,@Param('id') id:string){return ok(await this.service.remove(u,key,id));}
}
@Controller('public/institute')
@UseGuards(RateLimitGuard)
@RateLimit(60,60)
export class InstitutePublicController{
 constructor(private readonly service:InstituteService,private readonly purchases:CoursePurchaseService){}
 @Get('student/courses') async studentCourses(@Headers('authorization') auth?:string){return ok(await this.purchases.studentCourses(auth));}
 @Post('student/courses/:id/purchase') async purchaseCourse(@Headers('authorization') auth:string|undefined,@Param('id') id:string,@Body() body:unknown){return ok(await this.purchases.purchase(auth,id,body));}
 @Post('student/purchases/:id/pay-test') async payCourseTest(@Headers('authorization') auth:string|undefined,@Param('id') id:string){return ok(await this.purchases.payOnlineTest(auth,id));}
 @Post('student/purchases/:id/cancel') async cancelCoursePurchase(@Headers('authorization') auth:string|undefined,@Param('id') id:string){return ok(await this.purchases.cancelByTrainee(auth,id));}
 @Get('certificate/:number') async verify(@Param('number') number:string){return ok(await this.service.verify(number));}
 @Get('site/:slug') async site(@Param('slug') slug:string){return ok(await this.service.publicSite(slug));}
 @Get('student') async student(@Headers('authorization') auth?:string){return ok(await this.service.studentOverview(auth));}
 @Post('student/submit') async submit(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.submit(auth,body));}
 @Post('student/feedback') async feedback(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.studentFeedback(auth,body));}
 @Post('student/book') async book(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.bookProgram(auth,body));}
}
