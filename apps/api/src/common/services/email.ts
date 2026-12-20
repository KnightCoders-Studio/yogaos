import { getLogger } from '@yogaos/logger';

const logger = getLogger('Email');

export type OutgoingEmail = {
  to: string;
  toName?: string;
  subject: string;
  text: string;
  /** Shown as the sender name; the sender address is always EMAIL_FROM. */
  senderName?: string;
};

const sender = (env = process.env) => env.EMAIL_FROM || env.LEADS_EMAIL_FROM || '';

/** Transactional email needs BREVO_API_KEY and EMAIL_FROM (LEADS_EMAIL_FROM is accepted for older setups). */
export function emailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.BREVO_API_KEY && sender(env));
}

/** Public base URL of a web app, for links inside emails. */
export function appUrl(portal: 'ACADEMY' | 'MANAGEMENT', env: Record<string, string | undefined> = process.env): string {
  const raw = portal === 'MANAGEMENT'
    ? env.MANAGEMENT_APP_URL || 'http://localhost:3001'
    : env.ACADEMY_APP_URL || env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export class EmailDeliveryError extends Error {}

/** Sends one plain-text email through Brevo. Throws EmailDeliveryError when it cannot be delivered. */
export async function sendEmail(message: OutgoingEmail): Promise<{ providerId: string }> {
  if (!emailConfigured()) throw new EmailDeliveryError('Email is not configured. Set BREVO_API_KEY and EMAIL_FROM on the API server.');
  let response: Response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: sender(), name: message.senderName || 'YogaOS' },
        to: [{ email: message.to, ...(message.toName ? { name: message.toName } : {}) }],
        subject: message.subject,
        textContent: message.text,
      }),
      signal: AbortSignal.timeout(12000),
    });
  } catch (err) {
    logger.warn({ err }, 'Email provider unreachable');
    throw new EmailDeliveryError('Email provider could not be reached. Please try again.');
  }
  if (!response.ok) {
    logger.warn({ status: response.status }, 'Email provider rejected message');
    throw new EmailDeliveryError('Email provider rejected the message.');
  }
  const body = (await response.json().catch(() => ({}))) as { messageId?: string };
  return { providerId: body.messageId ?? '' };
}
