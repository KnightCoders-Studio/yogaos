import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { parseEncryptionKeysEnv } from './production-secret-guard.js';

/**
 * Browsers cannot send a login header for <img>, <audio> or EventSource, so those addresses carry a ticket.
 * A ticket only opens chat files and chat events, ends after some hours, and stops working when its login ends.
 * The real login token must never be part of an address: addresses land in server logs and browser history.
 */
export const LINK_TICKET_PREFIX = 'ct_';
export const LINK_TICKET_TTL_MS = 12 * 60 * 60 * 1000;

export interface LinkTicket {
  kind: 'STUDENT' | 'STAFF';
  sessionId: string;
  tenantId: string;
}

function sign(payload: string): Buffer {
  const { rawKeysByVersion, activeVersion } = parseEncryptionKeysEnv();
  const secret = rawKeysByVersion.get(activeVersion);
  if (!secret) throw new Error('No encryption key is set');
  const key = Buffer.from(hkdfSync('sha256', secret, 'yogaos-link-ticket', 'hmac-sha256', 32));
  return createHmac('sha256', key).update(payload).digest();
}

export function createLinkTicket(ticket: LinkTicket, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify([ticket.kind, ticket.sessionId, ticket.tenantId, now + LINK_TICKET_TTL_MS])).toString('base64url');
  return `${LINK_TICKET_PREFIX}${payload}.${sign(payload).toString('base64url')}`;
}

export function readLinkTicket(raw: string | undefined, now = Date.now()): LinkTicket | null {
  if (!raw?.startsWith(LINK_TICKET_PREFIX)) return null;
  const [payload, signature, extra] = raw.slice(LINK_TICKET_PREFIX.length).split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const given = Buffer.from(signature, 'base64url'), expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const [kind, sessionId, tenantId, expiresAt] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as [LinkTicket['kind'], string, string, number];
  return expiresAt > now ? { kind, sessionId, tenantId } : null;
}
