import {validateAssetFolder} from '../media/media-folder-validation.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { prisma, ElementType, MediaType } from '@yogaos/database';
import {
  CreateElementTemplateInput,
  ElementTemplateListQuery,
  UpdateElementTemplateInput,
  validateAndNormalizeElementConfig,
} from '@yogaos/timeline-engine';
import { AuditService } from '../../common/services/audit.service.js';

const ELEMENT_MEDIA_INCLUDE = {
  createdByUser: { select: { id: true, fullName: true, email: true } },
  mediaAsset: {
    select: {
      id: true,
      title: true,
      url: true,
      mimeType: true,
      mediaType: true,
      durationSeconds: true,
      metadata: true,
      sourceKind: true,
    },
  },
  phaseAAudio: {
    select: {
      id: true,
      title: true,
      url: true,
      mimeType: true,
      mediaType: true,
      durationSeconds: true,
      metadata: true,
      sourceKind: true,
    },
  },
  phaseBAudio: {
    select: {
      id: true,
      title: true,
      url: true,
      mimeType: true,
      mediaType: true,
      durationSeconds: true,
      metadata: true,
      sourceKind: true,
    },
  },
};

@Injectable()
export class ElementTemplatesService {
  constructor(private readonly audit: AuditService) {}

  private async validateReferencedAudioAssets(
    tenantId: string,
    ids: {
      mediaAssetId: string | null;
      phaseAAudioMediaId: string | null;
      phaseBAudioMediaId: string | null;
      spokenAssetIds?:string[];
    }
  ): Promise<Map<string, { durationMs: number | null }>> {
    const uniqueIds = Array.from(
      new Set(
        [ids.mediaAssetId, ids.phaseAAudioMediaId, ids.phaseBAudioMediaId,...(ids.spokenAssetIds??[])].filter(
          (v): v is string => Boolean(v)
        )
      )
    );

    const resolved = new Map<string, { durationMs: number | null }>();
    if (uniqueIds.length === 0) return resolved;

    const assets = await prisma.mediaAsset.findMany({
      where: {
        id: { in: uniqueIds },
        deletedAt: null,
        isArchived: false,
      },
    });

    if (assets.length !== uniqueIds.length) {
      throw new NotFoundException(
        'One or more referenced audio assets could not be found or are archived'
      );
    }

    for (const asset of assets) {
      if (asset.tenantId && asset.tenantId !== tenantId) {
        throw new ForbiddenException(
          `Cross-tenant media association denied for asset ${asset.id}`
        );
      }
      if (asset.mediaType !== MediaType.AUDIO) {
        throw new BadRequestException(
          `Media asset "${asset.title}" must be of type AUDIO`
        );
      }
      const metaDurationMs = Number((asset.metadata as any)?.durationMs);
      const durationMs = Number.isFinite(metaDurationMs) && metaDurationMs > 0
        ? Math.round(metaDurationMs)
        : asset.durationSeconds
          ? asset.durationSeconds * 1000
          : null;
      resolved.set(asset.id, { durationMs });
    }

    return resolved;
  }

  private enrichConfigWithMediaDurations(
    elementType: ElementType,
    config: Record<string, any>,
    mediaDurations: Map<string, { durationMs: number | null }>
  ) {
    const next = { ...config };
    if(Array.isArray(next.spokenAssets))next.spokenAssets=next.spokenAssets.map((asset:any)=>({...asset,durationMs:mediaDurations.get(asset.mediaAssetId)?.durationMs??asset.durationMs}));
    if (elementType === 'VOICEOVER' || elementType === 'SUPPORTING_AUDIO') {
      if (next.mediaAssetId && mediaDurations.has(next.mediaAssetId)) {
        const knownMs = mediaDurations.get(next.mediaAssetId)!.durationMs;
        if (knownMs !== null) {
          next.audioDurationMs = knownMs;
        }
      }
    } else if (elementType === 'REPETITION_LOOP') {
      if (next.phaseAAudioMediaId && mediaDurations.has(next.phaseAAudioMediaId)) {
        const knownMs = mediaDurations.get(next.phaseAAudioMediaId)!.durationMs;
        if (knownMs !== null) next.phaseAAudioDurationMs = knownMs;
      }
      if (next.phaseBAudioMediaId && mediaDurations.has(next.phaseBAudioMediaId)) {
        const knownMs = mediaDurations.get(next.phaseBAudioMediaId)!.durationMs;
        if (knownMs !== null) next.phaseBAudioDurationMs = knownMs;
      }
    }
    return next;
  }

