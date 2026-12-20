import { Prisma } from '@yogaos/database';

type Db = { $queryRaw: <T = unknown>(query: Prisma.Sql) => Prisma.PrismaPromise<T> };

/** Last 10 digits: how we tell two spellings of the same Indian mobile number apart ("+91 98765 43210" = "9876543210"). */
export const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-10);

/** One stored format: digits only, keeping a leading + for a country code. */
export const normalizePhone = (phone: string) => {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
};

/** Student ids in a studio whose phone matches, whatever spaces or dashes were stored with it. */
export async function studentIdsByPhone(db: Db, tenantId: string, phone: string): Promise<string[]> {
  const key = phoneKey(phone);
  if (key.length < 8) return [];
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM "Student"
    WHERE "tenantId" = ${tenantId} AND "deletedAt" IS NULL
      AND right(regexp_replace("mobilePhone", '\\D', '', 'g'), 10) = ${key}`);
  return rows.map((row) => row.id);
}

/** Open lead ids in a studio whose phone matches, newest first. */
export async function openLeadIdsByPhone(db: Db, tenantId: string, phone: string): Promise<string[]> {
  const key = phoneKey(phone);
  if (key.length < 8) return [];
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM "Lead"
    WHERE "tenantId" = ${tenantId}
      AND status IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED')
      AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${key}
    ORDER BY "createdAt" DESC`);
  return rows.map((row) => row.id);
}
