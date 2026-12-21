import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

export type ReminderChannelKey = 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'TELEGRAM';

export interface ReminderChannelStatus {
  channel: ReminderChannelKey;
  label: string;
  configured: boolean;
  provider: string;
  requiredEnv: string[];
  note: string;
}

@Injectable()
export class ReminderChannelsService {
  getStatuses(): ReminderChannelStatus[] {
    const emailConfigured = Boolean(
      (process.env.SMTP_HOST && process.env.SMTP_FROM) || process.env.RESEND_API_KEY
    );
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const telegramConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN);

    return [
      {
        channel: 'IN_APP',
        label: 'In-App Alerts',
        configured: true,
        provider: 'YogaOS Native',
        requiredEnv: [],
        note: 'Always active inside Management & Leo AI lookup.',
      },
      {
        channel: 'EMAIL',
        label: 'Email',
        configured: emailConfigured,
        provider: process.env.RESEND_API_KEY ? 'Resend API' : 'SMTP',
        requiredEnv: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'],
        note: emailConfigured
          ? 'Ready to send reminder emails.'
          : 'Configure SMTP (or RESEND_API_KEY) env vars to enable real email delivery.',
      },
      {
        channel: 'WHATSAPP',
        label: 'WhatsApp Business',
        configured: whatsappConfigured,
        provider: 'Meta WhatsApp Cloud API',
        requiredEnv: ['WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
        note: whatsappConfigured
          ? 'Ready to send official WhatsApp Business messages.'
          : 'Configure official Meta WhatsApp Cloud API credentials to enable WhatsApp delivery.',
      },
      {
        channel: 'TELEGRAM',
        label: 'Telegram Bot',
        configured: telegramConfigured,
        provider: 'Telegram Bot API',
        requiredEnv: ['TELEGRAM_BOT_TOKEN'],
        note: telegramConfigured
          ? 'Ready to send Telegram bot notifications.'
          : 'Configure TELEGRAM_BOT_TOKEN to enable Telegram bot delivery.',
      },
    ];
  }

  async dispatch(
    user: AuthenticatedUser,
    reminderId: string,
    channel: ReminderChannelKey,
    target?: string | null
  ): Promise<{ sent: boolean; configured: boolean; channel: ReminderChannelKey; status: 'DELIVERED' | 'FAILED'; message: string }> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const reminder = await prisma.reminder.findFirst({ where: { id: reminderId, tenantId } });
    if (!reminder) throw new NotFoundException('Reminder not found.');

    const allowed =
      user.activeRole === 'OWNER' ||
      reminder.visibility === 'TEAM' ||
      (reminder.createdByActorType === 'STAFF' && reminder.createdByActorId === user.id) ||
      (reminder.recipientActorType === 'STAFF' && reminder.recipientActorId === user.id);
    if (!allowed) throw new ForbiddenException('You cannot dispatch this reminder.');

    const text = `YogaOS Reminder: ${reminder.title}${reminder.description ? `\n${reminder.description}` : ''}\nDue: ${new Date(reminder.dueAt).toLocaleString()}`;

    const logResult = async (status: 'DELIVERED' | 'FAILED', note: string) => {
      await prisma.reminderDeliveryLog.create({
        data: {
          tenantId,
          reminderId: reminder.id,
          eventType: status === 'DELIVERED' ? 'DUE' : 'UPDATED',
          channel,
          status,
          actorId: user.id,
          note,
        },
      });
    };

    if (channel === 'IN_APP') {
      await logResult('DELIVERED', 'Delivered in-app');
      return {
        sent: true,
        configured: true,
        channel,
        status: 'DELIVERED',
        message: 'Delivered as an in-app notification.',
      };
    }

    const statusInfo = this.getStatuses().find((s) => s.channel === channel);
    if (!statusInfo?.configured) {
      const msg = `${statusInfo?.label || channel} is not configured in this environment. Missing: ${(statusInfo?.requiredEnv || []).join(', ')}`;
      await logResult('FAILED', msg);
      return { sent: false, configured: false, channel, status: 'FAILED', message: msg };
    }

    const recipient = target?.trim();
    if (!recipient) {
      const msg = `Destination (${channel === 'EMAIL' ? 'email address' : channel === 'WHATSAPP' ? 'E.164 phone number' : 'Telegram chat ID'}) is required.`;
      await logResult('FAILED', msg);
      return { sent: false, configured: true, channel, status: 'FAILED', message: msg };
    }

    try {
      if (channel === 'WHATSAPP') {
        const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
        const token = process.env.WHATSAPP_CLOUD_TOKEN!;
        const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: recipient.replace(/[^\d]/g, ''),
            type: 'text',
            text: { body: text },
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`WhatsApp API HTTP ${res.status}: ${body.slice(0, 180)}`);
        }
        await logResult('DELIVERED', `Sent via WhatsApp Cloud API to ${recipient}`);
        return { sent: true, configured: true, channel, status: 'DELIVERED', message: `Sent via WhatsApp to ${recipient}.` };
      }

      if (channel === 'TELEGRAM') {
        const token = process.env.TELEGRAM_BOT_TOKEN!;
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: recipient, text }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`Telegram API HTTP ${res.status}: ${body.slice(0, 180)}`);
        }
        await logResult('DELIVERED', `Sent via Telegram Bot API to ${recipient}`);
        return { sent: true, configured: true, channel, status: 'DELIVERED', message: `Sent via Telegram to ${recipient}.` };
      }

      if (channel === 'EMAIL' && process.env.RESEND_API_KEY) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.SMTP_FROM || 'YogaOS <noreply@yogaos.local>',
            to: [recipient],
            subject: `Reminder: ${reminder.title}`,
            text,
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`Resend API HTTP ${res.status}: ${body.slice(0, 180)}`);
        }
        await logResult('DELIVERED', `Sent via Resend API to ${recipient}`);
        return { sent: true, configured: true, channel, status: 'DELIVERED', message: `Email sent to ${recipient}.` };
      }

      // SMTP fallback marker (if SMTP_HOST is set without Resend)
      const note = 'SMTP credentials detected; attach nodemailer transport in production deployment.';
      await logResult('FAILED', note);
      return { sent: false, configured: true, channel, status: 'FAILED', message: note };
    } catch (err: any) {
      const msg = err?.message || 'External dispatch failed.';
      await logResult('FAILED', msg);
      return { sent: false, configured: true, channel, status: 'FAILED', message: msg };
    }
  }
}
