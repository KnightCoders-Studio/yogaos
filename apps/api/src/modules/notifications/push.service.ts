import { createECDH, hkdfSync } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { getLogger } from '@yogaos/logger';
import webpush from 'web-push';
import { parseEncryptionKeysEnv } from '../../common/security/production-secret-guard.js';

export type PushTarget = { tenantId: string; recipientType: string; recipientId: string };

/** Shows alerts on phones and browsers, also while the app is closed (Web Push). */
@Injectable()
export class PushService {
  private readonly logger = getLogger('Push');
  private readonly keys = PushService.serverKeys();
  get publicKey() { return this.keys.publicKey; }

  /** The server's signing key comes from its encryption key, so there is nothing more to set up. Browsers sign up again when it changes. */
  private static serverKeys() {
    const { rawKeysByVersion, activeVersion } = parseEncryptionKeysEnv();
    const secret = rawKeysByVersion.get(activeVersion);
    if (!secret) throw new Error('No encryption key is set');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(hkdfSync('sha256', secret, 'yogaos-web-push', 'vapid-p256', 32)));
    const text = (b: Buffer) => b.toString('base64url');
    return { publicKey: text(ecdh.getPublicKey()), privateKey: text(ecdh.getPrivateKey()) };
  }

  /** Sends to all devices of the person, or only to `endpoint`. Returns how many the push service accepted. */
  async send(to: PushTarget, message: { title: string; body: string; href: string; key: string }, ttlSeconds: number, endpoint?: string) {
    const { tenantId, recipientType, recipientId } = to;
    const devices = await prisma.pushDevice.findMany({ where: { tenantId, recipientType, recipientId, endpoint } });
    const app = process.env.NEXT_PUBLIC_APP_URL;
    const sent = await Promise.all(devices.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(message), {
          vapidDetails: { subject: app?.startsWith('https://') ? app : 'mailto:noreply@example.com', ...this.keys }, TTL: ttlSeconds, urgency: 'high', timeout: 10_000,
        });
        return true;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // The person turned alerts off, or the server key changed: the browser signs up again when the app is opened.
        if (status && [401, 403, 404, 410].includes(status)) await prisma.pushDevice.deleteMany({ where: { id: d.id } });
        else this.logger.warn({ status, message: (err as Error).message }, 'An alert could not be sent to a device');
        return false;
      }
    }));
    return sent.filter(Boolean).length;
  }
}
