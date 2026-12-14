import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { prisma, MembershipStatus } from '@yogaos/database';
import { classAttendanceModes, type ClassAttendanceMode, type MembershipEligibilityResult } from '@yogaos/contracts';
import {
  BranchScopeContext,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class EligibilityService {
  async checkEligibility(
    tenantId: string,
    studentId: string,
    sessionInstanceId: string,
    branchScope?: BranchScopeContext,
    requestedMode?: ClassAttendanceMode
  ): Promise<MembershipEligibilityResult> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionInstanceId, tenantId },
      include: {
        branch: { select: { name: true } },
      },
    });

    if (!session) {
      throw new NotFoundException(`Session with ID ${sessionInstanceId} not found`);
    }

    assertBranchAllowed(session.branchId, branchScope);

    const now = new Date();
    const activeMemberships = await prisma.studentMembership.findMany({
      where: {
        tenantId,
        studentId,
        status: MembershipStatus.ACTIVE,
        deletedAt: null,
        expiryDate: { gte: now > session.startTimestamp ? now : session.startTimestamp },
        startDate: { lte: session.startTimestamp },
      },
      orderBy: { expiryDate: 'asc' },
    });

    if (activeMemberships.length === 0) {
      return {
        eligible: false,
        studentMembershipId: null,
        planType: null,
        planName: null,
        remainingCredits: null,
        expiryDate: null,
        reason: 'Student does not have any active membership or class pass',
      };
    }

    // Filter by branch eligibility
    const branchEligible = activeMemberships.filter((m) => {
      if (m.isMultiBranchSnapshot) return true;
      return m.homeBranchId === session.branchId;
    });

    if (branchEligible.length === 0) {
      return {
        eligible: false,
        studentMembershipId: null,
        planType: null,
        planName: null,
        remainingCredits: null,
        expiryDate: null,
        reason: 'Membership is restricted to a different home branch',
      };
    }

    // Filter by course/batch scope (course packages only cover sessions in their assigned batch)
    const batchEligible = branchEligible.filter((m) => {
      if (!m.batchIdSnapshot) return true;
      return m.batchIdSnapshot === session.batchId;
    });

    if (batchEligible.length === 0) {
      return {
        eligible: false,
        studentMembershipId: null,
        planType: null,
        planName: null,
        remainingCredits: null,
        expiryDate: null,
        reason: 'Membership is restricted to a different course/batch',
      };
    }

    // Check credits (TIME_UNLIMITED & COURSE_PACKAGE do not consume per-class credits)
    const allowsMode = (membershipMode: ClassAttendanceMode | null) =>
      classAttendanceModes(session.deliveryMode, membershipMode).some(mode => !requestedMode || requestedMode === mode);
    const modeEligible = batchEligible.filter(membership => allowsMode(membership.attendanceModeSnapshot));
    if (!modeEligible.length) {
      return { eligible: false, reason: 'Membership does not cover this attendance mode' };
    }
    const creditEligible = modeEligible.filter((m) => {
      if (m.planTypeSnapshot === 'TIME_UNLIMITED' || m.planTypeSnapshot === 'COURSE_PACKAGE') {
        return true;
      }
      return m.remainingCredits !== null && m.remainingCredits > 0;
    });

    if (creditEligible.length === 0) {
      return {
        eligible: false,
        studentMembershipId: null,
        planType: null,
        planName: null,
        remainingCredits: 0,
        expiryDate: null,
        reason: 'Class pass has 0 remaining credits',
      };
    }

    // Prefer course-matched package, then global unlimited, then earliest expiring pack
    const courseMatch = creditEligible.find(
      (m) => m.batchIdSnapshot && m.batchIdSnapshot === session.batchId
    );
    const unlimited = creditEligible.find((m) => m.planTypeSnapshot === 'TIME_UNLIMITED');
    const selected = courseMatch || unlimited || creditEligible[0];

    return {
      eligible: true,
      attendanceMode: requestedMode ?? classAttendanceModes(session.deliveryMode, selected.attendanceModeSnapshot)[0],
      studentMembershipId: selected.id,
      planType: selected.planTypeSnapshot,
      planName: selected.planNameSnapshot,
      remainingCredits: selected.remainingCredits,
      expiryDate: selected.expiryDate.toISOString(),
      reason: 'Eligible for session attendance',
    };
  }
}
