import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { prisma } from '@yogaos/database';
import { resolveEffectivePermissions, UserRoleType } from '@yogaos/permissions';
import { CryptoService } from '../services/crypto.service.js';
import { TenantContextService } from '../context/tenant-context.js';
import { AuthenticatedUser } from '../decorators/current-user.decorator.js';
import {isJourney} from './academy-role.js';
import {normalizeApiRoute,portalRouteDecision,managementOnboardingRoute} from './portal-policy.js';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly crypto: CryptoService;
  private readonly tenantContext: TenantContextService;

  constructor(
    crypto?: CryptoService,
    tenantContext?: TenantContextService
  ) {
    this.crypto = crypto || new CryptoService();
    this.tenantContext = tenantContext || new TenantContextService();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthenticatedUser }>();

    // 1. Extract session token from Authorization Header or Cookie
    const authHeader = request.headers['authorization'];
    let sessionToken: string | undefined;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      sessionToken = authHeader.substring(7);
    } else if (request.cookies?.['yogaos_session']) {
      sessionToken = request.cookies['yogaos_session'];
    }

    if (!sessionToken) {
      throw new UnauthorizedException('Authentication token is required');
    }

    // 2. Validate Session against database
    const tokenHash = this.crypto.hashToken(sessionToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              where: {
                status: 'ACTIVE',
                organization: { deletedAt: null },
              },
              include: {
                customRole: true,
                branchAccesses: {
                  select: { branchId: true },
                },
              },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session is invalid or has expired');
    }

    if (session.user.deletedAt) {
      throw new UnauthorizedException('User account has been deactivated');
    }

    // Portal is assigned on the server at login; never trust an Origin or custom header as a role.
    const route = normalizeApiRoute(request.url || '');
    const portal = session.portal;
    if(portal==='ACADEMY'&&!isJourney(session.user.academyJourney))throw new UnauthorizedException('Choose your academy account type at sign-in');
    const decision=portalRouteDecision(portal,route);
    if(decision==='reauthenticate')throw new UnauthorizedException('Please sign in again using the correct portal');
    if(decision==='forbidden')throw new ForbiddenException('This API is not available to your portal session');
    // 3. Resolve & Validate Active Tenant Context
    const requestedTenantId = portal === 'MANAGEMENT' ? request.headers['x-tenant-id'] as string | undefined : undefined;
    let activeTenantId = portal === 'MANAGEMENT' ? requestedTenantId || session.activeTenantId : null;

    let activeMembership = activeTenantId
      ? session.user.memberships.find((m) => m.tenantId === activeTenantId)
      : undefined;

    if (requestedTenantId && !activeMembership) {
      throw new ForbiddenException('User is not an active member of the requested organization');
    }

    if (portal === 'MANAGEMENT' && !activeMembership && !requestedTenantId && session.user.memberships.length > 0) {
      activeMembership = session.user.memberships[0];
      activeTenantId = activeMembership.tenantId;
    }

    if (portal === 'MANAGEMENT' && !activeMembership && !managementOnboardingRoute(route,request.method,session.user.canCreateStudio)) {
      throw new ForbiddenException('An active staff membership is required');
    }
    const effectivePermissions = activeMembership
      ? resolveEffectivePermissions({
          role: activeMembership.role as UserRoleType,
          customRolePermissions: activeMembership.customRole?.permissions ?? null,
        })
      : [];

    const allBranches = activeMembership
      ? activeMembership.role === 'OWNER'
        ? true
        : activeMembership.allBranches
      : true;

    const allowedBranchIds =
      activeMembership && !allBranches
        ? (activeMembership.branchAccesses?.map((b) => b.branchId) ?? [])
        : [];

    const authenticatedUser: AuthenticatedUser = {
      id: session.user.id,
      portal: portal as 'ACADEMY' | 'MANAGEMENT',
      canCreateStudio: session.user.canCreateStudio,
      academyJourney: isJourney(session.user.academyJourney)?session.user.academyJourney:undefined,
      email: session.user.email,
      fullName: session.user.fullName,
      phone: session.user.phone,
      isSuperAdmin: session.user.isSuperAdmin,
      activeTenantId: activeMembership?.tenantId || null,
      activeRole: activeMembership?.role || null,
      customRoleId: activeMembership?.customRoleId || null,
      customRoleName: activeMembership?.customRole?.name || null,
      effectivePermissions,
      allBranches,
      allowedBranchIds,
      sessionId: session.id,
    };

    request.user = authenticatedUser;

    // 4. Propagate Context via AsyncLocalStorage
    const ctxPayload = {
      userId: session.user.id,
      tenantId: activeMembership?.tenantId,
      userRole: activeMembership?.role,
      customRoleId: activeMembership?.customRoleId || null,
      effectivePermissions,
      branchScope: {
        allBranches,
        allowedBranchIds,
      },
      actorType: 'USER' as const,
      isSuperAdmin: session.user.isSuperAdmin,
      sessionId: session.id,
    };

    if (typeof (this.tenantContext as any).enterWith === 'function') {
      (this.tenantContext as any).enterWith(ctxPayload);
    } else {
      this.tenantContext.run(ctxPayload, () => {});
    }

    return true;
  }
}
