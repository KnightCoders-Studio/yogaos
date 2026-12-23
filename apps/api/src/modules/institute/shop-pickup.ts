import { randomInt, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '@yogaos/database';

type Tx = Prisma.TransactionClient;
const MAX_TRIES = 5;
const LOCK_MINUTES = 10;

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Gives an order its 6-digit code, or a fresh one when the order has to be collected again. */
export async function issuePickupCode(tx: Tx, tenantId: string, checkoutId: string): Promise<void> {
  const code = newCode();
  await tx.instituteOrderPickup.upsert({ where: { checkoutId }, create: { checkoutId, tenantId, code }, update: { code, failedAttempts: 0, lockedUntil: null } });
}

/**
 * Compares the code the student showed. Returns what is wrong, or null when it matches; it does not throw,
 * because the counted attempt has to be saved. After a few wrong tries the order is locked for a while,
 * so nobody can get there by guessing.
 */
export async function checkPickupCode(tx: Tx, tenantId: string, checkoutId: string, raw: unknown): Promise<string | null> {
  const given = typeof raw === 'string' ? raw.replace(/\s/g, '') : '';
  if (!/^\d{6}$/.test(given)) return "Enter the 6-digit code from the student's dashboard";
  const pickup = await tx.instituteOrderPickup.findFirst({ where: { checkoutId, tenantId } });
  if (!pickup) return 'This order has no code. Cancel it and ask the student to order again.';
  const now = Date.now();
  if (pickup.lockedUntil && pickup.lockedUntil.getTime() > now) return `Too many wrong codes. Try again in ${Math.ceil((pickup.lockedUntil.getTime() - now) / 60_000)} minutes.`;
  if (timingSafeEqual(Buffer.from(given), Buffer.from(pickup.code))) return null;
  // An expired lock starts a new round of tries.
  const failed = (pickup.lockedUntil ? 0 : pickup.failedAttempts) + 1, locked = failed >= MAX_TRIES;
  await tx.instituteOrderPickup.update({ where: { checkoutId }, data: { failedAttempts: failed, lockedUntil: locked ? new Date(now + LOCK_MINUTES * 60_000) : null } });
  return locked ? `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes.` : `Wrong code. ${MAX_TRIES - failed} ${MAX_TRIES - failed === 1 ? 'try' : 'tries'} left.`;
}
