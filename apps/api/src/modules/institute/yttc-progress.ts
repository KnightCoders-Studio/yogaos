import { prisma } from '@yogaos/database';

export type YttcProgress = {
  enrollmentId: string;
  studentName: string;
  courseName: string;
  status: string;
  requiredMinutes: number;
  requiredAttendance: number;
  recordedMinutes: number;
  recordedAttendance: number;
  classMinutes: number;
  classAttendance: number;
  completedClasses: number;
  attendedClasses: number;
  hasClassEvidence: boolean;
  pending: string[];
  readyToCertify: boolean;
};

export async function yttcProgress(tenantId: string, onlyEnrollmentId?: string): Promise<YttcProgress[]> {
  const enrollments = await prisma.instituteEnrollment.findMany({
    where: {
      tenantId,
      ...(onlyEnrollmentId ? { id: onlyEnrollmentId } : {}),
      rel_courseId: { kind: 'YTTC' },
      status: { in: ['ACTIVE', 'COMPLETED'] },
    },
    include: {
      rel_courseId: { select: { name: true, hours: true, requiredAttendance: true, passPercent: true } },
      rel_studentId: { select: { fullName: true } },
      InstituteCertificate_enrollmentId_back: { select: { id: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: onlyEnrollmentId ? 1 : 200,
  });

  return Promise.all(enrollments.map(async (enrollment) => {
    const course = enrollment.rel_courseId;
    const [sessions, assignments, exams, submissions, results, approvedPractice] = await Promise.all([
      enrollment.batchId ? prisma.classSessionInstance.findMany({
        where: {
          tenantId, batchId: enrollment.batchId, status: 'COMPLETED',
          startTimestamp: { gte: enrollment.createdAt },
          endTimestamp: { lte: new Date() },
        },
        select: {
          id: true,
          bookings: {
            where: { studentId: enrollment.studentId, status: 'ATTENDED' },
            select: { attendance: { select: { attendedMinutes: true, completionStatus: true } } },
          },
        },
      }) : Promise.resolve([]),
      prisma.instituteAssignment.findMany({ where: { tenantId, courseId: enrollment.courseId }, select: { id: true } }),
      prisma.instituteExam.findMany({ where: { tenantId, courseId: enrollment.courseId }, select: { id: true, kind: true } }),
      prisma.instituteSubmission.findMany({ where: { tenantId, enrollmentId: enrollment.id, status: 'PASSED' }, select: { assignmentId: true, score: true } }),
      prisma.instituteResult.findMany({ where: { tenantId, enrollmentId: enrollment.id }, select: { examId: true, score: true } }),
      prisma.institutePractice.count({ where: { tenantId, enrollmentId: enrollment.id, status: 'APPROVED' } }),
    ]);
    let attendedClasses = 0;
    let classMinutes = 0;
    for (const session of sessions) {
      const attendance = session.bookings[0]?.attendance;
      if (!attendance || attendance.completionStatus === 'IN_PROGRESS') continue;
      classMinutes += Math.max(0, attendance.attendedMinutes);
      if (attendance.completionStatus === 'COMPLETED') attendedClasses++;
    }
    const classAttendance = sessions.length ? Math.round(attendedClasses * 100 / sessions.length) : 0;
    const pending: string[] = [];
    if (enrollment.trainingMinutes < course.hours * 60) pending.push(`${course.hours} verified training hours`);
    if (enrollment.attendancePercent < course.requiredAttendance) pending.push(`${course.requiredAttendance}% verified attendance`);
    if (!exams.some(exam => exam.kind === 'THEORY')) pending.push('theory exam');
    if (!exams.some(exam => exam.kind === 'PRACTICAL')) pending.push('practical exam');
    if (exams.some(exam => !results.some(result => result.examId === exam.id && result.score >= course.passPercent))) pending.push('passing results for all exams');
    if (assignments.some(assignment => !submissions.some(submission => submission.assignmentId === assignment.id && submission.score >= course.passPercent))) pending.push('passing submissions for all assignments');
    if (!approvedPractice) pending.push('approved teaching practice');
    if (enrollment.status !== 'COMPLETED') pending.push('completed enrollment status');
    return {
      enrollmentId: enrollment.id,
      studentName: enrollment.rel_studentId.fullName,
      courseName: course.name,
      status: enrollment.status,
      requiredMinutes: course.hours * 60,
      requiredAttendance: course.requiredAttendance,
      recordedMinutes: enrollment.trainingMinutes,
      recordedAttendance: enrollment.attendancePercent,
      classMinutes,
      classAttendance,
      completedClasses: sessions.length,
      attendedClasses,
      hasClassEvidence: sessions.length > 0,
      pending,
      readyToCertify: pending.length === 0 || Boolean(enrollment.InstituteCertificate_enrollmentId_back),
    };
  }));
}
