import {
  Controller,
  Param,
  UseGuards,
  Get,
  Post,
  Patch,
  Put,
  Body,
  Headers,
  Query,
  Res,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  StudentRequestOtpInput,
  StudentRequestOtpSchema,
  StudentVerifyOtpInput,
  StudentVerifyOtpSchema,
  StudentPinLoginInput,
  StudentPinLoginSchema,
  StudentPortalBookInput,
  StudentPortalBookSchema,
  SetStudentPinInput,
  SetStudentPinSchema,
  CompleteStudentActivationInput,
  CompleteStudentActivationSchema,
  StudentEmailLoginInput,
  StudentEmailLoginSchema,
  UpdateStudentSelfProfileInput,
  UpdateStudentSelfProfileSchema,
} from '@yogaos/contracts';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { StudentPortalService } from './student-portal.service.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { LeaderboardService } from '../classes/leaderboard.service.js';

function extractBearer(authHeader?: string): string | undefined {
  if (!authHeader) return undefined;
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
}

@Controller('public/student-auth')
@UseGuards(RateLimitGuard)
@RateLimit(8,60)
export class StudentAuthController {
  constructor(private readonly studentPortalService: StudentPortalService) {}

  @Post('request-otp')
  @HttpCode(HttpStatus.OK)
  async requestOtp(@Body() body: StudentRequestOtpInput) {
    const validated = StudentRequestOtpSchema.parse(body);
    const data = await this.studentPortalService.requestOtp(validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() body: StudentVerifyOtpInput) {
    const validated = StudentVerifyOtpSchema.parse(body);
    const data = await this.studentPortalService.verifyOtp(validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('pin-login')
  @HttpCode(HttpStatus.OK)
  async pinLogin(@Body() body: StudentPinLoginInput) {
    const validated = StudentPinLoginSchema.parse(body);
    const data = await this.studentPortalService.loginWithPin(validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  async completeActivation(@Body() body: CompleteStudentActivationInput) {
    const validated = CompleteStudentActivationSchema.parse(body);
    const data = await this.studentPortalService.completeStudentActivation(
      validated.token,
      validated.pinOrPassword
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('email-login')
  @HttpCode(HttpStatus.OK)
  async emailLogin(@Body() body: StudentEmailLoginInput) {
    const validated = StudentEmailLoginSchema.parse(body);
    const data = await this.studentPortalService.loginWithEmail(validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}

@Controller('public/student-portal')
@UseGuards(RateLimitGuard)
@RateLimit(60,60)
export class StudentPortalController {
  constructor(
    private readonly studentPortalService: StudentPortalService,
    private readonly batchFees: BatchFeesService,
    private readonly leaderboards: LeaderboardService,
  ) {}

  @Get('dashboard')
  async getDashboard(@Headers('authorization') authHeader?: string) {
    const token = extractBearer(authHeader);
    const data = await this.studentPortalService.getDashboard(token);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  /** All studio classes (regular & fixed-duration) with fee plans, and this student's own fees. */
  @Get('classes')
  async getClasses(@Headers('authorization') authHeader?: string) {
    const session = await this.studentPortalService.resolvePortalSession(extractBearer(authHeader));
    const data = await this.batchFees.studentClasses(session.tenantId, session.studentId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  /** Hours attended by everyone in the student's own batches. */
  @Get('leaderboard')
  async getLeaderboard(@Headers('authorization') authHeader?: string, @Query('month') month?: string) {
    const session = await this.studentPortalService.resolvePortalSession(extractBearer(authHeader));
    return { success: true, data: await this.leaderboards.forStudent(session, month), timestamp: new Date().toISOString() };
  }

  /** Read-only profile of a student in one of the student's own batches. */
  @Get('classmates/:id')
  async getClassmate(@Headers('authorization') authHeader: string | undefined, @Param('id') id: string) {
    const session = await this.studentPortalService.resolvePortalSession(extractBearer(authHeader));
    return { success: true, data: await this.leaderboards.classmate(session, id), timestamp: new Date().toISOString() };
  }

  @Get('attendance')
  async getAttendance(@Headers('authorization') authHeader?: string) {
    const session = await this.studentPortalService.resolvePortalSession(extractBearer(authHeader));
    return { success: true, data: await this.leaderboards.attendance(session), timestamp: new Date().toISOString() };
  }

  @Get('v2-dashboard')
  async getV2Dashboard(@Headers('authorization') authHeader?: string) {
    const data = await this.studentPortalService.getV2Dashboard(extractBearer(authHeader));
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  /** The name and photo shown on the student's own screens. */
  @Get('profile')
  async getProfile(@Headers('authorization') authHeader?: string) {
    return { success: true, data: await this.studentPortalService.getSelfProfile(extractBearer(authHeader)), timestamp: new Date().toISOString() };
  }

  /** `photo` is a data URL; null removes the photo. */
  @Put('profile/photo')
  async setProfilePhoto(@Headers('authorization') authHeader: string | undefined, @Body() body: { photo?: unknown }) {
    return { success: true, data: await this.studentPortalService.setProfilePhoto(extractBearer(authHeader), body?.photo ?? null), timestamp: new Date().toISOString() };
  }

  @Patch('profile')
  @HttpCode(HttpStatus.OK)
  async updateProfile(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpdateStudentSelfProfileInput
  ) {
    const validated = UpdateStudentSelfProfileSchema.parse(body);
    const data = await this.studentPortalService.updateSelfProfile(
      extractBearer(authHeader),
      validated
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('sessions/:sessionId/video-token')
  @HttpCode(HttpStatus.OK)
  async getEnrolledVideoToken(
    @Headers('authorization') authHeader: string | undefined,
    @Param('sessionId') sessionId: string
  ) {
    const data = await this.studentPortalService.getEnrolledStudentVideoAccess(
      extractBearer(authHeader),
      sessionId
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('sessions/:sessionId/confirm-join')
  async confirmJoin(@Headers('authorization') auth: string | undefined, @Param('sessionId') id: string) {
    return { success: true, data: await this.studentPortalService.confirmClassJoin(extractBearer(auth), id) };
  }

  @Get('sessions/:sessionId/sequence')
  async getSessionSequence(
    @Headers('authorization') authHeader: string | undefined,
    @Param('sessionId') sessionId: string
  ) {
    const data = await this.studentPortalService.getSessionSequenceForStudent(
      extractBearer(authHeader),
      sessionId
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('sessions/:sessionId/live-presentation')
  async getLivePresentation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('sessionId') sessionId: string
  ) {
    const data = await this.studentPortalService.getLivePresentationForStudent(
      extractBearer(authHeader),
      sessionId
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('billing-history')
  async billingHistory(@Headers('authorization') authHeader: string | undefined, @Query('page') page?: string) {
    const data = await this.studentPortalService.getBillingHistory(extractBearer(authHeader), Number(page ?? 1));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('invoices/:id/pdf')
  async invoicePdf(@Headers('authorization') authHeader: string | undefined, @Param('id') id: string, @Res() reply: FastifyReply) {
    const { invoice, pdf } = await this.studentPortalService.getInvoicePdfForStudent(extractBearer(authHeader), id);
    const filename = `invoice-${invoice.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`;
    return reply.header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'private, no-store')
      .send(Buffer.from(pdf));
  }

  @Post('book')
  @HttpCode(HttpStatus.OK)
  async bookSession(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: StudentPortalBookInput
  ) {
    const token = extractBearer(authHeader);
    const validated = StudentPortalBookSchema.parse(body);
    const data = await this.studentPortalService.bookSessionAsStudent(
      token,
      validated.sessionInstanceId,
      validated.attendanceMode
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('set-pin')
  @HttpCode(HttpStatus.OK)
  async setPin(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: SetStudentPinInput
  ) {
    const token = extractBearer(authHeader);
    const validated = SetStudentPinSchema.parse(body);
    const data = await this.studentPortalService.setPortalPin(token, validated.pinOrPassword);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Headers('authorization') authHeader?: string) {
    const token = extractBearer(authHeader);
    await this.studentPortalService.logout(token);
    return {
      success: true,
      timestamp: new Date().toISOString(),
    };
  }
}
