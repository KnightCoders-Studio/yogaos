// A credential-format prefix identifies Owner-managed passwords while preserving legacy bcrypt hashes.
export const OWNER_STUDENT_PASSWORD_PREFIX = 'owner8:';

export function isOwnerStudentPassword(hash: string | null | undefined): boolean {
  return Boolean(hash?.startsWith(OWNER_STUDENT_PASSWORD_PREFIX));
}

export function getStudentPasswordHash(hash: string): string {
  return isOwnerStudentPassword(hash) ? hash.slice(OWNER_STUDENT_PASSWORD_PREFIX.length) : hash;
}
