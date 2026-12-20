import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { prisma, InvoiceStatus, type Prisma } from "@yogaos/database";
import {
  CreateInvoiceRequest,
  TaxInvoiceDetails,
  InvoiceListQuery,
} from "@yogaos/contracts";
import {ownedPlanWhere,unsettledPlanWhere} from '../student-plans/purchase-policy.js';
import { TaxCalculator } from "./tax-calculator.js";
import { NumberingService } from "./numbering.service.js";
import { TaxSettingsService } from "./tax-settings.service.js";
import { AuditService } from "../../common/services/audit.service.js";
import { createInvoicePdf } from './invoice-pdf.js';
import {
  BranchScopeContext,
  assertBranchAllowed,
  applyBranchFilter,
} from "../../common/utils/branch-scope.util.js";

@Injectable()
export class InvoicesService {
  constructor(
    private readonly numberingService: NumberingService,
    private readonly taxSettingsService: TaxSettingsService,
    private readonly audit: AuditService,
  ) {}

  async createInvoice(
    tenantId: string,
    data: CreateInvoiceRequest,
    userId: string,
    branchScope?: BranchScopeContext,
    academyCourseApplicationId?: string,
    eventProgramId?: string,
    trainingCourseId?: string,
  ): Promise<TaxInvoiceDetails> {
    const student = await prisma.student.findFirst({
      where: { id: data.studentId, tenantId, deletedAt: null },
      include: { homeBranch: true },
    });

    if (!student) {
      throw new NotFoundException(
        `Student with ID ${data.studentId} not found`,
      );
    }

    let branch = null;
    if (data.branchId) {
      branch = await prisma.branch.findFirst({
        where: { id: data.branchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException(
          `Branch with ID ${data.branchId} not found`,
        );
      }
    } else if (student.homeBranch) {
      branch = student.homeBranch;
    }

    assertBranchAllowed(student.homeBranchId, branchScope);
    assertBranchAllowed(branch?.id || null, branchScope);

    if (data.studentMembershipId) {
      const membership = await prisma.studentMembership.findFirst({
        where: {
          id: data.studentMembershipId,
          tenantId,
          studentId: student.id,
          deletedAt: null,
        },
      });
      if (!membership) {
        throw new NotFoundException(
          `Student membership with ID ${data.studentMembershipId} not found`,
        );
      }
    }

    const membershipTerms = async (db: Prisma.TransactionClient) => {
      if (!data.membershipPlanId) return undefined;
      const plan = await db.membershipPlan.findFirst({
        where: {
          id: data.membershipPlanId,
          tenantId,
          isActive: true,
          deletedAt: null,
        },
      });
      if (!plan) throw new BadRequestException("Membership plan unavailable");
      if (plan.planType !== "COURSE_PACKAGE" && plan.planType !== "TIME_UNLIMITED") throw new BadRequestException("Legacy class-credit plans are no longer sold. Choose a time-based membership.");
      if (
        plan.homeBranchId &&
        !plan.isMultiBranchValid &&
        plan.homeBranchId !== student.homeBranchId
      )
        throw new BadRequestException("Membership plan branch mismatch");
      if (data.studentMembershipId)
        throw new BadRequestException(
          "Use a new plan invoice or an existing membership invoice, not both",
        );
      const quoted = data.lineItems.reduce((total, line) => total + (line.quantity ?? 1) * line.unitPrice, 0);
      if (Math.abs(quoted - Number(plan.price)) > 0.001)
        throw new BadRequestException(
          "Plan invoice price must match configured plan",
        );
      return {
        name: plan.name,
        planType: plan.planType,
        validityDays: plan.validityDays,
        price: plan.price.toString(),
        batchId: plan.batchId,
        autoEnrollClasses: plan.autoEnrollClasses,
        isMultiBranchValid: plan.isMultiBranchValid,
        homeBranchId: plan.homeBranchId ?? student.homeBranchId ?? null,
        creditCount: plan.creditCount,
        attendanceMode: plan.attendanceMode,
      };
    };
    const taxSettings = await this.taxSettingsService.getTaxSettings(tenantId);

    const supplierStateCode =
      branch?.stateCode || taxSettings.supplierStateCode || "DL";
    const customerStateCode = (
      data.customerStateCode ||
      student.billingStateCode ||
      branch?.stateCode ||
      supplierStateCode
    ).toUpperCase();

    const calculation = TaxCalculator.calculate(data.lineItems, {
      isGstRegistered: taxSettings.isGstRegistered,
      supplierStateCode,
      customerStateCode,
      defaultTaxRate: taxSettings.defaultTaxRatePercent,
      defaultSacCode: taxSettings.defaultSacCode,
      overallDiscount: data.discountAmount,
    });

    const now = new Date();

    const invoice = await serializableTransaction(async (tx) => {
      const membershipTermsSnapshot = await membershipTerms(tx);
      if(eventProgramId){
        if(data.membershipPlanId||data.studentMembershipId||academyCourseApplicationId)throw new BadRequestException('Event invoice cannot be linked to a membership or course admission');
        const program=await tx.instituteProgram.findFirst({where:{tenantId,id:eventProgramId}});
        if(!program||program.status!=='OPEN'||program.endDate<now.toISOString().slice(0,10)||program.feeMinor<=0)throw new BadRequestException('Paid event is unavailable');
        if(data.lineItems.length!==1||data.lineItems[0]?.quantity!==1||Math.round(data.lineItems[0]!.unitPrice*100)!==program.feeMinor||data.discountAmount!==0)throw new BadRequestException('Event invoice amount must match the program fee');
        if(await tx.taxInvoice.findFirst({where:{tenantId,studentId:student.id,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['programId'],equals:eventProgramId}}}}}))throw new BadRequestException('Event invoice already exists for this participant. Use the existing invoice.');
      }
      if(trainingCourseId){
        if(data.membershipPlanId||data.studentMembershipId||academyCourseApplicationId||eventProgramId)throw new BadRequestException('Training invoice cannot be linked to a membership, event or course application');
        const course=await tx.instituteCourse.findFirst({where:{tenantId,id:trainingCourseId}});
        if(!course||course.status!=='OPEN'||course.feeMinor<=0)throw new BadRequestException('Paid training course is unavailable');
        if(data.lineItems.length!==1||data.lineItems[0]?.quantity!==1||Math.round(data.lineItems[0]!.unitPrice*100)!==course.feeMinor||data.discountAmount!==0)throw new BadRequestException('Training invoice amount must match the course fee');
        if(await tx.taxInvoice.findFirst({where:{tenantId,studentId:student.id,status:{notIn:['VOID','CREDITED']},lineItems:{some:{metadata:{path:['courseId'],equals:trainingCourseId}}}}}))throw new BadRequestException('Training invoice already exists for this student. Use the existing invoice.');
      }
      if(data.membershipPlanId){
        const scope={tenantId,studentId:student.id,membershipPlanId:data.membershipPlanId};
        if(await tx.studentMembership.findFirst({where:{...scope,...ownedPlanWhere(now)}}))throw new BadRequestException('This package is already owned. Renew after expiry.');
        if(await tx.taxInvoice.findFirst({where:{AND:[scope,unsettledPlanWhere()]}}))throw new BadRequestException('An invoice already exists for this package. Use the existing invoice or contact the studio.');
      }
      if (academyCourseApplicationId) {
        const admission = await tx.courseApplication.findFirst({
          where: { id: academyCourseApplicationId, tenantId, studentId: student.id, status: 'APPROVED' },
          select: { id: true },
        });
        if (!admission) throw new BadRequestException('Admission changed. Refresh and review the application.');
      }
      const { invoiceNumber, fiscalYear, sequenceNumber } =
        await this.numberingService.getNextInvoiceNumber(tx, tenantId, now);

      const created = await tx.taxInvoice.create({
        data: {
          tenantId,
          branchId: branch?.id || null,
          studentId: student.id,
          studentMembershipId: data.studentMembershipId || null,
          membershipPlanId: data.membershipPlanId || null,
          membershipTermsSnapshot,
          academyCourseApplicationId,
          invoiceNumber,
          fiscalYear,
          sequenceNumber,
          status: InvoiceStatus.ISSUED,
          issueDate: now,
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
          currency: "INR",
          subtotal: calculation.subtotal,
          discountAmount: calculation.discountAmount,
          taxableAmount: calculation.taxableAmount,
          cgstAmount: calculation.cgstAmount,
          sgstAmount: calculation.sgstAmount,
          igstAmount: calculation.igstAmount,
          totalTax: calculation.totalTax,
          totalAmount: calculation.totalAmount,
          amountPaid: 0.0,
          balanceDue: calculation.totalAmount,
          supplierGstin: taxSettings.gstin || null,
          supplierLegalName: taxSettings.legalEntityName || "Yoga Studio",
          supplierStateCode,
          supplierAddress: (taxSettings.billingAddress as any) ?? undefined,
          customerName: student.fullName,
          customerPhone: student.mobilePhone || null,
          customerEmail: student.email || null,
          customerGstin: data.customerGstin || null,
          customerStateCode,
          customerAddress: (student.billingAddress as any) ?? undefined,
          notes: data.notes || null,
          lineItems: {
            create: calculation.lineItems.map((item) => ({
              tenantId,
              description: item.description,
              sacCode: item.sacCode,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: item.discountAmount,
              taxableAmount: item.taxableAmount,
              taxRatePercent: item.taxRatePercent,
              cgstAmount: item.cgstAmount,
              sgstAmount: item.sgstAmount,
              igstAmount: item.igstAmount,
              totalAmount: item.totalAmount,
              ...(eventProgramId?{metadata:{kind:'INSTITUTE_PROGRAM',programId:eventProgramId}}:trainingCourseId?{metadata:{kind:'INSTITUTE_TRAINING',courseId:trainingCourseId}}:{}),
            })),
          },
        },
        include: {
          lineItems: true,
          branch: { select: { name: true } },
          student: {
            select: { fullName: true, mobilePhone: true, email: true },
          },
        },
      });

      return created;
    });

