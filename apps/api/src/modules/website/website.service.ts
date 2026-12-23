import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { prisma, LeadSource, LeadStatus } from '@yogaos/database';
import {
  createDefaultStudioWebsiteConfig,
  createDefaultWebsiteLanding,
  OwnerStudioWebsiteState,
  PublicStudioWebsitePayload,
  PublicWebsiteBatchSummary,
  PublicWebsiteBranch,
  PublicWebsiteCourse,
  PublicWebsiteInquiryRequest,
  PublicWebsiteProduct,
  PublicWebsiteTeacher,
  StudioWebsiteConfig,
  StudioWebsiteConfigSchema,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { shopProducts } from '../institute/shop-stock.js';

function assertUniquePageSlugs(config: StudioWebsiteConfig) {
  const seen = new Set<string>();
  for (const page of config.pages) {
    if (seen.has(page.slug)) {
      throw new BadRequestException(`Duplicate page slug "${page.slug}"`);
    }
    seen.add(page.slug);
  }
  if (!seen.has('home')) {
    throw new BadRequestException('Website must include a "home" page');
  }
}

/** Websites saved before the home page editor existed get the default home page. */
function withLanding(config: StudioWebsiteConfig): StudioWebsiteConfig {
  return config.landing ? config : { ...config, landing: createDefaultWebsiteLanding(config.branding.studioName) };
}

function parseConfigOrFallback(
  raw: unknown,
  studioName: string,
  slug: string
): StudioWebsiteConfig {
  const parsed = StudioWebsiteConfigSchema.safeParse(raw);
  if (parsed.success) return withLanding(parsed.data);
  return createDefaultStudioWebsiteConfig(studioName, slug);
}

@Injectable()
export class WebsiteService {
  constructor(private readonly audit: AuditService) {}

  private async getActiveOrgById(tenantId: string) {
    const org = await prisma.organization.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        timezone: true,
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  private async getActiveOrgBySlug(slug: string) {
    const org = await prisma.organization.findUnique({
      where: { slug: slug.trim().toLowerCase() },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        timezone: true,
        deletedAt: true,
      },
    });
    if (!org || org.deletedAt) {
      throw new NotFoundException(`Studio "${slug}" not found`);
    }
    return org;
  }

  private async loadPublicDataForTenant(tenantId: string, currency: string): Promise<{
    batches: PublicWebsiteBatchSummary[];
    teachers: PublicWebsiteTeacher[];
    branches: PublicWebsiteBranch[];
    courses: PublicWebsiteCourse[];
    products: PublicWebsiteProduct[];
  }> {
    const [batches, teachers, branches, courses, products] = await Promise.all([
      prisma.classBatch.findMany({
        where: {
          tenantId,
          status: { in: ['ACTIVE', 'PUBLISHED'] },
          category: { not: 'YTTC' }, // sold through its course, not as a class
          deletedAt: null,
        },
        include: {
          branch: {
            select: { name: true, city: true, streetAddress: true },
          },
          instructor: {
            select: {
              fullName: true,
              instructorProfiles: {
                where: { tenantId, isActive: true },
                select: { displayName: true, bio: true },
                take: 1,
              },
            },
          },
          weeklySlots: {
            where: { isActive: true },
            orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
            select: {
              id: true,
              dayOfWeek: true,
              startTime: true,
              endTime: true,
              title: true,
            },
          },
          pricingPackages: {
            where: { isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { effectivePrice: 'asc' }],
            select: {
              id: true,
              name: true,
              intervalType: true,
              durationDays: true,
              price: true,
              effectivePrice: true,
              currency: true,
              discountType: true,
              discountValue: true,
            },
          },
        },
        orderBy: [{ startDate: 'asc' }, { name: 'asc' }],
        take: 100,
      }),
      prisma.instructorProfile.findMany({
        where: { tenantId, isActive: true },
        select: {
          id: true,
          displayName: true,
          bio: true,
          certifications: true,
          teachingStyles: true,
        },
        orderBy: { displayName: 'asc' },
        take: 100,
      }),
      prisma.branch.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          city: true,
          state: true,
          streetAddress: true,
        },
        orderBy: { name: 'asc' },
      }),
      prisma.instituteCourse.findMany({
        where: { tenantId, status: 'OPEN' },
        select: { id: true, name: true, kind: true, hours: true, durationDays: true, feeMinor: true, imageUrl: true },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      shopProducts(prisma, tenantId),
    ]);

    return {
      batches: batches.map((b) => {
        const profile = b.instructor?.instructorProfiles?.[0];
        return {
          id: b.id,
          name: b.name,
          description: b.description,
          category: b.category,
          customCategoryLabel: b.customCategoryLabel,
          deliveryMode: b.deliveryMode as 'OFFLINE' | 'ONLINE' | 'HYBRID',
          branchName: b.branch.name,
          branchCity: b.branch.city,
          branchAddress: b.branch.streetAddress,
          instructorName: profile?.displayName ?? b.instructor?.fullName ?? null,
          instructorBio: profile?.bio ?? null,
          startDate: b.startDate.toISOString(),
          endDate: b.endDate ? b.endDate.toISOString() : null,
          capacity: b.capacity,
          sessionDurationMins: b.sessionDurationMins,
          dropInPrice: b.dropInPrice !== null ? Number(b.dropInPrice) : null,
          currency,
          weeklySlots: b.weeklySlots.map((slot) => ({
            id: slot.id,
            dayOfWeek: slot.dayOfWeek,
            startTime: slot.startTime,
            endTime: slot.endTime,
            title: slot.title,
          })),
          pricingPackages: b.pricingPackages.map((pkg) => ({
            id: pkg.id,
            name: pkg.name,
            intervalType: pkg.intervalType,
            durationDays: pkg.durationDays,
            price: Number(pkg.price),
            effectivePrice: Number(pkg.effectivePrice),
            currency: pkg.currency || currency,
            discountType: pkg.discountType,
            discountValue: Number(pkg.discountValue),
          })),
        };
      }),
      teachers: teachers.map((t) => ({
        id: t.id,
        displayName: t.displayName,
        bio: t.bio,
        certifications: t.certifications ?? [],
        teachingStyles: t.teachingStyles ?? [],
      })),
      branches,
      courses,
      // Visitors see whether an item is available, not how many are left.
      products: products.slice(0, 100).map(({ available, ...p }) => ({ ...p, inStock: available > 0 })),
    };
  }

  async getOwnerState(tenantId: string): Promise<OwnerStudioWebsiteState> {
    const org = await this.getActiveOrgById(tenantId);
    const record = await prisma.studioWebsite.findUnique({ where: { tenantId } });

    const draftConfig = record
      ? parseConfigOrFallback(record.draftConfig, org.name, org.slug)
      : createDefaultStudioWebsiteConfig(org.name, org.slug);

    const publishedParsed = record?.publishedConfig
      ? StudioWebsiteConfigSchema.safeParse(record.publishedConfig)
      : null;

    return {
      studio: org,
      version: record?.version ?? 0,
      publishedAt: record?.publishedAt ? record.publishedAt.toISOString() : null,
      hasPublishedVersion: Boolean(publishedParsed?.success),
      publicBasePath: `/site/${org.slug}`,
      draftConfig,
      publishedConfig: publishedParsed?.success ? withLanding(publishedParsed.data) : null,
      updatedAt: record?.updatedAt ? record.updatedAt.toISOString() : null,
    };
  }

  async saveDraft(
    tenantId: string,
    actorUserId: string,
    rawConfig: unknown
  ): Promise<OwnerStudioWebsiteState> {
    const org = await this.getActiveOrgById(tenantId);
    const config = StudioWebsiteConfigSchema.parse(rawConfig);
    assertUniquePageSlugs(config);

    await prisma.studioWebsite.upsert({
      where: { tenantId },
      create: {
        tenantId,
        draftConfig: config as any,
        updatedByUserId: actorUserId,
      },
      update: {
        draftConfig: config as any,
        updatedByUserId: actorUserId,
      },
    });

    await this.audit.log({
      tenantId,
      userId: actorUserId,
      action: 'WEBSITE_DRAFT_UPDATED',
      resourceType: 'StudioWebsite',
      resourceId: tenantId,
      details: { pageCount: config.pages.length },
    });

    return this.getOwnerState(tenantId);
  }

  async publish(tenantId: string, actorUserId: string): Promise<OwnerStudioWebsiteState> {
    const org = await this.getActiveOrgById(tenantId);
    const existing = await prisma.studioWebsite.findUnique({ where: { tenantId } });

    const draftConfig = existing
      ? StudioWebsiteConfigSchema.parse(existing.draftConfig)
      : createDefaultStudioWebsiteConfig(org.name, org.slug);
    assertUniquePageSlugs(draftConfig);

    const nextVersion = (existing?.version ?? 0) + 1;
    const now = new Date();

    await prisma.studioWebsite.upsert({
      where: { tenantId },
      create: {
        tenantId,
        draftConfig: draftConfig as any,
        publishedConfig: draftConfig as any,
        publishedAt: now,
        version: nextVersion,
        updatedByUserId: actorUserId,
      },
      update: {
        publishedConfig: draftConfig as any,
        publishedAt: now,
        version: nextVersion,
        updatedByUserId: actorUserId,
      },
    });

    await this.audit.log({
      tenantId,
      userId: actorUserId,
      action: 'WEBSITE_PUBLISHED',
      resourceType: 'StudioWebsite',
      resourceId: tenantId,
      details: { version: nextVersion, pageCount: draftConfig.pages.length },
    });

    return this.getOwnerState(tenantId);
  }

  async restoreDraftFromPublished(
    tenantId: string,
    actorUserId: string
  ): Promise<OwnerStudioWebsiteState> {
    await this.getActiveOrgById(tenantId);
    const existing = await prisma.studioWebsite.findUnique({ where: { tenantId } });
    if (!existing?.publishedConfig) {
      throw new BadRequestException('No published website version exists yet to restore.');
    }
    const published = StudioWebsiteConfigSchema.parse(existing.publishedConfig);

    await prisma.studioWebsite.update({
      where: { tenantId },
      data: {
        draftConfig: published as any,
        updatedByUserId: actorUserId,
      },
    });

    await this.audit.log({
      tenantId,
      userId: actorUserId,
      action: 'WEBSITE_DRAFT_RESTORED',
      resourceType: 'StudioWebsite',
      resourceId: tenantId,
      details: { version: existing.version },
    });

    return this.getOwnerState(tenantId);
  }

  async getOwnerPreview(tenantId: string): Promise<PublicStudioWebsitePayload> {
    const org = await this.getActiveOrgById(tenantId);
    const record = await prisma.studioWebsite.findUnique({ where: { tenantId } });
    const draftConfig = record
      ? parseConfigOrFallback(record.draftConfig, org.name, org.slug)
      : createDefaultStudioWebsiteConfig(org.name, org.slug);
    const publicData = await this.loadPublicDataForTenant(org.id, org.currency);

    return {
      studio: org,
      version: record?.version ?? 0,
      publishedAt: record?.publishedAt ? record.publishedAt.toISOString() : null,
      isPreview: true,
      config: draftConfig,
      ...publicData,
    };
  }

  async getLatestPublishedWebsite(): Promise<PublicStudioWebsitePayload> {
    const latest = await prisma.studioWebsite.findFirst({
      where: {
        publishedAt: { not: null },
        organization: { deletedAt: null },
      },
      orderBy: { publishedAt: 'desc' },
      select: {
        organization: { select: { slug: true } },
      },
    });
    if (!latest?.organization?.slug) {
      throw new NotFoundException('No published studio website found yet.');
    }
    return this.getPublicWebsite(latest.organization.slug);
  }

  /**
   * Public listing data (studio, batches with pricing, teachers, branches) that does not
   * need a published website. Powers the academy's default public home page.
   */
  async getPublicShowcase(slug: string) {
    const org = await this.getActiveOrgBySlug(slug);
    // Courses and products only go public through a published website: the owner has seen the page by then.
    const { courses: _courses, products: _products, ...publicData } = await this.loadPublicDataForTenant(org.id, org.currency);
    return {
      studio: { id: org.id, name: org.name, slug: org.slug, currency: org.currency, timezone: org.timezone },
      ...publicData,
    };
  }

  async getPublicWebsite(slug: string): Promise<PublicStudioWebsitePayload> {
    const org = await this.getActiveOrgBySlug(slug);
    const record = await prisma.studioWebsite.findUnique({ where: { tenantId: org.id } });
    if (!record?.publishedConfig) {
      throw new NotFoundException('No published website found for this studio.');
    }
    const parsed = StudioWebsiteConfigSchema.safeParse(record.publishedConfig);
    if (!parsed.success) {
      throw new NotFoundException('Published website configuration is unavailable.');
    }
    const publicData = await this.loadPublicDataForTenant(org.id, org.currency);

    return {
      studio: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        currency: org.currency,
        timezone: org.timezone,
      },
      version: record.version,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      isPreview: false,
      config: {
        ...withLanding(parsed.data),
        navigation: parsed.data.navigation
          .filter((n) => n.visible)
          .sort((a, b) => a.order - b.order),
        pages: parsed.data.pages
          .filter((p) => p.visible)
          .map((p) => ({
            ...p,
            sections: p.sections
              .filter((s) => s.visible)
              .sort((a, b) => a.order - b.order),
          })),
      },
      ...publicData,
    };
  }

  async getPublicBatchDetail(
    slug: string,
    batchId: string
  ): Promise<{ studio: { id: string; name: string; slug: string; currency: string; timezone: string }; batch: PublicWebsiteBatchSummary }> {
    const org = await this.getActiveOrgBySlug(slug);
    const batch = await prisma.classBatch.findFirst({
      where: {
        id: batchId,
        tenantId: org.id,
        status: { in: ['ACTIVE', 'PUBLISHED'] },
        category: { not: 'YTTC' },
        deletedAt: null,
      },
      include: {
        branch: {
          select: { name: true, city: true, streetAddress: true },
        },
        instructor: {
          select: {
            fullName: true,
            instructorProfiles: {
              where: { tenantId: org.id, isActive: true },
              select: { displayName: true, bio: true },
              take: 1,
            },
          },
        },
        weeklySlots: {
          where: { isActive: true },
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
          select: {
            id: true,
            dayOfWeek: true,
            startTime: true,
            endTime: true,
            title: true,
          },
        },
        pricingPackages: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { effectivePrice: 'asc' }],
          select: {
            id: true,
            name: true,
            intervalType: true,
            durationDays: true,
            price: true,
            effectivePrice: true,
            currency: true,
            discountType: true,
            discountValue: true,
          },
        },
      },
    });
    if (!batch) {
      throw new NotFoundException('Active class batch not found.');
    }
    const profile = batch.instructor?.instructorProfiles?.[0];
    return {
      studio: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        currency: org.currency,
        timezone: org.timezone,
      },
      batch: {
        id: batch.id,
        name: batch.name,
        description: batch.description,
        category: batch.category,
        customCategoryLabel: batch.customCategoryLabel,
        deliveryMode: batch.deliveryMode as 'OFFLINE' | 'ONLINE' | 'HYBRID',
        branchName: batch.branch.name,
        branchCity: batch.branch.city,
        branchAddress: batch.branch.streetAddress,
        instructorName: profile?.displayName ?? batch.instructor?.fullName ?? null,
        instructorBio: profile?.bio ?? null,
        startDate: batch.startDate.toISOString(),
        endDate: batch.endDate ? batch.endDate.toISOString() : null,
        capacity: batch.capacity,
        sessionDurationMins: batch.sessionDurationMins,
        dropInPrice: batch.dropInPrice !== null ? Number(batch.dropInPrice) : null,
        currency: org.currency,
        weeklySlots: batch.weeklySlots.map((slot) => ({
          id: slot.id,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          title: slot.title,
        })),
        pricingPackages: batch.pricingPackages.map((pkg) => ({
          id: pkg.id,
          name: pkg.name,
          intervalType: pkg.intervalType,
          durationDays: pkg.durationDays,
          price: Number(pkg.price),
          effectivePrice: Number(pkg.effectivePrice),
          currency: pkg.currency || org.currency,
          discountType: pkg.discountType,
          discountValue: Number(pkg.discountValue),
        })),
      },
    };
  }

  async submitPublicInquiry(slug: string, payload: PublicWebsiteInquiryRequest) {
    const org = await this.getActiveOrgBySlug(slug);
    let branchId: string | null = null;
    if (payload.branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: payload.branchId, tenantId: org.id, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        throw new BadRequestException('Selected branch is invalid for this studio.');
      }
      branchId = branch.id;
    }

    const lead = await prisma.lead.create({
      data: {
        tenantId: org.id,
        branchId,
        fullName: payload.fullName.trim(),
        phone: payload.phone.trim(),
        email: payload.email ? payload.email.trim().toLowerCase() : null,
        source: LeadSource.WEBSITE,
        interestedProgram: payload.interestedProgram?.trim() || null,
        status: LeadStatus.NEW,
        notes: payload.notes?.trim() || null,
      },
      select: { id: true, createdAt: true },
    });

    await this.audit.log({
      tenantId: org.id,
      branchId,
      userId: null,
      action: 'PUBLIC_WEBSITE_INQUIRY_CREATED',
      resourceType: 'Lead',
      resourceId: lead.id,
      details: { source: 'WEBSITE', interestedProgram: payload.interestedProgram || null },
    });

    return {
      id: lead.id,
      receivedAt: lead.createdAt.toISOString(),
      message: 'Thank you! Our studio team has received your inquiry.',
    };
  }
}