  async list(tenantId: string, query: ElementTemplateListQuery) {
    const where: any = {
      tenantId,
      deletedAt: null,
    };
    if(query.unfiledOnly&&!query.folderId)where.folderId=null;
    if(query.folderId){
      const folder=await (prisma as any).mediaFolder.findFirst({where:{id:query.folderId,tenantId,category:'ELEMENTS'}});
      if(!folder)throw new NotFoundException('Element folder not found');
      where.folderId=query.folderId;
    }

    if (!query.includeArchived) {
      where.isArchived = false;
    }

    if (query.elementType) {
      where.elementType = query.elementType as ElementType;
    }

    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { tags: { has: search } },
      ];
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 24;
    const skip = (page - 1) * limit;

    const [total, items] = await Promise.all([
      prisma.elementTemplate.count({ where }),
      prisma.elementTemplate.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: ELEMENT_MEDIA_INCLUDE,
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getById(tenantId: string, id: string) {
    const item = await prisma.elementTemplate.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: ELEMENT_MEDIA_INCLUDE,
    });
    if (!item) {
      throw new NotFoundException(`Element template '${id}' not found`);
    }
    return item;
  }

  async create(
    tenantId: string,
    input: CreateElementTemplateInput,
    userId: string
  ) {
    const folderId=await validateAssetFolder(tenantId,input.folderId,'ELEMENTS');
    const initial = validateAndNormalizeElementConfig(input.elementType, input.config);
    const mediaDurations = await this.validateReferencedAudioAssets(tenantId, {
      mediaAssetId: initial.mediaAssetId,
      phaseAAudioMediaId: initial.phaseAAudioMediaId,
      phaseBAudioMediaId: initial.phaseBAudioMediaId,
      spokenAssetIds: ((initial.config as any).spokenAssets??[]).map((asset:any)=>asset.mediaAssetId),
    });

    const enrichedConfig = this.enrichConfigWithMediaDurations(
      input.elementType as ElementType,
      initial.config as Record<string, any>,
      mediaDurations
    );
    const finalValidation = validateAndNormalizeElementConfig(
      input.elementType,
      enrichedConfig
    );

    const blockingErrors = finalValidation.issues.filter((i) => i.severity === 'ERROR');
    if (blockingErrors.length > 0) {
      throw new BadRequestException(blockingErrors.map((e) => e.message).join(' '));
    }

    const created = await prisma.elementTemplate.create({
      data: {
        tenantId,
        createdByUserId: userId,
        folderId,
        title: input.title,
        description: input.description,
        elementType: input.elementType as ElementType,
        config: finalValidation.config as any,
        defaultDurationMs: finalValidation.defaultDurationMs,
        mediaAssetId: finalValidation.mediaAssetId,
        phaseAAudioMediaId: finalValidation.phaseAAudioMediaId,
        phaseBAudioMediaId: finalValidation.phaseBAudioMediaId,
        tags: input.tags ?? [],
      },
      include: ELEMENT_MEDIA_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ELEMENT_TEMPLATE_CREATED',
      resourceType: 'ELEMENT_TEMPLATE',
      resourceId: created.id,
      details: {
        title: created.title,
        elementType: created.elementType,
        defaultDurationMs: created.defaultDurationMs,
      },
    });

    return { ...created, validationIssues: finalValidation.issues };
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateElementTemplateInput,
    userId: string
  ) {
    const existing = await this.getById(tenantId, id);

    let nextConfig = existing.config as Record<string, any>;
    let defaultDurationMs = existing.defaultDurationMs;
    let mediaAssetId = existing.mediaAssetId;
    let phaseAAudioMediaId = existing.phaseAAudioMediaId;
    let phaseBAudioMediaId = existing.phaseBAudioMediaId;
    let issues: ReturnType<typeof validateAndNormalizeElementConfig>['issues'] = [];

    if (input.config) {
      const initial = validateAndNormalizeElementConfig(
        existing.elementType as any,
        input.config
      );
      const mediaDurations = await this.validateReferencedAudioAssets(tenantId, {
        mediaAssetId: initial.mediaAssetId,
        phaseAAudioMediaId: initial.phaseAAudioMediaId,
        phaseBAudioMediaId: initial.phaseBAudioMediaId,
      spokenAssetIds: ((initial.config as any).spokenAssets??[]).map((asset:any)=>asset.mediaAssetId),
      });
      const enriched = this.enrichConfigWithMediaDurations(
        existing.elementType,
        initial.config as Record<string, any>,
        mediaDurations
      );
      const finalValidation = validateAndNormalizeElementConfig(
        existing.elementType as any,
        enriched
      );
      const blockingErrors = finalValidation.issues.filter((i) => i.severity === 'ERROR');
      if (blockingErrors.length > 0) {
        throw new BadRequestException(blockingErrors.map((e) => e.message).join(' '));
      }
      nextConfig = finalValidation.config as any;
      defaultDurationMs = finalValidation.defaultDurationMs;
      mediaAssetId = finalValidation.mediaAssetId;
      phaseAAudioMediaId = finalValidation.phaseAAudioMediaId;
      phaseBAudioMediaId = finalValidation.phaseBAudioMediaId;
      issues = finalValidation.issues;
    }

    const updated = await prisma.elementTemplate.update({
      where: { id: existing.id },
      data: {
        title: input.title ?? existing.title,
        description:
          input.description !== undefined ? input.description : existing.description,
        config: nextConfig,
        defaultDurationMs,
        mediaAssetId,
        phaseAAudioMediaId,
        phaseBAudioMediaId,
        tags: input.tags ?? existing.tags,
        isArchived:
          input.isArchived !== undefined ? input.isArchived : existing.isArchived,
        deletedAt: input.isArchived === false ? null : existing.deletedAt,
      },
      include: ELEMENT_MEDIA_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ELEMENT_TEMPLATE_UPDATED',
      resourceType: 'ELEMENT_TEMPLATE',
      resourceId: updated.id,
      details: {
        title: updated.title,
        isArchived: updated.isArchived,
        defaultDurationMs: updated.defaultDurationMs,
      },
    });

    return { ...updated, validationIssues: issues };
  }

