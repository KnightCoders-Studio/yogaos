import { prisma } from '@yogaos/database';
import { CryptoService } from '../common/services/crypto.service.js';

export interface ReencryptResult {
  targetKeyVersion: number;
  scanned: number;
  updated: number;
  remainingLegacyV1: number;
}

export async function reencryptHealthDisclaimers(
  cryptoService: CryptoService,
  options: { targetVersion?: number; tenantId?: string } = {}
): Promise<ReencryptResult> {
  const targetVersion = options.targetVersion ?? cryptoService.getCurrentKeyVersion();
  if (targetVersion < 2) {
    throw new Error(
      `Re-encryption target keyVersion must be >= 2 (received ${targetVersion}).`
    );
  }

  const rows = await prisma.studentHealthDisclaimer.findMany({
    where: { tenantId: options.tenantId, keyVersion: { lt: targetVersion } },
    select: {
      id: true,
      tenantId: true,
      healthNotesCiphertext: true,
      healthNotesIv: true,
      healthNotesTag: true,
      keyVersion: true,
    },
  });

  let updated = 0;
  for (const row of rows) {
    const plainText = cryptoService.decryptAesGcm(
      row.healthNotesCiphertext,
      row.healthNotesIv,
      row.healthNotesTag,
      row.tenantId,
      row.keyVersion
    );
    const reencrypted = cryptoService.encryptAesGcm(plainText, row.tenantId, targetVersion);

    await prisma.studentHealthDisclaimer.update({
      where: { id: row.id },
      data: {
        healthNotesCiphertext: reencrypted.ciphertext,
        healthNotesIv: reencrypted.iv,
        healthNotesTag: reencrypted.tag,
        keyVersion: reencrypted.keyVersion,
      },
    });
    updated++;
  }

  const remainingLegacyV1 = await prisma.studentHealthDisclaimer.count({
    where: { tenantId: options.tenantId, keyVersion: 1 },
  });

  return {
    targetKeyVersion: targetVersion,
    scanned: rows.length,
    updated,
    remainingLegacyV1,
  };
}

// Execute when run directly as CLI: tsx src/scripts/reencrypt-health-disclaimers.ts
const isCliExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('reencrypt-health-disclaimers');

if (isCliExecution) {
  const cryptoService = new CryptoService(process.env);
  reencryptHealthDisclaimers(cryptoService)
    .then((result) => {
      console.log('Health disclaimer re-encryption complete:', JSON.stringify(result));
      process.exit(result.remainingLegacyV1 === 0 ? 0 : 1);
    })
    .catch((err) => {
      console.error('Health disclaimer re-encryption failed:', err?.message || err);
      process.exit(1);
    });
}
