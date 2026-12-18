import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "@yogaos/database";
import {
  TimelineDocumentV2Schema,
  evaluateTimelineAt,
  extractMediaAssetIdsFromTimeline,
  navigateTimelineActivityAt,
  extendTimelineAt,
} from "@yogaos/timeline-engine";
type Action = {
  action:
    | "START"
    | "PAUSE"
    | "RESUME"
    | "SEEK"
    | "COMPLETE"
    | "NEXT_ACTIVITY"
    | "PREVIOUS_ACTIVITY"
    | "SKIP"
    | "REPEAT_ACTIVITY"
    | "RESTART_ACTIVITY"
    | "EXTEND";
  positionMs?: number;
  deltaMs?: number;
};
@Injectable()
export class ConductorV2Service {
  private db = (prisma as any).conductorV2Session;
  private async state(t: string, id: string, instructorId?: string) {
    const s = await this.db.findFirst({
      where: { id, tenantId: t, ...(instructorId ? { instructorId } : {}) },
      include: { sequenceVersion: true },
    });
    if (!s) throw new NotFoundException("Conductor V2 session not found");
    const timeline = TimelineDocumentV2Schema.parse(s.timelineSnapshot);
    let position = s.positionMs;
    if (s.status === "RUNNING" && s.resumedAt)
      position += Date.now() - new Date(s.resumedAt).getTime();
    position = Math.min(position, timeline.totalDurationMs);
    const ids = extractMediaAssetIdsFromTimeline(timeline);
    const assets = ids.length
      ? await prisma.mediaAsset.findMany({
          where: {
            id: { in: ids },
            deletedAt: null,
            isArchived: false,
            OR: [{ tenantId: t }, { tenantId: null }],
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
    if (assets.length !== new Set(ids).size)
      throw new ForbiddenException(
        "Timeline references unavailable media in this studio",
      );
    return {
      session: {
        id: s.id,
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
  async create(t: string, u: string, versionId: string, onlyAssigned = false) {
    if (onlyAssigned) {
      const batch = await prisma.classBatch.findFirst({
        where: {
          tenantId: t,
          instructorId: u,
          defaultSequenceVersionId: versionId,
          deletedAt: null,
          status: { in: ['ACTIVE', 'PAUSED'] },
        },
        select: { id: true },
      });
      if (!batch) throw new ForbiddenException('This sequence is not assigned to your batch');
    }
    const v = await (prisma as any).sequenceVersion.findFirst({
      where: {
        id: versionId,
        tenantId: t,
        builderVersion: 2,
        status: "PUBLISHED",
      },
    });
    if (!v?.timelineSnapshot)
      throw new ForbiddenException(
        "Only published V2 sequence snapshots can be conducted",
      );
    const timeline = TimelineDocumentV2Schema.parse(v.timelineSnapshot);
    const s = await this.db.create({
      data: {
        tenantId: t,
        sequenceVersionId: v.id,
        instructorId: u,
        timelineSnapshot: JSON.parse(JSON.stringify(timeline)),
      },
    });
    await (prisma as any).conductorV2Event.create({
      data: { tenantId: t, sessionId: s.id, action: "CREATE", positionMs: 0 },
    });
    return this.state(t, s.id);
  }
  async get(t: string, id: string, instructorId?: string) {
    return this.state(t, id, instructorId);
  }
  async act(t: string, id: string, input: Action, instructorId?: string) {
    const current = await this.state(t, id, instructorId);
    let timeline = current.session.timeline;
    const totalDurationMs = current.session.totalDurationMs;
    let position = current.session.positionMs;
    let status = current.session.status;
    if (input.action === "SEEK")
      position = Math.max(0, Math.min(input.positionMs ?? 0, totalDurationMs));
    if (
      [
        "NEXT_ACTIVITY",
        "PREVIOUS_ACTIVITY",
        "SKIP",
        "REPEAT_ACTIVITY",
        "RESTART_ACTIVITY",
      ].includes(input.action)
    )
      position = navigateTimelineActivityAt(
        timeline,
        position,
        input.action as any,
      );
    if (input.action === "EXTEND") {
      timeline = extendTimelineAt(timeline, position, input.deltaMs ?? 30000);
      await this.db.update({
        where: { id },
        data: {
          timelineSnapshot: timeline,
          positionMs: position,
          accumulatedMs: position,
        },
      });
    }
    if (input.action === "START") {
      if (position >= totalDurationMs) position = 0;
      status = "RUNNING";
    }
    if (input.action === "RESUME") status = "RUNNING";
    if (input.action === "PAUSE") status = "PAUSED";
    if (input.action === "COMPLETE") {
      status = "COMPLETED";
      position = totalDurationMs;
    }
    if (position >= totalDurationMs && status === "RUNNING")
      status = "COMPLETED";
    const now = new Date();
    const saved = await this.db.update({
      where: { id },
      data: {
        status,
        positionMs: position,
        accumulatedMs: position,
        resumedAt: status === "RUNNING" ? now : null,
      },
    });
    await (prisma as any).conductorV2Event.create({
      data: {
        tenantId: t,
        sessionId: id,
        action: input.action,
        positionMs: position,
      },
    });
    return this.state(t, saved.id, instructorId);
  }
}