  async duplicate(tenantId: string, id: string, userId: string) {
    const existing = await this.getById(tenantId, id);

    const duplicated = await prisma.elementTemplate.create({
      data: {
        tenantId,
        createdByUserId: userId,
        folderId: existing.folderId,
        title: `${existing.title} (Copy)`,
        description: existing.description,
        elementType: existing.elementType,
        config: existing.config as any,
        defaultDurationMs: existing.defaultDurationMs,
        mediaAssetId: existing.mediaAssetId,
        phaseAAudioMediaId: existing.phaseAAudioMediaId,
        phaseBAudioMediaId: existing.phaseBAudioMediaId,
        tags: existing.tags,
        isArchived: false,
      },
      include: ELEMENT_MEDIA_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ELEMENT_TEMPLATE_DUPLICATED',
      resourceType: 'ELEMENT_TEMPLATE',
      resourceId: duplicated.id,
      details: { sourceTemplateId: id, title: duplicated.title },
    });

    return duplicated;
  }

  async archive(tenantId: string, id: string, userId: string) {
    const existing = await this.getById(tenantId, id);

    await prisma.elementTemplate.update({
      where: { id: existing.id },
      data: {
        isArchived: true,
        deletedAt: new Date(),
      },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ELEMENT_TEMPLATE_ARCHIVED',
      resourceType: 'ELEMENT_TEMPLATE',
      resourceId: existing.id,
      details: { title: existing.title },
    });

    return { success: true, archived: true };
  }
}
