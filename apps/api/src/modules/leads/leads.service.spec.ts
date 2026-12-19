import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { organizationFindUnique, leadUpdate } = vi.hoisted(() => ({
  organizationFindUnique: vi.fn(),
  leadUpdate: vi.fn(),
}));
vi.mock('@yogaos/database', () => ({
  prisma: { organization: { findUnique: organizationFindUnique }, lead: { update: leadUpdate } },
}));

import { LeadsService } from './leads.service.js';

describe('lead email', () => {
  const audit = { log: vi.fn() };
  const service = new LeadsService(audit as never);
  const originalKey = process.env.BREVO_API_KEY;
  const originalFrom = process.env.LEADS_EMAIL_FROM;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(service, 'getLead').mockResolvedValue({
      id: 'lead-1', tenantId: 'tenant-1', branchId: null, branchName: null,
      fullName: 'Anu', phone: '1234567890', email: 'anu@example.com', source: 'WEBSITE',
      interestedProgram: 'Morning yoga', status: 'NEW', followUpDate: null, notes: null,
      convertedStudentId: null, createdAt: '', updatedAt: '',
    });
    organizationFindUnique.mockResolvedValue({ name: 'Studio' });
    leadUpdate.mockResolvedValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = originalKey;
    if (originalFrom === undefined) delete process.env.LEADS_EMAIL_FROM; else process.env.LEADS_EMAIL_FROM = originalFrom;
  });

  it('does not claim delivery or advance the status when email is not configured', async () => {
    delete process.env.BREVO_API_KEY;
    delete process.env.LEADS_EMAIL_FROM;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(service.sendEmail('tenant-1', 'lead-1', {}, 'user-1')).rejects.toThrow('not configured');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(leadUpdate).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('marks a lead contacted only after the provider confirms an email ID', async () => {
    process.env.BREVO_API_KEY = 'test-key';
    process.env.LEADS_EMAIL_FROM = 'hello@example.com';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ messageId: 'email-1' }), { status: 201 }));
    await expect(service.sendEmail('tenant-1', 'lead-1', {}, 'user-1')).resolves.toEqual({ message: 'Email sent to anu@example.com', providerId: 'email-1' });
    expect(fetchSpy).toHaveBeenCalledWith('https://api.brevo.com/v3/smtp/email', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ 'api-key': 'test-key' }),
      body: expect.stringContaining('"textContent"'),
    }));
    expect(leadUpdate).toHaveBeenCalledWith({ where: { id: 'lead-1' }, data: { status: 'CONTACTED' } });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'LEAD_EMAIL_SENT' }));
  });

  it('keeps the status unchanged if the provider rejects the message', async () => {
    process.env.BREVO_API_KEY = 'test-key';
    process.env.LEADS_EMAIL_FROM = 'hello@example.com';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 403 }));
    await expect(service.sendEmail('tenant-1', 'lead-1', {}, 'user-1')).rejects.toThrow('rejected');
    expect(leadUpdate).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});
