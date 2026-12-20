import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FastifyRequest, FastifyReply } from 'fastify';
import {
  RegisterRequest,
  RegisterRequestSchema,
  LoginRequest,
  LoginRequestSchema,
  SwitchTenantRequest,
  SwitchTenantRequestSchema,
  ForgotPasswordRequest,
  ForgotPasswordRequestSchema,
  ResetPasswordRequest,
  ResetPasswordRequestSchema,
  VerifyLoginChallengeRequest,
  VerifyLoginChallengeRequestSchema,
  UnifiedLoginRequest,
  UnifiedLoginRequestSchema,
  UnifiedLoginSelectRequest,
  UnifiedLoginSelectRequestSchema,
  ExchangeHandoffRequest,
  ExchangeHandoffRequestSchema,
} from '@yogaos/contracts';
import { AuthService } from './auth.service.js';
import { UnifiedAuthService } from './unified-auth.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimitGuard, RateLimit } from '../../common/guards/rate-limit.guard.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

@Controller('auth')
@UseGuards(RateLimitGuard)
@RateLimit(30, 60)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly unifiedAuthService: UnifiedAuthService
  ) {}

  @Post('unified-login')
  @RateLimit(15, 60)
  @HttpCode(HttpStatus.OK)
  async unifiedLogin(
    @Body() body: UnifiedLoginRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = UnifiedLoginRequestSchema.parse(body);
    const result = await this.unifiedAuthService.unifiedLogin(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('unified-login/select')
  @RateLimit(15, 60)
  @HttpCode(HttpStatus.OK)
  async selectWorkspace(
    @Body() body: UnifiedLoginSelectRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = UnifiedLoginSelectRequestSchema.parse(body);
    const result = await this.unifiedAuthService.selectWorkspace(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('exchange-handoff')
  @RateLimit(20, 60)
  @HttpCode(HttpStatus.OK)
  async exchangeHandoff(@Body() body: ExchangeHandoffRequest) {
    const validated = ExchangeHandoffRequestSchema.parse(body);
    const result = await this.unifiedAuthService.exchangeHandoff(validated);
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('register')
  async register(
    @Body() body: RegisterRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply
  ) {
    const validated = RegisterRequestSchema.parse(body);
    const result = await this.authService.register(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });


    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('login')
  @RateLimit(15, 60)
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply
  ) {
    const validated = LoginRequestSchema.parse(body);
    const result = await this.authService.login(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });


    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply
  ) {
    const authHeader = req.headers['authorization'];
    const sessionToken = authHeader?.startsWith('Bearer ')
      ? authHeader.substring(7)
      : undefined;

    if (sessionToken) {
      await this.authService.logout(sessionToken);
    }

    res.clearCookie('yogaos_session', { path: '/' });

    return {
      success: true,
      message: 'Logged out successfully',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    const profile = await this.authService.getProfile(user.id);
    return {
      success: true,
      data: {
        ...profile,
        memberships: user.portal === 'ACADEMY' ? [] : profile.memberships,
        portal: user.portal,
        activeTenantId: user.activeTenantId,
        activeRole: user.activeRole,
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post('switch-tenant')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  async switchTenant(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: SwitchTenantRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = SwitchTenantRequestSchema.parse(body);
    const result = await this.authService.switchTenant(
      user.id,
      user.sessionId,
      validated.tenantId,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      }
    );

    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body() body: ForgotPasswordRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = ForgotPasswordRequestSchema.parse(body);
    const result = await this.authService.forgotPassword(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() body: ResetPasswordRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = ResetPasswordRequestSchema.parse(body);
    const result = await this.authService.resetPassword(validated, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('login/verify-challenge')
  @RateLimit(10, 60)
  @HttpCode(HttpStatus.OK)
  async verifyLoginChallenge(
    @Body() body: VerifyLoginChallengeRequest,
    @Req() req: FastifyRequest
  ) {
    const validated = VerifyLoginChallengeRequestSchema.parse(body);
    const result = await this.authService.verifyLoginChallenge(validated.token, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }
}
