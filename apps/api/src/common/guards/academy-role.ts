export type AcademyJourney = 'student' | 'training' | 'careers';
export function isJourney(value: unknown): value is AcademyJourney {
  return value === 'student' || value === 'training' || value === 'careers';
}
export function isLearningJourney(value: unknown): value is 'student' | 'training' {
  return value === 'student' || value === 'training';
}
export function allowsCourse(journey: unknown, kind: string) {
  return journey === 'student' ? kind === 'GENERAL' : journey === 'training' && kind === 'YTTC';
}
export function allowsRecruitment(journey: unknown) { return journey === 'careers'; }
export function journeyCourseFilter(journey: unknown) {
  // Fail closed even if a caller forgets the explicit learning-role check.
  return { in: journey === 'student' ? ['GENERAL'] : journey === 'training' ? ['YTTC'] : [] as string[] };
}
