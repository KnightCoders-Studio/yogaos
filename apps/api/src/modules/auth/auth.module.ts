import { Module, Global } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthController } from './auth.controller.js';
import { AuditController } from '../../common/controllers/audit.controller.js';
import { AuthService } from './auth.service.js';
import { LoginHardeningService } from './login-hardening.service.js';
import { EphemeralAuthStoreService } from './ephemeral-auth-store.service.js';
import { UnifiedAuthService } from './unified-auth.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';

@Global()
@Module({
  controllers: [AuthController, AuditController],
  providers: [
    AuthService,
    LoginHardeningService,
    EphemeralAuthStoreService,
    UnifiedAuthService,
    CryptoService,
    AuditService,
    TenantContextService,
    AuthGuard,
    RateLimitGuard,
    RolesGuard,
    BranchScopeGuard,
    Reflector,
  ],
  exports: [
    AuthService,
    LoginHardeningService,
    EphemeralAuthStoreService,
    UnifiedAuthService,
    CryptoService,
    AuditService,
    TenantContextService,
    AuthGuard,
    RateLimitGuard,
    RolesGuard,
    BranchScopeGuard,
    Reflector,
  ],
})
export class AuthModule {}
