import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, prisma } from '@yogaos/database';
import {
  TimelineDocumentV2Schema,
  evaluateTimelineAt,
  extendTimelineAt,
  extractMediaAssetIdsFromTimeline,
  navigateTimelineActivityAt,
} from '@yogaos/timeline-engine';
import { AuditService } from '../../common/services/audit.service.js';
import {
  BranchScopeContext,
  assertBranchAllowed,
  assertSessionAccess,
} from '../../common/utils/branch-scope.util.js';

type Action = {
  action:
    | 'START'
    | 'PAUSE'
    | 'RESUME'
    | 'SEEK'
    | 'COMPLETE'
    | 'NEXT_ACTIVITY'
    | 'PREVIOUS_ACTIVITY'
    | 'SKIP'
    | 'REPEAT_ACTIVITY'
    | 'RESTART_ACTIVITY'
    | 'EXTEND';
  positionMs?: number;
  deltaMs?: number;
};

interface ConductorAccessActor {
  userId: string;
  role?: string;
  branchScope?: BranchScopeContext;
}

@Injectable()
export class ConductorV2Service {
  private db = (prisma as any).conductorV2Session;

  constructor(private readonly audit: AuditService) {}

  private assertConductorAccess(
    session: {
      instructorId: string;
      classSession?: { branchId: string; instructorId: string } | null;
    },
    actor?: ConductorAccessActor
  ) {
    if (!actor) return;

    const isPrivileged = actor.role === 'OWNER' || actor.role === 'MANAGER';
    if (session.classSession) {
      if (actor.branchScope) {
        assertBranchAllowed(session.classSession.branchId, actor.branchScope);
      }
      if (
        !isPrivileged &&
        session.classSession.instructorId !== actor.userId &&
        session.instructorId !== actor.userId
      ) {
        throw new ForbiddenException('You are not assigned to this class session.');
      }
      return;
    }

    if (!isPrivileged && session.instructorId !== actor.userId) {
      throw new ForbiddenException('You can only access your own Conductor V2 sessions.');
    }
  }

  private async state(tenantId: string, id: string, actor?: ConductorAccessActor) {
    const s = await this.db.findFirst({
      where: { id, tenantId },
      include: {
        sequenceVersion: true,
        classSession: {
          select: { id: true, branchId: true, instructorId: true, status: true },
        },
      },
    });
    if (!s) throw new NotFoundException('Conductor V2 session not found');
    this.assertConductorAccess(s, actor);

    const timeline = TimelineDocumentV2Schema.parse(s.timelineSnapshot);
    let position = s.positionMs;
    if (s.status === 'RUNNING' && s.resumedAt) {
      position += Date.now() - new Date(s.resumedAt).getTime();
    }
    position = Math.min(position, timeline.totalDurationMs);
    const ids = extractMediaAssetIdsFromTimeline(timeline);
    const assets = ids.length
      ? await prisma.mediaAsset.findMany({
          where: {
            id: { in: ids },
            deletedAt: null,
            isArchived: false,
            OR: [{ tenantId }, { tenantId: null }],
          },
          select: {
            id: true,
            url: true,
            mimeType: true,
            mediaType: true,
            durationSeconds: true,
          },
        })
      : [];
    if (assets.length !== new Set(ids).size) {
      throw new ForbiddenException('Timeline references unavailable media in this studio');
    }

    return {
      session: {
        id: s.id,
        classSessionId: s.classSessionId ?? null,
        status: s.status,
        sequenceVersionId: s.sequenceVersionId,
        positionMs: position,
        totalDurationMs: timeline.totalDurationMs,
        timeline,
      },
      mediaManifest: assets,
      snapshot: evaluateTimelineAt(timeline, position),
    };
  }
  async create(tenantId: string, userId: string, versionId: string, onlyAssigned = false) {
    if (onlyAssigned) {
      const batch = await prisma.classBatch.findFirst({
        where: {
          tenantId,
          instructorId: userId,
          defaultSequenceVersionId: versionId,
          deletedAt: null,
          status: { in: ['ACTIVE', 'PUBLISHED', 'PAUSED'] },
        },
        select: { id: true },
      });
      if (!batch) throw new ForbiddenException('This sequence is not assigned to your batch');
    }
    const v = await (prisma as any).sequenceVersion.findFirst({
      where: { id: versionId, tenantId, builderVersion: 2, status: 'PUBLISHED' },
    });
    if (!v?.timelineSnapshot) {
      throw new ForbiddenException('Only published V2 sequence snapshots can be conducted');
    }
    const timeline = TimelineDocumentV2Schema.parse(v.timelineSnapshot);
    const s = await this.db.create({
      data: {
        tenantId,
        sequenceVersionId: v.id,
        instructorId: userId,
        timelineSnapshot: JSON.parse(JSON.stringify(timeline)),
      },
    });
    await (prisma as any).conductorV2Event.create({
      data: { tenantId, sessionId: s.id, action: 'CREATE', positionMs: 0 },
    });
    return this.state(tenantId, s.id);
  }

