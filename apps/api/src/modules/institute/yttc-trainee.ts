import type { Prisma } from '@yogaos/database';
import { prisma } from '@yogaos/database';

/** StudentActivity type that marks a studio student as a YTTC (teacher training) trainee. */
export const YTTC_TRAINEE_ACTIVITY = 'YTTC_TRAINEE';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * A studio student is a YTTC trainee when staff marked them so (register / lead convert),
 * or when they are enrolled in a YTTC course. Trainees sign in to the YTTC workspace only.
 */
export async function isYttcTrainee(db: Db, tenantId: string, studentId: string): Promise<boolean> {
  const [marked, enrolled] = await Promise.all([
    db.studentActivity.count({ where: { tenantId, studentId, activityType: YTTC_TRAINEE_ACTIVITY } }),
    db.instituteEnrollment.count({ where: { tenantId, studentId, status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' } } }),
  ]);
  return marked > 0 || enrolled > 0;
}

/** Mark a student as a YTTC trainee (idempotent). */
export async function markYttcTrainee(db: Db, tenantId: string, studentId: string, userId: string | null) {
  if (await db.studentActivity.count({ where: { tenantId, studentId, activityType: YTTC_TRAINEE_ACTIVITY } })) return false;
  await db.studentActivity.create({
    data: { tenantId, studentId, activityType: YTTC_TRAINEE_ACTIVITY, title: 'Marked as YTTC trainee', description: 'Signs in to the YTTC training dashboard', performedByUserId: userId },
  });
  return true;
}
