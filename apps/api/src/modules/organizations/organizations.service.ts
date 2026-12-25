import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import {
  OrganizationDetails,
  MembershipSummary,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';

@Injectable()
export class OrganizationsService {
  constructor(private readonly audit: AuditService) {}

  async getUserOrganizations(userId: string): Promise<MembershipSummary[]> {
    const memberships = await prisma.organizationMember.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        organization: {
          deletedAt: null,
        },
      },
      include: {
        organization: true,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    return memberships.map((m) => ({
      id: m.id,
      tenantId: m.tenantId,
      organizationName: m.organization.name,
      organizationSlug: m.organization.slug,
      role: m.role as any,
      status: m.status as any,
    }));
  }

  async getOrganizationById(tenantId: string): Promise<any> {
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
    });

    if (!org || org.deletedAt) {
      throw new NotFoundException('Organization not found');
    }

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      legalEntityName: org.legalEntityName,
      currency: org.currency,
      timezone: org.timezone,
      isGstRegistered: org.isGstRegistered,
      gstin: org.gstin,
      panNumber: org.panNumber,
      billingAddress: org.billingAddress,
      settings: org.settings,
      createdAt: org.createdAt.toISOString(),
    };
  }

  async updateOrganizationSettings(
    tenantId: string,
    data: any,
    userId: string
  ): Promise<any> {
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
    });

    if (!org || org.deletedAt) {
      throw new NotFoundException('Organization not found');
    }

    const updated = await prisma.organization.update({
      where: { id: tenantId },
      data: {
        name: data.name ?? undefined,
        legalEntityName: data.legalEntityName !== undefined ? data.legalEntityName : undefined,
        currency: data.currency ?? undefined,
        timezone: data.timezone ?? undefined,
        isGstRegistered: data.isGstRegistered !== undefined ? data.isGstRegistered : undefined,
        gstin: data.gstin !== undefined ? data.gstin : undefined,
        panNumber: data.panNumber !== undefined ? data.panNumber : undefined,
        billingAddress: data.billingAddress !== undefined ? data.billingAddress : undefined,
        settings: data.settings !== undefined ? data.settings : undefined,
      },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ORG_SETTINGS_UPDATED',
      resourceType: 'Organization',
      resourceId: tenantId,
      details: data,
    });

    return this.getOrganizationById(tenantId);
  }
}
