import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { InstituteService } from './institute.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimitGuard, RateLimit } from '../../common/guards/rate-limit.guard.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
const ok=(data:unknown)=>({success:true,data,timestamp:new Date().toISOString()});
@Controller('institute')
@UseGuards(AuthGuard)
export class InstituteController{
 constructor(private readonly service:InstituteService){}
 @Get('resources') resources(@CurrentUser() u:AuthenticatedUser){return ok(this.service.resources(u));}
 @Get('reports') async reports(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.reports(u));}
 @Get('teaching') async teaching(@CurrentUser() u:AuthenticatedUser){return ok(await this.service.teaching(u));}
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
 constructor(private readonly service:InstituteService){}
 @Get('certificate/:number') async verify(@Param('number') number:string){return ok(await this.service.verify(number));}
 @Get('site/:slug') async site(@Param('slug') slug:string){return ok(await this.service.publicSite(slug));}
 @Get('student') async student(@Headers('authorization') auth?:string){return ok(await this.service.studentOverview(auth));}
 @Post('student/submit') async submit(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.submit(auth,body));}
 @Post('student/feedback') async feedback(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.studentFeedback(auth,body));}
 @Post('student/book') async book(@Headers('authorization') auth:string|undefined,@Body() body:unknown){return ok(await this.service.bookProgram(auth,body));}
}
