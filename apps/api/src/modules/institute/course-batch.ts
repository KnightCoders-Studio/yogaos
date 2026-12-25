import type { Prisma } from '@yogaos/database';

/** Statuses of a class batch that is running: older batches use ACTIVE, current ones PUBLISHED. */
export const LIVE_BATCH_STATUSES = ['ACTIVE', 'PUBLISHED'] as const;

/** The batch a new trainee joins: the only published batch of this YTTC course in their branch, if it has room. */
export async function courseBatchFor(db: Prisma.TransactionClient, tenantId: string, courseId: string, studentId: string): Promise<string | null> {
  const student = await db.student.findFirst({ where: { id: studentId, tenantId }, select: { homeBranchId: true } });
  if (!student) return null;
  const offerings = await db.courseOffering.findMany({
    where: { tenantId, courseId, status: 'PUBLISHED', course: { kind: 'YTTC' }, batch: { deletedAt: null, status: { in: [...LIVE_BATCH_STATUSES] }, branchId: student.homeBranchId } },
    select: { batch: { select: { id: true, capacity: true } } },
    take: 2,
  });
  // With two running batches the studio decides who goes where.
  if (offerings.length !== 1) return null;
  const { id, capacity } = offerings[0]!.batch;
  if (capacity !== null && (await db.instituteEnrollment.count({ where: { tenantId, batchId: id, status: { not: 'WITHDRAWN' } } })) >= capacity) return null;
  return id;
}

/** One batch runs one course. Names the other course that holds this batch (open for admissions, or with trainees still learning), or null when it is free for `courseId`. */
export async function batchHeldByOther(db: Prisma.TransactionClient, tenantId: string, batchId: string, courseId: string): Promise<string | null> {
  const other = { tenantId, batchId, courseId: { not: courseId } };
  const offering = await db.courseOffering.findFirst({ where: { ...other, status: { in: ['DRAFT', 'PUBLISHED'] } }, select: { course: { select: { name: true } } } });
  if (offering) return offering.course.name;
  const enrollment = await db.instituteEnrollment.findFirst({ where: { ...other, status: 'ACTIVE' }, select: { rel_courseId: { select: { name: true } } } });
  return enrollment?.rel_courseId.name ?? null;
}

/** Someone coming back to a course keeps their old batch, unless it runs another course by now. */
export async function batchOnReturn(db: Prisma.TransactionClient, tenantId: string, courseId: string, studentId: string, oldBatchId?: string | null): Promise<string | null> {
  if (oldBatchId && !(await batchHeldByOther(db, tenantId, oldBatchId, courseId))) return oldBatchId;
  return courseBatchFor(db, tenantId, courseId, studentId);
}

/** When a batch is assigned to a YTTC course, trainees already on the course without a batch join it. */
export async function fillCourseBatch(db: Prisma.TransactionClient, tenantId: string, courseId: string): Promise<number> {
  const waiting = await db.instituteEnrollment.findMany({ where: { tenantId, courseId, batchId: null, status: 'ACTIVE', rel_courseId: { kind: 'YTTC' } }, select: { id: true, studentId: true }, orderBy: { createdAt: 'asc' } });
  let joined = 0;
  for (const e of waiting) {
    const batchId = await courseBatchFor(db, tenantId, courseId, e.studentId);
    if (!batchId) continue;
    await db.instituteEnrollment.update({ where: { id: e.id }, data: { batchId } });
    joined++;
  }
  return joined;
}
