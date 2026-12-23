import { BadRequestException, ConflictException, Injectable, NotFoundException, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { prisma, type Prisma } from '@yogaos/database';
import { getLogger } from '@yogaos/logger';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { AuditService } from '../../common/services/audit.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { assertBranchAllowed, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { CAMERA_GAP_MS, type CameraMark } from '../classes/arrival-window.js';
import { SessionAttendanceService } from '../classes/session-attendance.service.js';
import { CourseSyllabusService } from '../institute/course-syllabus.service.js';
import { TeacherAttendanceService } from '../teacher-attendance/teacher-attendance.service.js';
import { FaceEngineService } from './face-engine.service.js';

/** Largest cosine distance that still counts as the same person (operating point of the AdaFace engine). */
const MATCH_DISTANCE = 0.46;
/** The best student must be this much closer than the next one, otherwise nobody is marked. */
const MATCH_MARGIN = 0.05;
const MAX_FRAME_CHARS = 700_000;
const CONSENT = 'FACE_ATTENDANCE';
const STUDENT_NOT_USABLE: Prisma.StudentWhereInput = { status: { in: ['INACTIVE', 'SUSPENDED', 'LEAD'] } };

export type ScanResult =
  | { result: 'NO_FACE' | 'RETRY' | 'PHOTO' | 'UNKNOWN' }
  /** `teacherLogin`: a teacher was seen, but this camera runs with a teacher login and may not record teachers. */
  | { result: 'RECOGNISED'; name: string; teacher: boolean; teacherLogin: boolean; classes: CameraMark[] };
type Person = { kind: 'student' | 'staff'; id: string; name: string; email: string | null; vectors: Float32Array[] };
const STAFF_ROLES = ['OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST'] as const;

const pack = (vectors: number[][]) => JSON.stringify(vectors.map((v) => Buffer.from(Float32Array.from(v).buffer).toString('base64')));
const unpack = (text: string) => (JSON.parse(text) as string[]).map((v) => { const b = Buffer.from(v, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
function distance(a: ArrayLike<number>, b: ArrayLike<number>) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return 1 - dot;
}

const near = (a: ArrayLike<number>[], b: ArrayLike<number>[]) => Math.min(...a.flatMap((x) => b.map((y) => distance(x, y))));

/** The one person the face belongs to, or null when nobody is close enough or two people are too alike. */
export function matchFace<T extends { id: string; vectors: ArrayLike<number>[] }>(face: number[], known: T[]): T | null {
  const ranked = known.map((person) => ({ person, d: near([face], person.vectors) })).sort((a, b) => a.d - b.d);
  const [best, next] = ranked;
  if (!best || !(best.d < MATCH_DISTANCE)) return null;
  return next && next.d - best.d < MATCH_MARGIN ? null : best.person;
}

/** Offline students are marked present when a studio camera recognises them at class time, and absent when it did not by the end. */
@Injectable()
export class FaceAttendanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = getLogger('FaceAttendance');
  private timer?: NodeJS.Timeout;
  private readonly lastNoted = new Map<string, number>();

  constructor(
    private readonly engine: FaceEngineService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly sessions: SessionAttendanceService,
    private readonly syllabus: CourseSyllabusService,
    private readonly teachers: TeacherAttendanceService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    let running = false;
    this.timer = setInterval(() => {
      if (running) return;
      running = true;
      this.markUnseen().catch((err) => this.logger.error({ err }, 'Marking absent students failed')).finally(() => { running = false; });
    }, 2 * 60_000);
    this.timer.unref();
  }

  onApplicationShutdown() { clearInterval(this.timer); }

  /** Remembers that the camera of this branch is running. One write a minute is enough. */
  private async noteRunning(tenantId: string, branchId: string, teacherId: string | null, now: Date) {
    const key = `${branchId}/${teacherId}`;
    if (Math.abs(now.getTime() - (this.lastNoted.get(key) ?? 0)) < 60_000) return;
    this.lastNoted.set(key, now.getTime());
    const run = await prisma.cameraRun.findFirst({ where: { tenantId, branchId, teacherId, startedAt: { lte: now }, lastSeenAt: { gte: new Date(now.getTime() - CAMERA_GAP_MS) } }, orderBy: { lastSeenAt: 'desc' }, select: { id: true } });
    if (run) await prisma.cameraRun.update({ where: { id: run.id }, data: { lastSeenAt: now } });
    else await prisma.cameraRun.create({ data: { tenantId, branchId, teacherId, startedAt: now, lastSeenAt: now } });
  }

  /** Marks registered students absent in finished classes when the camera ran the whole time and did not see them. */
  async markUnseen(now = new Date()) {
    const runs = await prisma.cameraRun.findMany({ where: { lastSeenAt: { gte: new Date(now.getTime() - 2 * 86_400_000) } } });
    if (!runs.length) return 0;
    const covered = (branchId: string, start: Date, end: Date, teacherIds: (string | null | undefined)[]) => runs.some((r) =>
      r.branchId === branchId && (!r.teacherId || teacherIds.includes(r.teacherId)) &&
      r.startedAt.getTime() <= start.getTime() - CAMERA_GAP_MS && r.lastSeenAt.getTime() >= end.getTime() - CAMERA_GAP_MS);
    const regular = await this.sessions.markUnseen(now, this.engine.modelId, covered);
    const training = await this.syllabus.markUnseen(now, this.engine.modelId, covered);
    // After the trainees: their attendance shows that a YTTC class was held.
    const teachers = await this.teachers.markUnseen(now, this.engine.modelId, covered);
    await prisma.cameraRun.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } });
    return regular + training + teachers;
  }

  private aad(kind: Person['kind'], tenantId: string, id: string) { return `${kind}-face:${tenantId}:${id}`; }

  private frames(raw: unknown, min: number, max: number) {
    if (!Array.isArray(raw) || raw.length < min || raw.length > max) throw new BadRequestException('Take the photos again');
    return raw.map((f) => {
      const data = typeof f === 'string' ? f.replace(/^data:image\/jpeg;base64,/, '') : '';
      if (!data || data.length > MAX_FRAME_CHARS || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new BadRequestException('Take the photos again');
      return data;
    });
  }

  private studentsInScope(u: AuthenticatedUser): Prisma.StudentWhereInput {
    const scope = extractUserBranchScope(u);
    return { tenantId: u.activeTenantId!, deletedAt: null, NOT: STUDENT_NOT_USABLE, ...(scope.allBranches ? {} : { homeBranchId: { in: scope.allowedBranchIds } }) };
  }

  private staffInScope(u: AuthenticatedUser): Prisma.OrganizationMemberWhereInput {
    const scope = extractUserBranchScope(u);
    return { tenantId: u.activeTenantId!, status: 'ACTIVE', role: { in: [...STAFF_ROLES] }, ...(scope.allBranches ? {} : { branchAccesses: { some: { branchId: { in: scope.allowedBranchIds } } } }) };
  }

  private async known(tenantId: string): Promise<Person[]> {
    const { modelId } = this.engine;
    const [students, staff] = await Promise.all([
      prisma.studentFace.findMany({ where: { tenantId, modelId, student: { deletedAt: null, NOT: STUDENT_NOT_USABLE } }, select: { studentId: true, encrypted: true, student: { select: { fullName: true, email: true } } } }),
      prisma.staffFace.findMany({ where: { tenantId, modelId, user: { memberships: { some: { tenantId, status: 'ACTIVE' } } } }, select: { userId: true, encrypted: true, user: { select: { fullName: true, email: true } } } }),
    ]);
    const open = (kind: Person['kind'], id: string, encrypted: Prisma.JsonValue, who: { fullName: string; email: string | null }): Person => {
      const e = encrypted as { ciphertext: string; iv: string; tag: string; keyVersion: number };
      return { kind, id, name: who.fullName, email: who.email, vectors: unpack(this.crypto.decryptAesGcm(e.ciphertext, e.iv, e.tag, this.aad(kind, tenantId, id), e.keyVersion)) };
    };
    return [...students.map((r) => open('student', r.studentId, r.encrypted, r.student)), ...staff.map((r) => open('staff', r.userId, r.encrypted, r.user))];
  }

  /** Checks consent and photos and returns the encrypted face. One face may belong to one student and one staff account of the same person only. */
  private async newFace(tenantId: string, kind: Person['kind'], id: string, who: { fullName: string; email: string | null }, raw: unknown) {
    const body = (raw ?? {}) as { frames?: unknown; consent?: unknown };
    if (body.consent !== true) throw new BadRequestException('They must agree to face attendance first');
    const vectors = await this.engine.enroll(this.frames(body.frames, 3, 5));
    const same = (a: string | null, b: string | null) => !!a && a.trim().toLowerCase() === b?.trim().toLowerCase();
    const other = (await this.known(tenantId)).find((k) => !(k.kind === kind && k.id === id) && near(k.vectors, vectors) < MATCH_DISTANCE && !(k.kind !== kind && (same(k.email, who.email) || same(k.name, who.fullName))));
    if (other) throw new ConflictException(`This face is already registered for ${other.name}`);
    return { ...this.crypto.encryptAesGcm(pack(vectors), this.aad(kind, tenantId, id)) };
  }

  async overview(u: AuthenticatedUser) {
    const tenantId = u.activeTenantId!, scope = extractUserBranchScope(u);
    const canRegister = !scope.instructorId, canRegisterStaff = ['OWNER', 'MANAGER'].includes(u.activeRole ?? '');
    const [branches, students, staff] = await Promise.all([
      prisma.branch.findMany({ where: { tenantId, deletedAt: null, ...(scope.allBranches ? {} : { id: { in: scope.allowedBranchIds } }) }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      canRegister ? prisma.student.findMany({ where: this.studentsInScope(u), select: { id: true, fullName: true, mobilePhone: true, face: { select: { modelId: true, updatedAt: true } } }, orderBy: { fullName: 'asc' } }) : [],
      canRegisterStaff ? prisma.organizationMember.findMany({ where: this.staffInScope(u), select: { userId: true, role: true, user: { select: { fullName: true, staffFaces: { where: { tenantId }, select: { modelId: true, updatedAt: true } } } } }, orderBy: { user: { fullName: 'asc' } } }) : [],
    ]);
    const registeredAt = (f?: { modelId: string; updatedAt: Date } | null) => (f?.modelId === this.engine.modelId ? f.updatedAt.toISOString() : null);
    return {
      ready: this.engine.installed(), canRegister, canRegisterStaff, branches,
      students: students.map((s) => ({ id: s.id, name: s.fullName, phone: s.mobilePhone, registeredAt: registeredAt(s.face) })),
      staff: staff.map((m) => ({ id: m.userId, name: m.user.fullName, role: m.role, registeredAt: registeredAt(m.user.staffFaces[0]) })),
    };
  }

  async register(u: AuthenticatedUser, studentId: string, raw: unknown) {
    const tenantId = u.activeTenantId!;
    const student = await prisma.student.findFirst({ where: { AND: [this.studentsInScope(u), { id: studentId }] }, select: { homeBranchId: true, fullName: true, email: true } });
    if (!student) throw new NotFoundException('Student not found');
    const data = { modelId: this.engine.modelId, encrypted: await this.newFace(tenantId, 'student', studentId, student, raw), createdByUserId: u.id };
    await prisma.$transaction([
      prisma.studentFace.upsert({ where: { studentId }, create: { ...data, tenantId, studentId }, update: data }),
      prisma.studentConsent.updateMany({ where: { tenantId, studentId, consentType: CONSENT, isAgreed: true }, data: { isAgreed: false } }),
      prisma.studentConsent.create({ data: { tenantId, studentId, consentType: CONSENT } }),
    ]);
    await this.audit.log({ tenantId, branchId: student.homeBranchId, userId: u.id, action: 'STUDENT_FACE_REGISTERED', resourceType: 'Student', resourceId: studentId });
    return { registered: true };
  }

  async remove(u: AuthenticatedUser, studentId: string) {
    const tenantId = u.activeTenantId!;
    const student = await prisma.student.findFirst({ where: { AND: [this.studentsInScope(u), { id: studentId }] }, select: { homeBranchId: true } });
    if (!student) throw new NotFoundException('Student not found');
    await prisma.$transaction([
      prisma.studentFace.deleteMany({ where: { tenantId, studentId } }),
      prisma.studentConsent.updateMany({ where: { tenantId, studentId, consentType: CONSENT }, data: { isAgreed: false } }),
    ]);
    await this.audit.log({ tenantId, branchId: student.homeBranchId, userId: u.id, action: 'STUDENT_FACE_REMOVED', resourceType: 'Student', resourceId: studentId });
    return { registered: false };
  }

  async registerStaff(u: AuthenticatedUser, userId: string, raw: unknown) {
    const tenantId = u.activeTenantId!;
    const member = await prisma.organizationMember.findFirst({ where: { AND: [this.staffInScope(u), { userId }] }, select: { user: { select: { fullName: true, email: true } } } });
    if (!member) throw new NotFoundException('Teacher not found');
    const data = { modelId: this.engine.modelId, encrypted: await this.newFace(tenantId, 'staff', userId, member.user, raw), createdByUserId: u.id };
    await prisma.staffFace.upsert({ where: { tenantId_userId: { tenantId, userId } }, create: { ...data, tenantId, userId }, update: data });
    await this.audit.log({ tenantId, userId: u.id, action: 'STAFF_FACE_REGISTERED', resourceType: 'User', resourceId: userId, details: { consent: true } });
    return { registered: true };
  }

  async removeStaff(u: AuthenticatedUser, userId: string) {
    const tenantId = u.activeTenantId!;
    if (!(await prisma.organizationMember.count({ where: { AND: [this.staffInScope(u), { userId }] } }))) throw new NotFoundException('Teacher not found');
    await prisma.staffFace.deleteMany({ where: { tenantId, userId } });
    await this.audit.log({ tenantId, userId: u.id, action: 'STAFF_FACE_REMOVED', resourceType: 'User', resourceId: userId });
    return { registered: false };
  }

  async scan(u: AuthenticatedUser, raw: unknown, now = new Date()): Promise<ScanResult> {
    const tenantId = u.activeTenantId!, body = (raw ?? {}) as { branchId?: unknown; frames?: unknown; timestamps?: unknown };
    const frames = this.frames(body.frames, 4, 10);
    const timestamps = Array.isArray(body.timestamps) ? body.timestamps.map(Number) : [];
    if (timestamps.length !== frames.length || timestamps.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= timestamps[i - 1]!))) throw new BadRequestException('Take the photos again');
    const scope = extractUserBranchScope(u);
    const branch = await prisma.branch.findFirst({ where: { id: String(body.branchId ?? ''), tenantId, deletedAt: null }, select: { id: true } });
    if (!branch) throw new NotFoundException('Choose the branch of this camera');
    assertBranchAllowed(branch.id, scope);

    const seen = await this.engine.scan(frames, timestamps);
    await this.noteRunning(tenantId, branch.id, scope.instructorId ?? null, now);
    if (seen.verdict === 'SPOOF') return { result: 'PHOTO' };
    if (seen.verdict !== 'LIVE' || !seen.vector) return { result: seen.verdict === 'NO_FACE' ? 'NO_FACE' : 'RETRY' };
    const face = seen.vector, known = await this.known(tenantId);
    let student = matchFace(face, known.filter((k) => k.kind === 'student')), staff = matchFace(face, known.filter((k) => k.kind === 'staff'));
    // Both only when it is one person with two accounts; otherwise the clearly closer one.
    if (student && staff && near(student.vectors, staff.vectors) >= MATCH_DISTANCE) {
      const winner = matchFace(face, [student, staff]);
      if (winner !== student) student = null;
      if (winner !== staff) staff = null;
    }
    if (!student && !staff) return { result: 'UNKNOWN' };
    // It decides pay, so a teacher cannot record it on a camera they run themselves.
    const teacherLogin = !!staff && !!scope.instructorId;
    const [regular, training, teaching] = await Promise.all([
      student ? this.sessions.markByFace(tenantId, branch.id, student.id, u.id, now, scope) : null,
      student ? this.syllabus.markByFace(u, branch.id, student.id, now) : [],
      staff && !teacherLogin ? this.teachers.markByFace(tenantId, branch.id, staff.id, u.id, now) : [],
    ]);
    return { result: 'RECOGNISED', name: (staff ?? student)!.name, teacher: !!staff, teacherLogin, classes: [...teaching, ...(regular ? [regular] : []), ...training] };
  }
}