    await this.audit.log({
      tenantId,
      branchId: invoice.branchId ?? undefined,
      userId,
      action: "INVOICE_ISSUED",
      resourceType: "TaxInvoice",
      resourceId: invoice.id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        studentId: student.id,
        totalAmount: Number(invoice.totalAmount),
        taxableAmount: Number(invoice.taxableAmount),
        totalTax: Number(invoice.totalTax),
        isInterState: calculation.isInterState,
      },
    });

    return this.mapToDto(invoice);
  }

  async getInvoices(
    tenantId: string,
    query: InvoiceListQuery = {},
    branchScope?: BranchScopeContext,
  ): Promise<TaxInvoiceDetails[]> {
    const where: any = {
      tenantId,
      ...applyBranchFilter("branchId", query.branchId, branchScope),
    };

    if (query.studentId) {
      where.studentId = query.studentId;
    }

    if (query.outstanding === 'true') {
      where.status = { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] };
      where.balanceDue = { gt: 0 };
    } else if (query.status) {
      where.status = query.status;
    }

    if (query.startDate) {
      where.issueDate = { ...where.issueDate, gte: new Date(query.startDate) };
    }

    if (query.endDate) {
      where.issueDate = { ...where.issueDate, lte: new Date(query.endDate) };
    }

    if (query.search) {
      where.OR = [
        { invoiceNumber: { contains: query.search, mode: "insensitive" } },
        { customerName: { contains: query.search, mode: "insensitive" } },
        { customerPhone: { contains: query.search } },
      ];
    }

    const page = query.page || 1;
    const limit = query.limit || 50;

    const invoices = await prisma.taxInvoice.findMany({
      where,
      include: {
        lineItems: true,
        branch: { select: { name: true } },
        student: { select: { fullName: true, mobilePhone: true, email: true } },
      },
      orderBy: [{ issueDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    });

    return invoices.map((inv) => this.mapToDto(inv));
  }

  async getInvoice(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext,
  ): Promise<TaxInvoiceDetails> {
    const invoice = await prisma.taxInvoice.findFirst({
      where: { id, tenantId },
      include: {
        academyCourseApplication: { select: {
          id: true, status: true, offering: { select: { course: { select: { kind: true } } } },
        } },
        lineItems: true,
        branch: { select: { name: true } },
        student: { select: { fullName: true, mobilePhone: true, email: true } },
      },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with ID ${id} not found`);
    }

    assertBranchAllowed(invoice.branchId, branchScope);

    return this.mapToDto(invoice);
  }

  async getInvoicePdf(tenantId: string, id: string, branchScope?: BranchScopeContext) {
    const invoice = await this.getInvoice(tenantId, id, branchScope);
    const payments = await prisma.paymentTransaction.findMany({
      where: { tenantId, invoiceId: id, status: 'COMPLETED' },
      select: { receiptNumber: true, paidAt: true, amount: true, paymentMode: true, utrReference: true },
      orderBy: { paidAt: 'asc' },
    });
    return { invoice, pdf: await createInvoicePdf(invoice, payments) };
  }

  async voidInvoice(
    tenantId: string,
    id: string,
    reason: string,
    userId: string,
    branchScope?: BranchScopeContext,
  ): Promise<TaxInvoiceDetails> {
    const existing = await prisma.taxInvoice.findFirst({
      where: { id, tenantId },
      include: {
        lineItems: true,
        branch: { select: { name: true } },
        student: { select: { fullName: true, mobilePhone: true, email: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException(`Invoice with ID ${id} not found`);
    }

    assertBranchAllowed(existing.branchId, branchScope);

    if (existing.razorpayKeyId) throw new BadRequestException("Razorpay checkout requires reconciliation before voiding");
    if (existing.status === InvoiceStatus.VOID) {
      return this.mapToDto(existing);
    }

    if (Number(existing.amountPaid) > 0) {
      throw new BadRequestException(
        "Cannot void an invoice with recorded payments. Issue a refund or credit note instead.",
      );
    }

    const updated = await prisma.taxInvoice.update({
      where: { id, razorpayKeyId:null, amountPaid:existing.amountPaid, status:existing.status },
      data: {
        status: InvoiceStatus.VOID,
        notes: existing.notes
          ? `${existing.notes}\n[VOID]: ${reason}`
          : `[VOID]: ${reason}`,
      },
      include: {
        lineItems: true,
        branch: { select: { name: true } },
        student: { select: { fullName: true, mobilePhone: true, email: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId: existing.branchId ?? undefined,
      userId,
      action: "INVOICE_VOIDED",
      resourceType: "TaxInvoice",
      resourceId: id,
      details: {
        invoiceNumber: existing.invoiceNumber,
        reason,
      },
    });

    return this.mapToDto(updated);
  }

  private mapToDto(inv: any): TaxInvoiceDetails {
    return {
      id: inv.id,
      tenantId: inv.tenantId,
      branchId: inv.branchId,
      branchName: inv.branch?.name || null,
      studentId: inv.studentId,
      studentName: inv.student?.fullName || inv.customerName,
      studentPhone: inv.student?.mobilePhone || inv.customerPhone,
      studentEmail: inv.student?.email || inv.customerEmail,
      studentMembershipId: inv.studentMembershipId,
      membershipPlanId: inv.membershipPlanId ?? null,
      gatewayReserved: !!inv.razorpayKeyId,
      admission: inv.academyCourseApplication ? {
        id: inv.academyCourseApplication.id,
        status: inv.academyCourseApplication.status,
        kind: inv.academyCourseApplication.offering.course.kind,
      } : null,
      invoiceNumber: inv.invoiceNumber,
      fiscalYear: inv.fiscalYear,
      sequenceNumber: inv.sequenceNumber,
      status: inv.status,
      issueDate: inv.issueDate.toISOString(),
      dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
      currency: inv.currency,
      subtotal: Number(inv.subtotal),
      discountAmount: Number(inv.discountAmount),
      taxableAmount: Number(inv.taxableAmount),
      cgstAmount: Number(inv.cgstAmount),
      sgstAmount: Number(inv.sgstAmount),
      igstAmount: Number(inv.igstAmount),
      totalTax: Number(inv.totalTax),
      totalAmount: Number(inv.totalAmount),
      amountPaid: Number(inv.amountPaid),
      balanceDue: Number(inv.balanceDue),
      supplierGstin: inv.supplierGstin,
      supplierLegalName: inv.supplierLegalName,
      supplierStateCode: inv.supplierStateCode,
      supplierAddress: inv.supplierAddress,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      customerEmail: inv.customerEmail,
      customerGstin: inv.customerGstin,
      customerStateCode: inv.customerStateCode,
      customerAddress: inv.customerAddress,
      notes: inv.notes,
      lineItems: (inv.lineItems || []).map((li: any) => ({
        id: li.id,
        invoiceId: li.invoiceId,
        description: li.description,
        sacCode: li.sacCode,
        quantity: li.quantity,
        unitPrice: Number(li.unitPrice),
        discountAmount: Number(li.discountAmount),
        taxableAmount: Number(li.taxableAmount),
        taxRatePercent: Number(li.taxRatePercent),
        cgstAmount: Number(li.cgstAmount),
        sgstAmount: Number(li.sgstAmount),
        igstAmount: Number(li.igstAmount),
        totalAmount: Number(li.totalAmount),
      })),
      createdAt: inv.createdAt.toISOString(),
      updatedAt: inv.updatedAt.toISOString(),
    };
  }
}