  async launchForClassSession(
    tenantId: string,
    classSessionId: string,
    userId: string,
    role?: string,
    branchScope?: BranchScopeContext
  ) {
    const classSession = await prisma.classSessionInstance.findFirst({
      where: { id: classSessionId, tenantId },
      select: {
        id: true,
        tenantId: true,
        branchId: true,
        instructorId: true,
        status: true,
        attachedSequenceVersionId: true,
      },
    });
    if (!classSession) {
      throw new NotFoundException('Class session not found');
    }
    assertSessionAccess(classSession, branchScope);

    if (classSession.status === 'CANCELLED') {
      throw new BadRequestException('Cannot launch sequence playback for a cancelled class.');
    }

    const actor: ConductorAccessActor = { userId, role, branchScope };
    const existing = await this.db.findFirst({
      where: { tenantId, classSessionId },
      select: { id: true },
    });
    if (existing) {
      return this.state(tenantId, existing.id, actor);
    }

    if (!classSession.attachedSequenceVersionId) {
      throw new BadRequestException(
        'No published Studio V3 Sequence is assigned to this class session.'
      );
    }

    const version = await (prisma as any).sequenceVersion.findFirst({
      where: {
        id: classSession.attachedSequenceVersionId,
        tenantId,
        builderVersion: 2,
        status: 'PUBLISHED',
      },
    });
    if (!version?.timelineSnapshot) {
      throw new BadRequestException(
        'Assigned Sequence version is unpublished or unavailable for playback.'
      );
    }

    const timeline = TimelineDocumentV2Schema.parse(version.timelineSnapshot);
    let created: any;
    try {
      created = await this.db.create({
        data: {
          tenantId,
          classSessionId,
          sequenceVersionId: version.id,
          instructorId: classSession.instructorId,
          timelineSnapshot: JSON.parse(JSON.stringify(timeline)),
        },
      });
      await (prisma as any).conductorV2Event.create({
        data: { tenantId, sessionId: created.id, action: 'CREATE', positionMs: 0 },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.db.findFirst({
          where: { tenantId, classSessionId },
          select: { id: true },
        });
        if (winner) return this.state(tenantId, winner.id, actor);
      }
      throw error;
    }

    await this.audit.log({
      tenantId,
      branchId: classSession.branchId,
      userId,
      action: 'CONDUCTOR_V2_LAUNCHED',
      resourceType: 'ClassSessionInstance',
      resourceId: classSessionId,
      details: {
        conductorV2SessionId: created.id,
        sequenceVersionId: version.id,
      },
    });

    return this.state(tenantId, created.id, actor);
  }

  async get(tenantId: string, id: string, actor?: ConductorAccessActor) {
    return this.state(tenantId, id, actor);
  }

  async act(tenantId: string, id: string, input: Action, actor?: ConductorAccessActor) {
    const current = await this.state(tenantId, id, actor);
    let timeline = current.session.timeline;
    const totalDurationMs = current.session.totalDurationMs;
    let position = current.session.positionMs;
    let status = current.session.status;
    if (input.action === 'SEEK') {
      position = Math.max(0, Math.min(input.positionMs ?? 0, totalDurationMs));
    }
    if (
      ['NEXT_ACTIVITY', 'PREVIOUS_ACTIVITY', 'SKIP', 'REPEAT_ACTIVITY', 'RESTART_ACTIVITY'].includes(
        input.action
      )
    ) {
      position = navigateTimelineActivityAt(timeline, position, input.action as any);
    }
    if (input.action === 'EXTEND') {
      timeline = extendTimelineAt(timeline, position, input.deltaMs ?? 30000);
      await this.db.update({
        where: { id },
        data: { timelineSnapshot: timeline, positionMs: position, accumulatedMs: position },
      });
    }
    if (input.action === 'START') {
      if (position >= totalDurationMs) position = 0;
      status = 'RUNNING';
    }
    if (input.action === 'RESUME') status = 'RUNNING';
    if (input.action === 'PAUSE') status = 'PAUSED';
    if (input.action === 'COMPLETE') {
      status = 'COMPLETED';
      position = totalDurationMs;
    }
    if (position >= totalDurationMs && status === 'RUNNING') status = 'COMPLETED';
    const now = new Date();
    const saved = await this.db.update({
      where: { id },
      data: {
        status,
        positionMs: position,
        accumulatedMs: position,
        resumedAt: status === 'RUNNING' ? now : null,
      },
    });
    await (prisma as any).conductorV2Event.create({
      data: { tenantId, sessionId: id, action: input.action, positionMs: position },
    });
    return this.state(tenantId, saved.id, actor);
  }
}
