import {
  Controller,
  Get,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  StudentRequestOtpInput,
  StudentRequestOtpSchema,
  StudentVerifyOtpInput,
  StudentVerifyOtpSchema,
  StudentPinLoginInput,
  StudentPinLoginSchema,
  StudentTokenLoginInput,
  StudentTokenLoginSchema,
  StudentPortalBookInput,
  StudentPortalBookSchema,
  SetStudentPinInput,
  SetStudentPinSchema,
  StudentRequestPlanInput,
  StudentRequestPlanSchema,
  StudentBuyPlanInput,
  StudentBuyPlanSchema,
} from '@yogaos/contracts';
import { StudentPortalService } from './student-portal.service.js';

function extractBearer(authHeader?: string): string | undefined {
  if (!authHeader) return undefined;
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
}

@Controller('public/student-auth')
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

  @Post('token-login')
  @HttpCode(HttpStatus.OK)
  async tokenLogin(@Body() body: StudentTokenLoginInput) {
    const validated = StudentTokenLoginSchema.parse(body);
    const data = await this.studentPortalService.loginWithBookingToken(validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}

@Controller('public/student-portal')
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

  @Post('request-plan')
  @HttpCode(HttpStatus.OK)
  async requestPlan(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: StudentRequestPlanInput
  ) {
    const token = extractBearer(authHeader);
    const validated = StudentRequestPlanSchema.parse(body);
    const data = await this.studentPortalService.requestMembershipPlan(
      token,
      validated.membershipPlanId
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('buy-plan')
  @HttpCode(HttpStatus.OK)
  async buyPlan(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: StudentBuyPlanInput
  ) {
    const token = extractBearer(authHeader);
    const validated = StudentBuyPlanSchema.parse(body);
    const data = await this.studentPortalService.buyPlanAsStudent(token, validated);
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
