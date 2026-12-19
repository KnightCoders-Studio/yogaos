import {
  Controller,
  Param,
  UseGuards,
  Get,
  Post,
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
} from '@yogaos/contracts';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { StudentPortalService } from './student-portal.service.js';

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
}

@Controller('public/student-portal')
@UseGuards(RateLimitGuard)
@RateLimit(60,60)
export class StudentPortalController {
  constructor(private readonly studentPortalService: StudentPortalService) {}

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
