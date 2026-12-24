import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  prisma,
  BatchEnrollmentStatus,
  PaymentMode,
  PaymentStatus,
  PublicRegistrationStatus,
  ReconciliationStatus,
  RefundStatus,
  StudentStatus,
  WebhookEventStatus,
} from '@yogaos/database';
import type {
  CreatePublicRegistrationRequest,
  CreateStudentRegistrationRequest,
  OwnerRegistrationSummary,
  PublicReceiptResponse,
  PublicRegistrationResponse,
  SandboxPaymentActionRequest,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { localDay, nextPeriod, storedDay } from '../classes/batch-fees.service.js';

type PaymentChoice = 'ONLINE' | 'OFFLINE' | 'FREE';
/** A registration's payment row says whether the student chose to pay at the studio. */
function paymentChoiceOf(paymentRequired: boolean, gatewayResponse: unknown): PaymentChoice {
  if (!paymentRequired) return 'FREE';
  return (gatewayResponse as Record<string, unknown> | null)?.offline ? 'OFFLINE' : 'ONLINE';
}

const EPHEMERAL_DEV_SANDBOX_SECRET = crypto.randomBytes(32).toString('hex');

export function isSandboxPaymentEnabled(): boolean {
  if (process.env.PUBLIC_PAYMENT_SANDBOX_ENABLED === 'true') return true;
  if (process.env.PUBLIC_PAYMENT_SANDBOX_ENABLED === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

export function getSandboxSigningSecret(): string {
  const configured = process.env.PUBLIC_PAYMENT_SANDBOX_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new ForbiddenException('Sandbox payment signing secret is not configured.');
  }
  return EPHEMERAL_DEV_SANDBOX_SECRET;
}

export function signSandboxPayload(rawBody: string, secret = getSandboxSigningSecret()): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function verifySandboxSignature(
  rawBody: string,
  signature: string,
  secret = getSandboxSigningSecret()
): boolean {
  if (!signature || typeof signature !== 'string') return false;
  const expected = signSandboxPayload(rawBody, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateReference(prefix: string): string {
  // Whoever has this number can open the receipt, so it must not be guessable.
  const token = crypto.randomBytes(10).toString('hex').toUpperCase();
  return `${prefix}-${token}`;
}

@Injectable()
export class PublicRegistrationService {
  constructor(private readonly audit: AuditService) {}

  private async getActiveOrgBySlug(slug: string) {
    const org = await prisma.organization.findUnique({
      where: { slug: slug.trim().toLowerCase() },
      select: { id: true, name: true, slug: true, currency: true, deletedAt: true },
    });
    if (!org || org.deletedAt) {
      throw new NotFoundException(`Studio "${slug}" not found.`);
    }
    return org;
  }

  private async buildPublicResponse(
    reg: {
      id: string;
      registrationReference: string;
      registrationStatus: PublicRegistrationStatus;
      paymentRequired: boolean;
      requiresApproval: boolean;
      expectedAmount: any;
      currency: string;
      batchId: string;
      branchId: string;
      pricingPackageId: string | null;
      paymentTransactionId: string | null;
    },
    message: string
  ): Promise<PublicRegistrationResponse> {
    const [batch, branch, pkg, payment] = await Promise.all([
      prisma.classBatch.findUnique({ where: { id: reg.batchId }, select: { name: true } }),
      prisma.branch.findUnique({ where: { id: reg.branchId }, select: { name: true } }),
      reg.pricingPackageId
        ? prisma.batchPricingPackage.findUnique({
            where: { id: reg.pricingPackageId },
            select: { name: true },
          })
        : Promise.resolve(null),
      reg.paymentTransactionId
        ? prisma.paymentTransaction.findUnique({
            where: { id: reg.paymentTransactionId },
            select: { status: true, gatewayOrderId: true, receiptNumber: true, gatewayResponse: true },
          })
        : Promise.resolve(null),
    ]);

    const amount = Number(reg.expectedAmount);
    const paymentMode: PublicRegistrationResponse['paymentMode'] =
      amount <= 0
        ? 'FREE'
        : isSandboxPaymentEnabled()
        ? 'SANDBOX'
        : 'GATEWAY_UNCONFIGURED';

    return {
      registrationId: reg.id,
      registrationReference: reg.registrationReference,
      status: reg.registrationStatus as PublicRegistrationResponse['status'],
      paymentRequired: reg.paymentRequired,
      requiresApproval: reg.requiresApproval,
      amount,
      currency: reg.currency,
      batchName: batch?.name ?? 'Class Batch',
      packageName: pkg?.name ?? null,
      branchName: branch?.name ?? 'Studio',
      paymentMode,
      paymentChoice: paymentChoiceOf(reg.paymentRequired, payment?.gatewayResponse ?? null),
      gatewayOrderId: payment?.gatewayOrderId ?? null,
      paymentStatus: payment?.status ?? null,
      receiptNumber: payment?.receiptNumber ?? null,
      message,
    };
  }

  async createRegistration(
    slug: string,
    batchId: string,
    dto: CreatePublicRegistrationRequest | CreateStudentRegistrationRequest,
    signedIn?: { tenantId: string; studentId: string }
  ): Promise<PublicRegistrationResponse> {
    const org = await this.getActiveOrgBySlug(slug);
    if (signedIn && signedIn.tenantId !== org.id) {
      throw new BadRequestException('You are signed in at another studio. Sign out to join a class here.');
    }

    // Idempotency guard for duplicate checkout attempts
    const existingByKey = await prisma.publicBatchRegistration.findUnique({
      where: {
        tenantId_idempotencyKey: {
          tenantId: org.id,
          idempotencyKey: dto.idempotencyKey,
        },
      },
    });
    if (existingByKey) {
      return this.buildPublicResponse(
        existingByKey,
        'Existing registration request returned safely.'
      );
    }

    const batch = await prisma.classBatch.findFirst({
      where: { id: batchId, tenantId: org.id, status: { in: ['ACTIVE', 'PUBLISHED'] }, category: { not: 'YTTC' }, deletedAt: null },
      include: {
        pricingPackages: {
          where: { isActive: true },
          select: { id: true, name: true, effectivePrice: true, currency: true, durationDays: true },
        },
      },
    });
    if (!batch) {
      throw new NotFoundException('Active class batch not found.');
    }

    // Server-side package validation & pricing calculation (never trust client price)
    let selectedPkg: (typeof batch.pricingPackages)[number] | null = null;
    if (dto.pricingPackageId) {
      selectedPkg = batch.pricingPackages.find((p) => p.id === dto.pricingPackageId) ?? null;
      if (!selectedPkg) {
        throw new BadRequestException('Selected pricing package is invalid for this batch.');
      }
    } else if (batch.pricingPackages.length > 0) {
      throw new BadRequestException('Please select a pricing package for this batch.');
    }

    const amount = selectedPkg
      ? Number(selectedPkg.effectivePrice)
      : batch.dropInPrice !== null
      ? Number(batch.dropInPrice)
      : 0;
    const currency = selectedPkg?.currency || org.currency || 'INR';
    const paymentRequired = amount > 0;
    const choice: PaymentChoice = !paymentRequired ? 'FREE' : dto.paymentChoice === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';
    // Website registrations always wait in "Pending" until the owner confirms them
    // (and, for pay-at-studio, confirms the payment was received).
    const requiresApproval = true;

    if (choice === 'ONLINE' && !isSandboxPaymentEnabled()) {
      throw new BadRequestException(
        'Online payments are not configured for this studio right now. Please contact the studio team.'
      );
    }

    const visitor = 'mobilePhone' in dto ? dto : null;
    if (!signedIn && !visitor) throw new BadRequestException('Please enter your name and mobile number.');
    const normalizedPhone = visitor?.mobilePhone.trim() ?? '';
    const normalizedEmail = visitor?.email ? visitor.email.trim().toLowerCase() : null;
    // The same number is stored with or without +91, so the last ten digits decide.
    const phoneDigits = normalizedPhone.replace(/\D/g, '');
    const phoneMatch = phoneDigits.length >= 10 ? { mobilePhone: { endsWith: phoneDigits.slice(-10) } } : { mobilePhone: normalizedPhone };

    const result = await prisma.$transaction(async (tx) => {
      // Capacity check
      if (batch.capacity !== null) {
        const activeCount = await tx.batchEnrollment.count({
          where: {
            tenantId: org.id,
            batchId: batch.id,
            status: BatchEnrollmentStatus.ACTIVE,
          },
        });
        if (activeCount >= batch.capacity) {
          throw new ConflictException('This batch has reached its maximum capacity.');
        }
      }

      // Privacy-safe existing student reuse (never reveal match status to caller)
      const findStudent = (who: { mobilePhone: string | { endsWith: string } } | { email: string }) =>
        tx.student.findFirst({ where: { tenantId: org.id, deletedAt: null, ...who }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      const matchedStudent = signedIn
        ? { id: signedIn.studentId }
        : ((await findStudent(phoneMatch)) ?? (normalizedEmail ? await findStudent({ email: normalizedEmail }) : null));

      const studentId = matchedStudent
        ? matchedStudent.id
        : (
            await tx.student.create({
              data: {
                tenantId: org.id,
                homeBranchId: batch.branchId,
                fullName: visitor!.fullName.trim(),
                mobilePhone: normalizedPhone,
                email: normalizedEmail,
                status: StudentStatus.ACTIVE,
                emergencyContactName: '',
                emergencyContactPhone: '',
                emergencyContactRelation: '',
              },
              select: { id: true },
            })
          ).id;

      // Prevent duplicate active enrollments
      const existingEnrollment = await tx.batchEnrollment.findFirst({
        where: {
          tenantId: org.id,
          batchId: batch.id,
          studentId,
          status: BatchEnrollmentStatus.ACTIVE,
        },
        select: { id: true },
      });
      if (existingEnrollment) {
        throw new ConflictException(
          'A registration or enrollment already exists for this batch. Please contact the studio if you need assistance.'
        );
      }

      const registrationReference = generateReference('REG');
      let paymentTransactionId: string | null = null;
      let batchEnrollmentId: string | null = null;
      let status: PublicRegistrationStatus = PublicRegistrationStatus.PENDING_PAYMENT;
      let enrolledAt: Date | null = null;

      if (choice === 'OFFLINE') {
        // Pay at the studio: the payment stays PENDING until the owner confirms they received it.
        const payment = await tx.paymentTransaction.create({
          data: {
            tenantId: org.id,
            branchId: batch.branchId,
            studentId,
            amount,
            currency,
            paymentMode: PaymentMode.CASH,
            status: PaymentStatus.PENDING,
            idempotencyKey: `pubreg:${dto.idempotencyKey}`,
            reconciliationStatus: ReconciliationStatus.UNMATCHED,
            gatewayResponse: {
              offline: true,
              registrationReference,
              batchId: batch.id,
              pricingPackageId: selectedPkg?.id ?? null,
            },
            notes: `Pay at studio · registration ${registrationReference} for ${batch.name}`,
          },
          select: { id: true },
        });
        paymentTransactionId = payment.id;
        status = PublicRegistrationStatus.PENDING_APPROVAL;
      } else if (paymentRequired) {
        const payment = await tx.paymentTransaction.create({
          data: {
            tenantId: org.id,
            branchId: batch.branchId,
            studentId,
            amount,
            currency,
            paymentMode: PaymentMode.ONLINE,
            status: PaymentStatus.PENDING,
            idempotencyKey: `pubreg:${dto.idempotencyKey}`,
            gatewayOrderId: `sandbox_order_${registrationReference}`,
            reconciliationStatus: ReconciliationStatus.UNMATCHED,
            gatewayResponse: {
              sandbox: true,
              provider: 'SANDBOX',
              registrationReference,
              batchId: batch.id,
              pricingPackageId: selectedPkg?.id ?? null,
            },
            notes: `Public registration ${registrationReference} for ${batch.name}`,
          },
          select: { id: true },
        });
        paymentTransactionId = payment.id;
        status = PublicRegistrationStatus.PENDING_PAYMENT;
      } else if (requiresApproval) {
        status = PublicRegistrationStatus.PENDING_APPROVAL;
      } else {
        const enrollment = await tx.batchEnrollment.create({
          data: {
            tenantId: org.id,
            branchId: batch.branchId,
            batchId: batch.id,
            studentId,
            pricingPackageId: selectedPkg?.id ?? null,
            status: BatchEnrollmentStatus.ACTIVE,
            startDate: new Date(),
            notes: `Enrolled via public website (${registrationReference})`,
          },
          select: { id: true },
        });
        batchEnrollmentId = enrollment.id;
        status = PublicRegistrationStatus.APPROVED_ENROLLED;
        enrolledAt = new Date();
      }

      const reg = await tx.publicBatchRegistration.create({
        data: {
          tenantId: org.id,
          branchId: batch.branchId,
          batchId: batch.id,
          studentId,
          pricingPackageId: selectedPkg?.id ?? null,
          paymentTransactionId,
          batchEnrollmentId,
          registrationReference,
          registrationStatus: status,
          paymentRequired,
          requiresApproval,
          expectedAmount: amount,
          currency,
          idempotencyKey: dto.idempotencyKey,
          notes: dto.notes?.trim() || null,
          enrolledAt,
        },
      });

      return reg;
    });

    await this.audit.log({
      tenantId: org.id,
      branchId: batch.branchId,
      userId: null,
      action: 'PUBLIC_REGISTRATION_CREATED',
      resourceType: 'PublicBatchRegistration',
      resourceId: result.id,
      details: {
        reference: result.registrationReference,
        batchId: batch.id,
        status: result.registrationStatus,
        paymentRequired,
        requiresApproval,
      },
    });

    const message =
      result.registrationStatus === PublicRegistrationStatus.APPROVED_ENROLLED
        ? 'You are enrolled! Your spot in this batch is confirmed.'
        : choice === 'OFFLINE'
        ? 'Registration received! Pay at the studio; your seat is confirmed once the studio records your payment.'
        : result.registrationStatus === PublicRegistrationStatus.PENDING_APPROVAL
        ? 'Registration received! The studio will confirm it shortly.'
        : 'Registration created. Complete the online payment below to send it to the studio for confirmation.';

    return this.buildPublicResponse(result, message);
  }

  async verifyAndProcessSandboxWebhook(
    slug: string,
    registrationReference: string,
    rawBody: string,
    signature: string
  ): Promise<PublicRegistrationResponse> {
    if (!verifySandboxSignature(rawBody, signature)) {
      throw new UnauthorizedException('Invalid webhook signature.');
    }

    let event: {
      eventId?: string;
      outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
      providerPaymentId?: string;
      amount?: number;
      currency?: string;
    };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new BadRequestException('Malformed webhook payload.');
    }

    const org = await this.getActiveOrgBySlug(slug);
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: {
        tenantId: org.id,
        registrationReference: registrationReference.trim().toUpperCase(),
      },
    });
    if (!reg || !reg.paymentTransactionId) {
      throw new NotFoundException('Pending payment registration not found.');
    }

    const eventId = event.eventId?.trim() || `evt_${registrationReference}_${event.outcome}`;

    // Replay / duplicate webhook protection
    const existingEvent = await prisma.webhookEvent.findFirst({
      where: { eventId },
      select: { id: true, status: true },
    });
    if (existingEvent && existingEvent.status === WebhookEventStatus.PROCESSED) {
      return this.buildPublicResponse(reg, 'Webhook already processed (idempotent).');
    }

    const expectedAmount = Number(reg.expectedAmount);
    if (
      event.outcome === 'SUCCEEDED' &&
      event.amount !== undefined &&
      Math.abs(Number(event.amount) - expectedAmount) > 0.01
    ) {
      await prisma.paymentTransaction.update({
        where: { id: reg.paymentTransactionId },
        data: { reconciliationStatus: ReconciliationStatus.DISCREPANCY },
      });
      throw new BadRequestException('Payment amount does not match the expected batch fee.');
    }

    if (
      event.outcome === 'SUCCEEDED' &&
      event.currency &&
      event.currency.toUpperCase() !== reg.currency.toUpperCase()
    ) {
      throw new BadRequestException('Payment currency does not match the expected currency.');
    }

    const webhookRecord =
      existingEvent ??
      (await prisma.webhookEvent.create({
        data: {
          tenantId: org.id,
          provider: 'RAZORPAY',
          eventId,
          eventType: `sandbox.payment.${event.outcome.toLowerCase()}`,
          signature: signature.slice(0, 128),
          payload: event as any,
          status: WebhookEventStatus.PROCESSING,
          paymentTransactionId: reg.paymentTransactionId,
        },
        select: { id: true, status: true },
      }));

    const updated = await prisma.$transaction(async (tx) => {
      const freshReg = await tx.publicBatchRegistration.findUnique({ where: { id: reg.id } });
      if (!freshReg || !freshReg.paymentTransactionId) {
        throw new NotFoundException('Registration not found.');
      }

      // Already finalized safely — never double-fulfill
      if (
        freshReg.registrationStatus === PublicRegistrationStatus.APPROVED_ENROLLED ||
        freshReg.registrationStatus === PublicRegistrationStatus.PENDING_APPROVAL
      ) {
        await tx.webhookEvent.update({
          where: { id: webhookRecord.id },
          data: { status: WebhookEventStatus.PROCESSED, processedAt: new Date() },
        });
        return freshReg;
      }

      if (event.outcome === 'SUCCEEDED') {
        const receiptNumber = generateReference('RCPT');
        const paidAt = new Date();
        await tx.paymentTransaction.update({
          where: { id: freshReg.paymentTransactionId },
          data: {
            status: PaymentStatus.COMPLETED,
            receiptNumber,
            gatewayPaymentId: event.providerPaymentId || `sandbox_pay_${generateReference('TX')}`,
            gatewaySignature: signature.slice(0, 64),
            reconciliationStatus: ReconciliationStatus.MATCHED,
            paidAt,
          },
        });

        let nextStatus: PublicRegistrationStatus = PublicRegistrationStatus.PENDING_APPROVAL;
        let batchEnrollmentId: string | null = freshReg.batchEnrollmentId;
        let enrolledAt: Date | null = freshReg.enrolledAt;

        if (!freshReg.requiresApproval) {
          const batch = await tx.classBatch.findUnique({
            where: { id: freshReg.batchId },
            select: { capacity: true },
          });
          const activeCount = await tx.batchEnrollment.count({
            where: {
              tenantId: org.id,
              batchId: freshReg.batchId,
              status: BatchEnrollmentStatus.ACTIVE,
            },
          });
          if (batch?.capacity !== null && batch?.capacity !== undefined && activeCount >= batch.capacity) {
            // Seat filled while paying — route to Owner review instead of overbooking
            nextStatus = PublicRegistrationStatus.PENDING_APPROVAL;
          } else {
            const existingEnroll = await tx.batchEnrollment.findFirst({
              where: {
                tenantId: org.id,
                batchId: freshReg.batchId,
                studentId: freshReg.studentId,
                status: BatchEnrollmentStatus.ACTIVE,
              },
              select: { id: true },
            });
            const enrollment =
              existingEnroll ??
              (await tx.batchEnrollment.create({
                data: {
                  tenantId: org.id,
                  branchId: freshReg.branchId,
                  batchId: freshReg.batchId,
                  studentId: freshReg.studentId,
                  pricingPackageId: freshReg.pricingPackageId,
                  status: BatchEnrollmentStatus.ACTIVE,
                  startDate: paidAt,
                  notes: `Verified payment ${receiptNumber} (${freshReg.registrationReference})`,
                },
                select: { id: true },
              }));
            batchEnrollmentId = enrollment.id;
            nextStatus = PublicRegistrationStatus.APPROVED_ENROLLED;
            enrolledAt = paidAt;
          }
        }

        const saved = await tx.publicBatchRegistration.update({
          where: { id: freshReg.id },
          data: {
            registrationStatus: nextStatus,
            batchEnrollmentId,
            enrolledAt,
          },
        });

        await tx.webhookEvent.update({
          where: { id: webhookRecord.id },
          data: { status: WebhookEventStatus.PROCESSED, processedAt: new Date() },
        });
        return saved;
      }

      // FAILED or CANCELLED
      await tx.paymentTransaction.update({
        where: { id: freshReg.paymentTransactionId },
        data: {
          status: PaymentStatus.FAILED,
          reconciliationStatus: ReconciliationStatus.UNMATCHED,
          notes: `Sandbox payment ${event.outcome.toLowerCase()}`,
        },
      });
      const saved = await tx.publicBatchRegistration.update({
        where: { id: freshReg.id },
        data: {
          registrationStatus:
            event.outcome === 'CANCELLED'
              ? PublicRegistrationStatus.CANCELLED
              : PublicRegistrationStatus.PAYMENT_FAILED,
        },
      });
      await tx.webhookEvent.update({
        where: { id: webhookRecord.id },
        data: { status: WebhookEventStatus.PROCESSED, processedAt: new Date() },
      });
      return saved;
    });

    await this.audit.log({
      tenantId: org.id,
      branchId: updated.branchId,
      userId: null,
      action:
        event.outcome === 'SUCCEEDED'
          ? 'PUBLIC_REGISTRATION_PAYMENT_VERIFIED'
          : 'PUBLIC_REGISTRATION_PAYMENT_FAILED',
      resourceType: 'PublicBatchRegistration',
      resourceId: updated.id,
      details: { eventId, outcome: event.outcome, status: updated.registrationStatus },
    });

    const message =
      updated.registrationStatus === PublicRegistrationStatus.APPROVED_ENROLLED
        ? 'Sandbox payment verified and batch enrollment activated.'
        : updated.registrationStatus === PublicRegistrationStatus.PENDING_APPROVAL
        ? 'Sandbox payment verified. Awaiting Owner approval.'
        : updated.registrationStatus === PublicRegistrationStatus.CANCELLED
        ? 'Payment cancelled. Enrollment was not activated.'
        : 'Payment failed. Enrollment was not activated.';

    return this.buildPublicResponse(updated, message);
  }

  async submitSandboxCheckoutOutcome(
    slug: string,
    registrationReference: string,
    action: SandboxPaymentActionRequest
  ): Promise<PublicRegistrationResponse> {
    if (!isSandboxPaymentEnabled()) {
      throw new ForbiddenException('Sandbox checkout is disabled in this environment.');
    }
    const org = await this.getActiveOrgBySlug(slug);
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: {
        tenantId: org.id,
        registrationReference: registrationReference.trim().toUpperCase(),
      },
    });
    if (!reg) throw new NotFoundException('Registration not found.');

    const payload = JSON.stringify({
      eventId: action.eventId || `sandbox_${generateReference('EVT')}`,
      outcome: action.outcome,
      providerPaymentId: action.providerPaymentId || `sandbox_pay_${generateReference('PAY')}`,
      amount: action.amount ?? Number(reg.expectedAmount),
      currency: action.currency || reg.currency,
    });
    const signature = signSandboxPayload(payload);
    return this.verifyAndProcessSandboxWebhook(slug, registrationReference, payload, signature);
  }

  async getPublicStatus(slug: string, registrationReference: string): Promise<PublicRegistrationResponse> {
    const org = await this.getActiveOrgBySlug(slug);
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: {
        tenantId: org.id,
        registrationReference: registrationReference.trim().toUpperCase(),
      },
    });
    if (!reg) throw new NotFoundException('Registration not found.');
    return this.buildPublicResponse(reg, 'Current registration status.');
  }

  async getPublicReceipt(slug: string, registrationReference: string): Promise<PublicReceiptResponse> {
    const org = await this.getActiveOrgBySlug(slug);
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: {
        tenantId: org.id,
        registrationReference: registrationReference.trim().toUpperCase(),
      },
    });
    if (!reg || !reg.paymentTransactionId) {
      throw new NotFoundException('No verified payment receipt found for this registration.');
    }
    const [payment, student, batch, pkg] = await Promise.all([
      prisma.paymentTransaction.findUnique({ where: { id: reg.paymentTransactionId } }),
      prisma.student.findUnique({ where: { id: reg.studentId }, select: { fullName: true } }),
      prisma.classBatch.findUnique({ where: { id: reg.batchId }, select: { name: true } }),
      reg.pricingPackageId
        ? prisma.batchPricingPackage.findUnique({ where: { id: reg.pricingPackageId }, select: { name: true } })
        : Promise.resolve(null),
    ]);
    if (!payment || !payment.receiptNumber || payment.status === PaymentStatus.PENDING || payment.status === PaymentStatus.FAILED) {
      throw new BadRequestException('Receipt is only available after payment verification.');
    }

    const gwMeta = (payment.gatewayResponse as Record<string, any> | null) ?? {};
    return {
      receiptNumber: payment.receiptNumber,
      registrationReference: reg.registrationReference,
      studioName: org.name,
      studentName: student?.fullName ?? 'Student',
      batchName: batch?.name ?? 'Class Batch',
      packageName: pkg?.name ?? null,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      paymentMethod: payment.paymentMode,
      gatewayProvider: payment.gatewayProvider ?? (gwMeta.sandbox ? 'SANDBOX' : null),
      gatewayOrderId: payment.gatewayOrderId,
      gatewayPaymentId: payment.gatewayPaymentId,
      paidAt: payment.paidAt.toISOString(),
      isSandbox: Boolean(gwMeta.sandbox),
    };
  }

  async listOwnerRegistrations(tenantId: string): Promise<OwnerRegistrationSummary[]> {
    const regs = await prisma.publicBatchRegistration.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    if (regs.length === 0) return [];

    const studentIds = [...new Set(regs.map((r) => r.studentId))];
    const batchIds = [...new Set(regs.map((r) => r.batchId))];
    const branchIds = [...new Set(regs.map((r) => r.branchId))];
    const pkgIds = [...new Set(regs.map((r) => r.pricingPackageId).filter(Boolean) as string[])];
    const payIds = [...new Set(regs.map((r) => r.paymentTransactionId).filter(Boolean) as string[])];
    const enrollIds = [...new Set(regs.map((r) => r.batchEnrollmentId).filter(Boolean) as string[])];

    const [students, batches, branches, pkgs, payments, enrollments] = await Promise.all([
      prisma.student.findMany({
        where: { id: { in: studentIds }, tenantId },
        select: { id: true, fullName: true, mobilePhone: true, email: true },
      }),
      prisma.classBatch.findMany({
        where: { id: { in: batchIds }, tenantId },
        select: { id: true, name: true, deliveryMode: true },
      }),
      prisma.branch.findMany({
        where: { id: { in: branchIds }, tenantId },
        select: { id: true, name: true },
      }),
      pkgIds.length
        ? prisma.batchPricingPackage.findMany({
            where: { id: { in: pkgIds }, tenantId },
            select: { id: true, name: true, durationDays: true },
          })
        : Promise.resolve([]),
      payIds.length
        ? prisma.paymentTransaction.findMany({ where: { id: { in: payIds }, tenantId } })
        : Promise.resolve([]),
      enrollIds.length
        ? prisma.batchEnrollment.findMany({
            where: { id: { in: enrollIds }, tenantId },
            select: { id: true, status: true },
          })
        : Promise.resolve([]),
    ]);

    const studentMap = new Map(students.map((x) => [x.id, x]));
    const batchMap = new Map(batches.map((x) => [x.id, x]));
    const branchMap = new Map(branches.map((x) => [x.id, x]));
    const pkgMap = new Map(pkgs.map((x) => [x.id, x]));
    const payMap = new Map(payments.map((x) => [x.id, x]));
    const enrollMap = new Map(enrollments.map((x) => [x.id, x]));

    return regs.map((r) => {
      const p = r.paymentTransactionId ? payMap.get(r.paymentTransactionId) : undefined;
      const gwMeta = (p?.gatewayResponse as Record<string, any> | null) ?? {};
      const isSandbox = Boolean(gwMeta.sandbox);
      const refundable =
        Boolean(p) &&
        isSandbox &&
        (p!.status === PaymentStatus.COMPLETED || p!.status === PaymentStatus.PARTIALLY_REFUNDED) &&
        Number(p!.refundedAmount) < Number(p!.amount);
      return {
        id: r.id,
        registrationReference: r.registrationReference,
        registrationStatus: r.registrationStatus as OwnerRegistrationSummary['registrationStatus'],
        paymentRequired: r.paymentRequired,
        requiresApproval: r.requiresApproval,
        paymentChoice: paymentChoiceOf(r.paymentRequired, p?.gatewayResponse ?? null),
        expectedAmount: Number(r.expectedAmount),
        currency: r.currency,
        notes: r.notes,
        ownerReviewNote: r.ownerReviewNote,
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
        enrolledAt: r.enrolledAt ? r.enrolledAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
        student: studentMap.get(r.studentId) ?? {
          id: r.studentId,
          fullName: 'Unknown',
          mobilePhone: '',
          email: null,
        },
        batch: {
          id: r.batchId,
          name: batchMap.get(r.batchId)?.name ?? 'Batch',
          deliveryMode: batchMap.get(r.batchId)?.deliveryMode ?? 'OFFLINE',
          branchName: branchMap.get(r.branchId)?.name ?? 'Branch',
        },
        package: r.pricingPackageId ? pkgMap.get(r.pricingPackageId) ?? null : null,
        payment: p
          ? {
              id: p.id,
              status: p.status,
              amount: Number(p.amount),
              refundedAmount: Number(p.refundedAmount),
              currency: p.currency,
              receiptNumber: p.receiptNumber,
              gatewayOrderId: p.gatewayOrderId,
              gatewayPaymentId: p.gatewayPaymentId,
              gatewayProvider: p.gatewayProvider ?? (isSandbox ? 'SANDBOX' : null),
              reconciliationStatus: p.reconciliationStatus,
              paidAt: p.paidAt ? p.paidAt.toISOString() : null,
              isSandbox,
              refundSupported: refundable,
            }
          : null,
        enrollment: r.batchEnrollmentId ? enrollMap.get(r.batchEnrollmentId) ?? null : null,
      };
    });
  }

  async reviewOwnerRegistration(
    tenantId: string,
    registrationId: string,
    actorUserId: string,
    decision: 'APPROVE' | 'REJECT',
    reviewNote?: string,
    offlinePayment?: { paymentMode?: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'; utrReference?: string }
  ) {
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: { id: registrationId, tenantId },
    });
    if (!reg) throw new NotFoundException('Registration not found.');

    if (reg.registrationStatus !== PublicRegistrationStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Only registrations awaiting approval can be reviewed (current: ${reg.registrationStatus}).`
      );
    }

    const org = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const today = localDay(new Date(), org?.timezone || 'Asia/Kolkata');

    const updated = await prisma.$transaction(async (tx) => {
      if (decision === 'REJECT') {
        // A pay-at-studio payment that never happened is closed; a paid online one stays for refund.
        if (reg.paymentTransactionId) {
          await tx.paymentTransaction.updateMany({
            where: { id: reg.paymentTransactionId, status: PaymentStatus.PENDING },
            data: { status: PaymentStatus.FAILED, notes: `Registration ${reg.registrationReference} rejected by studio` },
          });
        }
        return tx.publicBatchRegistration.update({
          where: { id: reg.id },
          data: {
            registrationStatus: PublicRegistrationStatus.REJECTED,
            ownerReviewNote: reviewNote?.trim() || null,
            reviewedByUserId: actorUserId,
            reviewedAt: new Date(),
          },
        });
      }

      // APPROVE — verify payment if required & enforce capacity
      if (reg.paymentRequired) {
        const pay = reg.paymentTransactionId
          ? await tx.paymentTransaction.findUnique({ where: { id: reg.paymentTransactionId } })
          : null;
        if (!pay) throw new BadRequestException('Payment record not found for this registration.');
        if (pay.status === PaymentStatus.PENDING && paymentChoiceOf(true, pay.gatewayResponse) === 'OFFLINE') {
          // Owner confirms the student paid at the studio.
          if (!offlinePayment?.paymentMode) {
            throw new BadRequestException('Choose how the student paid (cash, UPI, card or bank transfer) to confirm.');
          }
          await tx.paymentTransaction.update({
            where: { id: pay.id },
            data: {
              status: PaymentStatus.COMPLETED,
              paymentMode: offlinePayment.paymentMode as PaymentMode,
              utrReference: offlinePayment.utrReference?.trim() || null,
              receiptNumber: pay.receiptNumber ?? generateReference('RCPT'),
              paidAt: new Date(),
              recordedByUserId: actorUserId,
              reconciliationStatus: ReconciliationStatus.MANUALLY_RECONCILED,
            },
          });
        } else if (pay.status !== PaymentStatus.COMPLETED) {
          throw new BadRequestException('The online payment for this registration is not complete yet.');
        }
      }

      const batch = await tx.classBatch.findUnique({
        where: { id: reg.batchId },
        select: { capacity: true },
      });
      const activeCount = await tx.batchEnrollment.count({
        where: { tenantId, batchId: reg.batchId, status: BatchEnrollmentStatus.ACTIVE },
      });
      if (batch?.capacity !== null && batch?.capacity !== undefined && activeCount >= batch.capacity) {
        throw new ConflictException('Batch capacity is full. Cannot approve enrollment.');
      }

      const existingEnroll = await tx.batchEnrollment.findFirst({
        where: {
          tenantId,
          batchId: reg.batchId,
          studentId: reg.studentId,
          status: BatchEnrollmentStatus.ACTIVE,
        },
        select: { id: true },
      });

      const enrollment =
        existingEnroll ??
        (await tx.batchEnrollment.create({
          data: {
            tenantId,
            branchId: reg.branchId,
            batchId: reg.batchId,
            studentId: reg.studentId,
            pricingPackageId: reg.pricingPackageId,
            status: BatchEnrollmentStatus.ACTIVE,
            startDate: new Date(`${today}T00:00:00.000Z`),
            createdByUserId: actorUserId,
            notes: `Approved by Owner (${reg.registrationReference})`,
          },
          select: { id: true },
        }));

      // Count the payment as the student's first fee period, so the batch's Fees tab shows it as paid.
      if (reg.paymentTransactionId) {
        const [pkg, batchInfo] = await Promise.all([
          reg.pricingPackageId
            ? tx.batchPricingPackage.findUnique({ where: { id: reg.pricingPackageId }, select: { durationDays: true } })
            : Promise.resolve(null),
          tx.classBatch.findUnique({ where: { id: reg.batchId }, select: { endDate: true } }),
        ]);
        const period = pkg
          ? nextPeriod({ paidUntil: null, enrollmentStart: today, today, durationDays: pkg.durationDays, batchEndDate: storedDay(batchInfo?.endDate) })
          : null;
        await tx.paymentTransaction.updateMany({
          where: { id: reg.paymentTransactionId, status: PaymentStatus.COMPLETED },
          data: {
            batchEnrollmentId: enrollment.id,
            ...(period
              ? { periodStart: new Date(`${period.periodStart}T00:00:00Z`), periodEnd: new Date(`${period.periodEnd}T00:00:00Z`) }
              : {}),
          },
        });
      }

      return tx.publicBatchRegistration.update({
        where: { id: reg.id },
        data: {
          registrationStatus: PublicRegistrationStatus.APPROVED_ENROLLED,
          batchEnrollmentId: enrollment.id,
          ownerReviewNote: reviewNote?.trim() || null,
          reviewedByUserId: actorUserId,
          reviewedAt: new Date(),
          enrolledAt: new Date(),
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId: reg.branchId,
      userId: actorUserId,
      action: decision === 'APPROVE' ? 'PUBLIC_REGISTRATION_APPROVED' : 'PUBLIC_REGISTRATION_REJECTED',
      resourceType: 'PublicBatchRegistration',
      resourceId: reg.id,
      details: { decision, note: reviewNote || null },
    });

    return updated;
  }

  async refundOwnerRegistration(
    tenantId: string,
    registrationId: string,
    actorUserId: string,
    reason: string,
    requestedAmount?: number
  ) {
    const reg = await prisma.publicBatchRegistration.findFirst({
      where: { id: registrationId, tenantId },
    });
    if (!reg || !reg.paymentTransactionId) {
      throw new NotFoundException('No payment record found for this registration.');
    }

    const payment = await prisma.paymentTransaction.findFirst({
      where: { id: reg.paymentTransactionId, tenantId },
    });
    if (!payment) throw new NotFoundException('Payment transaction not found.');

    const gwMeta = (payment.gatewayResponse as Record<string, any> | null) ?? {};
    if (!gwMeta.sandbox) {
      throw new BadRequestException(
        'Refunds for this payment gateway are not available in the current environment.'
      );
    }

    const total = Number(payment.amount);
    const alreadyRefunded = Number(payment.refundedAmount);
    const remaining = Number((total - alreadyRefunded).toFixed(2));
    if (remaining <= 0) {
      throw new BadRequestException('This payment has already been fully refunded.');
    }

    const amountToRefund = requestedAmount !== undefined ? Number(requestedAmount) : remaining;
    if (amountToRefund <= 0 || amountToRefund > remaining) {
      throw new BadRequestException(`Refund amount must be between 0.01 and ${remaining}.`);
    }

    const nextRefunded = Number((alreadyRefunded + amountToRefund).toFixed(2));
    const isFull = nextRefunded >= total;

    const refund = await prisma.$transaction(async (tx) => {
      const rec = await tx.refundRecord.create({
        data: {
          tenantId,
          paymentTransactionId: payment.id,
          studentId: reg.studentId,
          refundNumber: generateReference('RFND'),
          amount: amountToRefund,
          currency: payment.currency,
          reason: reason.trim(),
          refundMode: PaymentMode.ONLINE,
          status: RefundStatus.COMPLETED,
          utrReference: `sandbox_rfnd_${generateReference('RF')}`,
          processedByUserId: actorUserId,
        },
      });
      await tx.paymentTransaction.update({
        where: { id: payment.id },
        data: {
          refundedAmount: nextRefunded,
          status: isFull ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
        },
      });
      return rec;
    });

    await this.audit.log({
      tenantId,
      branchId: reg.branchId,
      userId: actorUserId,
      action: 'PUBLIC_REGISTRATION_SANDBOX_REFUNDED',
      resourceType: 'RefundRecord',
      resourceId: refund.id,
      details: { registrationId: reg.id, amountToRefund, isFull, sandbox: true },
    });

    return {
      refundId: refund.id,
      amount: amountToRefund,
      totalRefunded: nextRefunded,
      status: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      sandbox: true,
    };
  }
}
