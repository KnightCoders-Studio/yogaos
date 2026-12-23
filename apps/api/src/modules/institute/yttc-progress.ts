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
  /** Training hours come from the attendance taken for syllabus classes, not from regular batch classes. */
  hasSyllabus: boolean;
  /** Every requirement is met, so the certificate can be issued. */
  canClaim: boolean;
  checks: { key: string; label: string; done: boolean; detail: string }[];
};

export async function yttcProgress(tenantId: string, onlyEnrollmentId?: string, courseId?: string): Promise<YttcProgress[]> {
  const enrollments = await prisma.instituteEnrollment.findMany({
    where: {
      tenantId,
      ...(onlyEnrollmentId ? { id: onlyEnrollmentId } : {}),
      ...(courseId ? { courseId } : {}),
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
    const [sessions, assignments, exams, submissions, results, approvedPractice, lessons, verifiedTeaching] = await Promise.all([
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
      prisma.courseLesson.count({ where: { tenantId, courseId: enrollment.courseId } }),
      prisma.courseLessonProgress.count({ where: { tenantId, enrollmentId: enrollment.id, verifiedAt: { not: null }, lesson: { kind: 'TEACHING' } } }),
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
    const passedExam = (kind: string) => {
      const list = exams.filter((exam) => exam.kind === kind);
      return { list, passed: list.filter((exam) => results.some((r) => r.examId === exam.id && r.score >= course.passPercent)).length };
    };
    const examCheck = (kind: string, label: string) => {
      const { list, passed } = passedExam(kind);
      return { key: kind, label, done: list.length > 0 && passed === list.length, detail: list.length ? `${passed}/${list.length} passed` : 'Not scheduled yet' };
    };
    const passedAssignments = assignments.filter((a) => submissions.some((x) => x.assignmentId === a.id && x.score >= course.passPercent)).length;
    const taught = approvedPractice > 0 || verifiedTeaching > 0;
    const checks = [
      { key: 'HOURS', label: 'Training hours', done: enrollment.trainingMinutes >= course.hours * 60, detail: `${Math.round(enrollment.trainingMinutes / 6) / 10} of ${course.hours} hours attended` },
      { key: 'ATTENDANCE', label: 'Attendance', done: enrollment.attendancePercent >= course.requiredAttendance, detail: `${enrollment.attendancePercent}% of ${course.requiredAttendance}% needed` },
      { key: 'TEACHING', label: 'Teaching practice', done: taught, detail: taught ? 'Done' : 'Not attended yet' },
      { key: 'ASSIGNMENTS', label: 'Assignments', done: passedAssignments === assignments.length, detail: assignments.length ? `${passedAssignments}/${assignments.length} passed` : 'None required' },
      examCheck('THEORY', 'Theory exam'),
      examCheck('PRACTICAL', 'Practical exam'),
      ...exams.filter((x) => !['THEORY', 'PRACTICAL'].includes(x.kind)).slice(0, 1).map((x) => examCheck(x.kind, 'Other exams')),
    ];
    const pending: string[] = [];
    if (enrollment.trainingMinutes < course.hours * 60) pending.push(`${course.hours} verified training hours`);
    if (enrollment.attendancePercent < course.requiredAttendance) pending.push(`${course.requiredAttendance}% verified attendance`);
    if (!exams.some(exam => exam.kind === 'THEORY')) pending.push('theory exam');
    if (!exams.some(exam => exam.kind === 'PRACTICAL')) pending.push('practical exam');
    if (exams.some(exam => !results.some(result => result.examId === exam.id && result.score >= course.passPercent))) pending.push('passing results for all exams');
    if (assignments.some(assignment => !submissions.some(submission => submission.assignmentId === assignment.id && submission.score >= course.passPercent))) pending.push('passing submissions for all assignments');
    if (!taught) pending.push('approved teaching practice');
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
      hasSyllabus: lessons > 0,
      canClaim: checks.every((c) => c.done),
      checks,
      readyToCertify: pending.length === 0 || Boolean(enrollment.InstituteCertificate_enrollmentId_back),
    };
  }));
}
