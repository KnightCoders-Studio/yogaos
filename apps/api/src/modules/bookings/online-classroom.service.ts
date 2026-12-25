import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { AccessToken, DataPacket_Kind, ParticipantInfo_State, RoomServiceClient, TrackSource, type ParticipantInfo } from 'livekit-server-sdk';
import { prisma } from '@yogaos/database';
import { CLASS_MESSAGE_TOPIC, ONLINE_CLASS_ACCESS, effectiveStudentAccessConfig, type ClassMessage, type ModerateOnlineClassRequest, type OnlineClassAccess, type RemovedFromClass } from '@yogaos/contracts';
import { onlineClassIsOpen } from '../../common/security/class-pass-policy.js';
import { recordPresence, STAFF_PREFIX, staffIdentity, studentIdentity } from '../classes/online-presence.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { assertSessionAccess, type BranchScopeContext } from '../../common/utils/branch-scope.util.js';

const ROOM_PREFIX = 'yogaos-class-';
const RECONCILE_INTERVAL_MS = 5000;

function videoConfig() {
  const { LIVEKIT_SERVER_URL, LIVEKIT_PUBLIC_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, NODE_ENV } = process.env;
  if (!LIVEKIT_SERVER_URL && !LIVEKIT_PUBLIC_URL && !LIVEKIT_API_KEY && !LIVEKIT_API_SECRET && NODE_ENV === 'development') {
    return { serverUrl: 'http://127.0.0.1:7880', publicUrl: 'ws://localhost:7880', key: 'devkey', secret: 'secret' };
  }
  if (!LIVEKIT_SERVER_URL || !LIVEKIT_PUBLIC_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return null;
  if (NODE_ENV === 'production' && (!LIVEKIT_PUBLIC_URL.startsWith('wss://') ||
      LIVEKIT_API_KEY === 'devkey' || LIVEKIT_API_SECRET.length < 32)) return null;
  return { serverUrl: LIVEKIT_SERVER_URL, publicUrl: LIVEKIT_PUBLIC_URL, key: LIVEKIT_API_KEY, secret: LIVEKIT_API_SECRET };
}

@Injectable()
export class OnlineClassroomService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OnlineClassroomService.name);
  private readonly config = videoConfig();
  private readonly rooms = this.config && new RoomServiceClient(this.config.serverUrl, this.config.key, this.config.secret, { requestTimeout: 4 });
  private timer?: NodeJS.Timeout;
  private reconciling = false;
  private lastErrorAt = 0;

  constructor(private readonly crypto: CryptoService) {}

  onApplicationBootstrap() {
    if (!this.rooms) return;
    this.timer = setInterval(() => void this.reconcile(), RECONCILE_INTERVAL_MS);
    this.timer.unref();
    void this.reconcile();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async reconcile() {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      await Promise.all([this.closeEndedRooms(), this.finalizeOnlineAttendance()]);
    } catch {
      if (Date.now() - this.lastErrorAt >= 60000) {
        this.logger.warn('Unable to reconcile online class rooms. Retrying automatically.');
        this.lastErrorAt = Date.now();
      }
    } finally {
      this.reconciling = false;
    }
  }

  async closeEndedRooms(now = new Date()) {
    if (!this.rooms) return 0;
    const openRooms = (await this.rooms.listRooms()).filter(room => room.name.startsWith(ROOM_PREFIX));
    if (!openRooms.length) return 0;
    const sessions = await prisma.classSessionInstance.findMany({
      where: {
        id: { in: openRooms.map(room => room.name.slice(ROOM_PREFIX.length)) },
        deliveryMode: { in: ['ONLINE', 'HYBRID'] },
        // The same rule as onlineClassIsOpen.
        OR: [{ status: 'IN_PROGRESS' }, { status: 'SCHEDULED', startTimestamp: { lte: now } }],
        endTimestamp: { gt: now },
        organization: { deletedAt: null },
      },
      select: { id: true, tenantId: true, endTimestamp: true },
    });
    await Promise.all(sessions.map(s => this.countTime(s, now)));
    const allowed = new Set(sessions.map(session => ROOM_PREFIX + session.id));
    const ended = openRooms.filter(room => !allowed.has(room.name));
    const rooms = this.rooms;
    const results = await Promise.allSettled(ended.map(room => rooms.deleteRoom(room.name)));
    if (results.some(result => result.status === 'rejected')) throw new Error('Could not close all ended rooms');
    return ended.length;
  }

  /** Everyone really connected right now gets the time since the last look added to their class time. */
  private async countTime(session: { id: string; tenantId: string; endTimestamp: Date }, now: Date) {
    const connected = await this.rooms!.listParticipants(ROOM_PREFIX + session.id).catch(() => []);
    if (!connected.length) return;
    const out = new Set((await prisma.onlinePresence.findMany({ where: { sessionInstanceId: session.id, removedAt: { not: null } }, select: { identity: true } })).map(row => row.identity));
    // Somebody who came back on an old pass goes out again.
    await Promise.allSettled(connected.filter(p => out.has(p.identity)).map(p => this.rooms!.removeParticipant(ROOM_PREFIX + session.id, p.identity)));
    const people = connected.filter(p => !out.has(p.identity));
    await recordPresence(session, people
      .filter(p => p.state === ParticipantInfo_State.ACTIVE && (p.identity.startsWith(STAFF_PREFIX) || p.identity.startsWith(studentIdentity(''))))
      .map(p => ({ identity: p.identity, joinedAt: new Date(Number(p.joinedAtMs || p.joinedAt * 1000n)) })), now);
  }

  async finalizeOnlineAttendance(now = new Date()) {
    const records = await prisma.attendanceRecord.findMany({
      where: {
        checkInMethod: 'ONLINE_TOKEN', completionStatus: 'IN_PROGRESS',
        booking: { session: { OR: [
          { endTimestamp: { lte: now } }, { status: { in: ['COMPLETED', 'CANCELLED'] } },
        ] } },
      },
      select: { id: true, checkedInAt: true, lastHeartbeatAt: true, heartbeatSeconds: true,
        booking: { select: { session: { select: { startTimestamp: true, endTimestamp: true } } } } },
      take: 200,
    });
    await Promise.all(records.map(record => {
      const { startTimestamp, endTimestamp } = record.booking.session;
      return prisma.attendanceRecord.updateMany({
        where: { id: record.id, lastHeartbeatAt: record.lastHeartbeatAt, completionStatus: 'IN_PROGRESS' },
        data: {
          checkedOutAt: new Date(Math.max(record.checkedInAt.getTime(), Math.min(endTimestamp.getTime(), now.getTime()))),
          attendedMinutes: Math.floor(record.heartbeatSeconds / 60),
          completionStatus: record.heartbeatSeconds * 1000 >= (endTimestamp.getTime() - startTimestamp.getTime()) * 0.75
            ? 'COMPLETED' : 'LEFT_EARLY',
        },
      });
    }));
  }

  async studentBooking(joinToken: string, authorization: string | undefined, checkout = false) {
    const rawToken = authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!rawToken) throw new UnauthorizedException('Sign in to your student workspace to join this class');
    const [booking, portal] = await Promise.all([
      prisma.booking.findUnique({
        where: { joinToken },
        include: { session: true, attendance: true,
          student: { select: { status: true, deletedAt: true, academyUserId: true, fullName: true } },
          organization: { select: { deletedAt: true } } },
      }),
      prisma.studentPortalSession.findUnique({ where: { tokenHash: this.crypto.hashToken(rawToken) } }),
    ]);
    const now = new Date();
    if (!portal || portal.revokedAt || portal.expiresAt <= now) {
      throw new UnauthorizedException('Student session expired. Sign in again.');
    }
    if (!booking || booking.studentId !== portal.studentId || booking.tenantId !== portal.tenantId ||
        booking.student.deletedAt || booking.student.status !== 'ACTIVE' || booking.organization.deletedAt ||
        !['BOOKED', 'ATTENDED'].includes(booking.status)) {
      throw new NotFoundException('Class booking is unavailable');
    }
    await assertStudentSessionOrigin({ ...portal, student: booking.student });
    if (booking.attendanceMode !== 'ONLINE' || booking.session.deliveryMode === 'OFFLINE') {
      throw new ForbiddenException('Studio bookings use front-desk check-in and check-out');
    }
    if (booking.session.status === 'CANCELLED' || (!checkout && !onlineClassIsOpen(booking.session, now))) {
      throw new BadRequestException('The online class opens when the teacher starts it, or at its scheduled time');
    }
    return booking;
  }

  async issueStudentAccess(joinToken: string, authorization?: string) {
    const booking = await this.studentBooking(joinToken, authorization);
    if (!effectiveStudentAccessConfig(booking.session.studentAccessConfig).classTimeAccess) throw new ForbiddenException("Class entry is disabled");
    if (booking.attendance?.checkedOutAt) throw new BadRequestException('This booking has already been checked out');
    return this.issueAccess(booking.session, 'student-' + booking.id, booking.student.fullName, false);
  }

  /**
   * V2 Enrollment-Based Student LiveKit Access (no Booking or joinToken required).
   * Issues a participant-only token (camera/mic only; no screen share, no data publish).
   * Never auto-creates attendance records.
   */
  async issueEnrolledStudentAccess(
    tenantId: string,
    studentId: string,
    studentName: string,
    sessionId: string
  ) {
    const session = await prisma.classSessionInstance.findFirst({
      where: {
        id: sessionId,
        tenantId,
        organization: { deletedAt: null },
        branch: { deletedAt: null },
      },
    });
    if (!session) {
      throw new NotFoundException('Class session not found');
    }
    if (!effectiveStudentAccessConfig(session.studentAccessConfig).classTimeAccess) throw new ForbiddenException('Class entry is disabled');
    if (session.deliveryMode === 'OFFLINE') {
      throw new BadRequestException('This is an offline studio class');
    }
    if (session.status === 'CANCELLED' || session.status === 'COMPLETED') {
      throw new BadRequestException('Online class access is not available for cancelled or completed classes');
    }
    if (!session.batchId) {
      throw new ForbiddenException('This class is not linked to a batch enrollment');
    }

    const sessionDay = session.sessionDate.toISOString().slice(0, 10);
    const activeEnrollments = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        branchId: session.branchId,
        batchId: session.batchId,
        studentId,
        status: 'ACTIVE',
      },
      select: { id: true, startDate: true, endDate: true },
    });

    const eligible = activeEnrollments.some((enr) => {
      if (enr.startDate && enr.startDate.toISOString().slice(0, 10) > sessionDay) return false;
      if (enr.endDate && enr.endDate.toISOString().slice(0, 10) < sessionDay) return false;
      return true;
    });
    if (!eligible) {
      throw new ForbiddenException('You do not have an active batch enrollment covering this class date');
    }

    return this.issueAccess(session, studentIdentity(studentId), studentName, false);
  }

  async issueStaffAccess(tenantId: string, sessionId: string, userId: string, branchScope: BranchScopeContext) {
    const session = await this.staffSession(tenantId, sessionId, branchScope);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    return this.issueAccess(session, staffIdentity(userId), user?.fullName || 'Instructor', true);
  }

  private async staffSession(tenantId: string, sessionId: string, branchScope: BranchScopeContext) {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId, organization: { deletedAt: null } },
    });
    if (!session) throw new NotFoundException('Class session not found');
    assertSessionAccess(session, branchScope);
    if (session.deliveryMode === 'OFFLINE') throw new BadRequestException('This is a studio class');
    return session;
  }

  async removedStudents(tenantId: string, sessionId: string, branchScope: BranchScopeContext): Promise<RemovedFromClass> {
    await this.staffSession(tenantId, sessionId, branchScope);
    const rows = await prisma.onlinePresence.findMany({ where: { tenantId, sessionInstanceId: sessionId, removedAt: { not: null } }, orderBy: { removedAt: 'asc' }, select: { identity: true } });
    const ids = rows.map(r => r.identity.replace(/^(enrolled-)?student-/, ''));
    if (!ids.length) return [];
    // An enrolled student is named by their own id, a single booking by the booking's.
    const [students, bookings] = await Promise.all([
      prisma.student.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, fullName: true } }),
      prisma.booking.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, student: { select: { fullName: true } } } }),
    ]);
    const names = new Map([...students.map(s => [s.id, s.fullName] as const), ...bookings.map(b => [b.id, b.student.fullName] as const)]);
    return rows.map((r, i) => ({ identity: r.identity, name: names.get(ids[i]!) ?? 'Student' }));
  }

  /**
   * The teacher looks after the room. Muting works at once; a mic is only ever turned on by the student, who is
   * asked on their screen. Who is taken out stays out of this class until the teacher lets them back in.
   */
  async moderate(tenantId: string, sessionId: string, userId: string, branchScope: BranchScopeContext, input: ModerateOnlineClassRequest): Promise<RemovedFromClass> {
    const session = await this.staffSession(tenantId, sessionId, branchScope), room = ROOM_PREFIX + session.id, rooms = this.rooms;
    if (!rooms) throw new ServiceUnavailableException('Online classroom service is unavailable');
    const tell = (identity: string, message: ClassMessage) => rooms.sendData(room, new TextEncoder().encode(message), DataPacket_Kind.RELIABLE, { destinationIdentities: [identity], topic: CLASS_MESSAGE_TOPIC });
    const mute = async (p: ParticipantInfo) => {
      const mics = p.tracks.filter(t => t.source === TrackSource.MICROPHONE && !t.muted);
      for (const t of mics) await rooms.mutePublishedTrack(room, p.identity, t.sid, true);
      if (mics.length) await tell(p.identity, 'MUTED').catch(() => undefined);
    };
    if (input.action === 'MUTE_ALL') {
      const people = await rooms.listParticipants(room).catch(() => { throw new ServiceUnavailableException('The class could not be reached. Try again.'); });
      // Somebody may leave in the same moment; the others are still muted.
      await Promise.allSettled(people.filter(p => !p.identity.startsWith(STAFF_PREFIX)).map(mute));
      return this.removedStudents(tenantId, sessionId, branchScope);
    }
    const { action, identity } = input, where = { sessionInstanceId: session.id, identity };
    if (action === 'ALLOW') {
      await prisma.onlinePresence.updateMany({ where, data: { removedAt: null } });
      return this.removedStudents(tenantId, sessionId, branchScope);
    }
    const participant = await rooms.getParticipant(room, identity).catch(() => null);
    if (!participant) throw new NotFoundException('This student is not in the class any more');
    if (action === 'MUTE') await mute(participant);
    else if (action === 'ASK_UNMUTE') await tell(identity, 'ASK_UNMUTE');
    else {
      const now = new Date(), joinedAt = new Date(Number(participant.joinedAtMs || participant.joinedAt * 1000n) || now.getTime());
      await prisma.onlinePresence.upsert({ where: { sessionInstanceId_identity: where }, create: { tenantId, ...where, joinedAt, lastSeenAt: now, activeMs: Math.max(0, now.getTime() - joinedAt.getTime()), removedAt: now }, update: { removedAt: now } });
      await rooms.removeParticipant(room, identity);
      await prisma.auditLog.create({ data: { tenantId, userId, action: 'ONLINE_CLASS_STUDENT_REMOVED', resourceType: 'ClassSessionInstance', resourceId: session.id, details: { identity } } });
    }
    return this.removedStudents(tenantId, sessionId, branchScope);
  }

  async assertEnrolledStudentConnected(sessionId: string, studentId: string) {
    if (!this.rooms) throw new ServiceUnavailableException('Online classroom service is unavailable');
    const participant = await this.rooms.getParticipant(ROOM_PREFIX + sessionId, studentIdentity(studentId)).catch(() => null);
    if (participant?.state !== ParticipantInfo_State.ACTIVE) throw new ForbiddenException('Connect to the classroom first');
  }

  async assertStudentConnected(sessionId: string, bookingId: string) {
    if (!this.rooms) throw new ServiceUnavailableException('Online classroom service is unavailable');
    try {
      // LiveKit's ACTIVE state confirms a completed media connection.
      const participant = await this.rooms.getParticipant(ROOM_PREFIX + sessionId, 'student-' + bookingId);
      if (participant.state === ParticipantInfo_State.ACTIVE) return;
    } catch {
      // A disconnected participant is not eligible for an attendance update.
    }
    throw new ForbiddenException('Connect to the online classroom before recording attendance');
  }

  private async issueAccess(
    session: { id: string; status: string; startTimestamp: Date; endTimestamp: Date },
    identity: string,
    name: string,
    host: boolean,
  ): Promise<OnlineClassAccess> {
    const now = new Date();
    const remaining = Math.floor((session.endTimestamp.getTime() - now.getTime()) / 1000);
    if (!onlineClassIsOpen(session, now) || remaining < 1) {
      throw new BadRequestException('The online class opens when the teacher starts it, or at its scheduled time');
    }
    if (!this.config) throw new ServiceUnavailableException('Online classroom service is unavailable');
    if (!host && await prisma.onlinePresence.count({ where: { sessionInstanceId: session.id, identity, removedAt: { not: null } } })) {
      throw new ForbiddenException('Your teacher took you out of this class. Ask them to let you back in.');
    }
    const access = new AccessToken(this.config.key, this.config.secret, {
      identity,
      name,
      ttl: Math.min(ONLINE_CLASS_ACCESS.maxTokenSeconds, remaining),
    });
    access.addGrant({
      roomJoin: true,
      room: ROOM_PREFIX + session.id,
      canPublish: true,
      canPublishSources: host
        ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
        : [TrackSource.CAMERA, TrackSource.MICROPHONE],
      canPublishData: false,
      canSubscribe: true,
    });
    return { serverUrl: this.config.publicUrl, token: await access.toJwt(), endsAt: session.endTimestamp.toISOString(), serverTime: now.toISOString() };
  }
}
