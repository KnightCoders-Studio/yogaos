import fs from 'node:fs';
import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { CourseSyllabusService } from './course-syllabus.service.js';

const ok = (data: unknown) => ({ success: true, data, timestamp: new Date().toISOString() });

@Controller('institute/syllabus')
@UseGuards(AuthGuard)
export class CourseSyllabusController {
  constructor(private readonly service: CourseSyllabusService) {}
  @Get('attendance') async attendanceCourses(@CurrentUser() u: AuthenticatedUser) { return ok(await this.service.attendanceCourses(u)); }
  @Get('attendance/:courseId') async attendanceSheet(@CurrentUser() u: AuthenticatedUser, @Param('courseId') courseId: string) { return ok(await this.service.attendanceSheet(u, courseId)); }
  @Post('attendance/:courseId') async takeAttendance(@CurrentUser() u: AuthenticatedUser, @Param('courseId') courseId: string, @Body() body: unknown) { return ok(await this.service.takeAttendance(u, courseId, body)); }
  @Get('schedule') async schedule(@CurrentUser() u: AuthenticatedUser) { return ok(await this.service.schedule(u)); }
  @Post('schedule/:batchId/start') async start(@CurrentUser() u: AuthenticatedUser, @Param('batchId') batchId: string, @Body() body: unknown) { return ok(await this.service.setStart(u, batchId, body)); }
  @Get(':courseId') async workspace(@CurrentUser() u: AuthenticatedUser, @Param('courseId') courseId: string) { return ok(await this.service.workspace(u, courseId)); }
  @Post(':courseId/lessons') async add(@CurrentUser() u: AuthenticatedUser, @Param('courseId') courseId: string, @Body() body: unknown) { return ok(await this.service.addLesson(u, courseId, body)); }
  @Post(':courseId/template') async template(@CurrentUser() u: AuthenticatedUser, @Param('courseId') courseId: string) { return ok(await this.service.applyTemplate(u, courseId)); }
  @Patch('lessons/:id') async update(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.service.updateLesson(u, id, body)); }
  @Delete('lessons/:id') async remove(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) { return ok(await this.service.removeLesson(u, id)); }
}

@Controller('public/institute/student/plan')
@UseGuards(RateLimitGuard)
@RateLimit(120, 60)
export class TraineePlanController {
  constructor(private readonly service: CourseSyllabusService) {}
  @Get() async plans(@Headers('authorization') auth?: string) { return ok(await this.service.traineePlans(auth)); }
  @Get('lessons/:id/file') async file(@Headers('authorization') auth: string | undefined, @Param('id') id: string, @Res() res: FastifyReply) {
    const { file, size } = await this.service.lessonFile(auth, id);
    res.header('Content-Type', 'application/pdf').header('Content-Length', String(size)).header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    return res.send(fs.createReadStream(file));
  }
  @Post('certificate/:enrollmentId') async certificate(@Headers('authorization') auth: string | undefined, @Param('enrollmentId') id: string) { return ok(await this.service.claimCertificate(auth, id)); }
}
