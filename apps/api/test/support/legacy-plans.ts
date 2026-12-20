import { prisma, PlanType } from '@yogaos/database';

/**
 * New CLASS_PACK / SINGLE_DROP_IN plans can no longer be created through PlansService,
 * but studios still hold such plans from before that rule. Tests that exercise credit
 * handling on those existing plans create them directly, the way they exist in old data.
 */
export async function createLegacyCreditPlan(
  tenantId: string,
  data: {
    name: string;
    planType: 'CLASS_PACK' | 'SINGLE_DROP_IN';
    price: number;
    validityDays?: number;
    durationDays?: number;
    creditCount?: number;
    isMultiBranchValid?: boolean;
    homeBranchId?: string | null;
    maxFreezesAllowed?: number;
    maxFreezeDays?: number;
  }
) {
  return prisma.membershipPlan.create({
    data: {
      tenantId,
      name: data.name,
      planType: data.planType as PlanType,
      price: data.price,
      taxRatePercent: 18,
      sacCode: '9992',
      validityDays: data.validityDays ?? data.durationDays ?? 30,
      creditCount: data.planType === 'SINGLE_DROP_IN' ? data.creditCount ?? 1 : data.creditCount ?? null,
      isMultiBranchValid: data.isMultiBranchValid ?? true,
      homeBranchId: data.homeBranchId ?? null,
      ...(data.maxFreezesAllowed !== undefined ? { maxFreezesAllowed: data.maxFreezesAllowed } : {}),
      ...(data.maxFreezeDays !== undefined ? { maxFreezeDays: data.maxFreezeDays } : {}),
    },
  });
}

/**
 * Gives a student a pass on a legacy credit plan, as such passes exist in old data
 * (new assignments only accept time-based plans). Mirrors StudentMembershipsService.assignMembership.
 */
export async function assignLegacyCreditMembership(
  tenantId: string,
  data: { studentId: string; membershipPlanId: string; homeBranchId?: string; notes?: string; startDate?: string },
  userId: string
) {
  const plan = await prisma.membershipPlan.findFirstOrThrow({ where: { id: data.membershipPlanId, tenantId } });
  const student = await prisma.student.findFirstOrThrow({ where: { id: data.studentId, tenantId } });
  const startDate = data.startDate ? new Date(data.startDate) : new Date();
  const totalCredits = plan.planType === 'SINGLE_DROP_IN' ? plan.creditCount || 1 : plan.creditCount;
  const created = await prisma.studentMembership.create({
    data: {
      tenantId,
      studentId: data.studentId,
      membershipPlanId: plan.id,
      homeBranchId: data.homeBranchId ?? plan.homeBranchId ?? student.homeBranchId,
      planNameSnapshot: plan.name,
      planTypeSnapshot: plan.planType,
      priceSnapshot: plan.price,
      isMultiBranchSnapshot: plan.isMultiBranchValid,
      status: 'ACTIVE',
      startDate,
      expiryDate: new Date(startDate.getTime() + plan.validityDays * 86400000),
      totalCredits,
      remainingCredits: totalCredits,
      freezesUsed: 0,
      totalFrozenDays: 0,
      notes: data.notes ?? null,
    },
  });
  if (totalCredits) {
    await prisma.membershipCreditLedger.create({
      data: {
        tenantId,
        studentMembershipId: created.id,
        studentId: data.studentId,
        entryType: 'INITIAL_ALLOCATION',
        creditsDelta: totalCredits,
        balanceAfter: totalCredits,
        reason: `Initial allocation for ${plan.name}`,
        performedByUserId: userId,
      },
    });
  }
  return { ...created, priceSnapshot: Number(created.priceSnapshot) };
}
