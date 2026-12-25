/**
 * Creates the superadmin login, or gives an existing superadmin a new password.
 * The password is made here and printed once, unless SUPERADMIN_PASSWORD holds the one to use.   pnpm --filter @yogaos/api superadmin you@example.com
 */
import { prisma } from '@yogaos/database';
import * as bcrypt from 'bcryptjs';
import { generatePassword, setPassword } from '../modules/organizations/superadmin.service.js';

async function run() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Give the email of the superadmin, for example: superadmin you@example.com');
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, isSuperAdmin: true } });
  if (existing && !existing.isSuperAdmin) throw new Error(`${email} is already a studio or student account. Use another email for the superadmin`);
  const chosen = process.env.SUPERADMIN_PASSWORD;
  if (chosen && !/^(?=.*[A-Za-z])(?=.*[0-9]).{8,128}$/.test(chosen)) throw new Error('SUPERADMIN_PASSWORD needs at least 8 characters with a letter and a number');
  const password = chosen || generatePassword(), secretHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async (tx) => {
    const user = existing ?? await tx.user.create({ data: { email, fullName: 'Superadmin', isSuperAdmin: true } });
    await setPassword(tx, user.id, secretHash);
  });
  console.log(`\n${existing ? 'New password set' : 'Superadmin created'}\n  Login ID : ${email}\n  Password : ${chosen ? 'the one you chose' : `${password}\nWrite it down now, it is not shown again.`}\n`);
}

run().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; }).finally(() => prisma.$disconnect());
