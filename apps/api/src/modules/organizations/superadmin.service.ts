import { randomInt } from 'crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma, Prisma } from '@yogaos/database';
import type { CreateStudioRequest, StudioLogin, StudioSummary } from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { DEFAULT_INVENTORY_CATEGORIES } from '../institute/inventory-category-defaults.js';

type Actor = { userId: string; ip?: string; userAgent?: string };

/** Suspended studios keep their data; only a real deletion hides them from the superadmin. */
const LISTED = { OR: [{ deletedAt: null }, { suspendedAt: { not: null } }] } satisfies Prisma.OrganizationWhereInput;

/** Twelve letters and digits that are not mixed up when read aloud (no 0/o, 1/l/i). */
export function generatePassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz', digits = '23456789', all = letters + digits;
  for (;;) {
    const text = Array.from({ length: 12 }, () => all[randomInt(all.length)]).join('');
    if (/[a-z]/.test(text) && /[0-9]/.test(text)) return text.match(/.{4}/g)!.join('-');
  }
}

/** Sets a new password and signs the account out everywhere. */
export async function setPassword(tx: Prisma.TransactionClient, userId: string, secretHash: string) {
  const now = new Date();
  const changed = await tx.userCredential.updateMany({ where: { userId, type: 'PASSWORD' }, data: { secretHash } });
  if (!changed.count) await tx.userCredential.create({ data: { userId, type: 'PASSWORD', secretHash } });
  await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
  await tx.studentPortalSession.updateMany({ where: { student: { academyUserId: userId }, revokedAt: null }, data: { revokedAt: now } });
  await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
}

/** The person who runs YogaOS: opens studios, suspends them and hands the owner a login. */
@Injectable()
export class SuperadminService {
  constructor(private readonly crypto: CryptoService, private readonly audit: AuditService) {}

  async listStudios(): Promise<StudioSummary[]> {
    const rows = await prisma.organization.findMany({
      where: LISTED,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, name: true, slug: true, createdAt: true, suspendedAt: true,
        members: {
          where: { role: 'OWNER', status: 'ACTIVE', user: { deletedAt: null } },
          orderBy: { createdAt: 'asc' },
          select: { user: { select: { id: true, fullName: true, email: true } } },
        },
        _count: { select: { students: { where: { deletedAt: null } } } },
      },
    });
    return rows.map((o) => ({
      id: o.id, name: o.name, slug: o.slug,
      createdAt: o.createdAt.toISOString(),
      suspended: !!o.suspendedAt,
      students: o._count.students,
      owners: o.members.map((m) => m.user),
    }));
  }

  async createStudio(data: CreateStudioRequest, actor: Actor): Promise<StudioLogin> {
    // Without an email the ID is made up. ".local" can never be a real mailbox, so no stranger can receive a reset link.
    const loginId = data.ownerEmail || `owner@${data.slug}.local`;
    const password = generatePassword(), secretHash = await this.crypto.hashPassword(password);
    if (await prisma.organization.findUnique({ where: { slug: data.slug }, select: { id: true } }))
      throw new ConflictException(`The web address "${data.slug}" is already used by another studio`);
    if (await prisma.user.findUnique({ where: { email: loginId }, select: { id: true } }))
      throw new ConflictException(`"${loginId}" already has an account. Use another email for this owner`);

    let studio: { id: string; name: string };
    try {
      studio = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({ data: { name: data.name, slug: data.slug } });
        await tx.instituteProductCategory.createMany({ data: DEFAULT_INVENTORY_CATEGORIES.map((c) => ({ tenantId: org.id, ...c })) });
        await tx.user.create({
          data: {
            email: loginId, fullName: data.ownerName,
            credentials: { create: { type: 'PASSWORD', secretHash } },
            memberships: { create: { tenantId: org.id, role: 'OWNER', status: 'ACTIVE' } },
          },
        });
        return org;
      });
    } catch (err) {
      // Two clicks at the same moment.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new ConflictException('This web address or email is already used');
      throw err;
    }
    await this.log('ORG_CREATE', studio.id, actor, { name: studio.name, slug: data.slug, owner: loginId });
    return { studioName: studio.name, loginId, password };
  }

  async setSuspended(id: string, suspended: boolean, actor: Actor): Promise<void> {
    const studio = await this.find(id);
    if (!!studio.suspendedAt === suspended) return;
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // deletedAt is what every sign-in, session, public page and reminder already checks, so it does the locking.
      await tx.organization.update({ where: { id }, data: suspended ? { suspendedAt: now, deletedAt: now } : { suspendedAt: null, deletedAt: null } });
      if (suspended) await tx.session.updateMany({ where: { activeTenantId: id, portal: 'MANAGEMENT', revokedAt: null, user: { isSuperAdmin: false } }, data: { revokedAt: now } });
    });
    await this.log(suspended ? 'ORG_SUSPEND' : 'ORG_RESTORE', id, actor, { name: studio.name });
  }

  async newOwnerPassword(id: string, ownerId: string, actor: Actor): Promise<StudioLogin> {
    const studio = await this.find(id);
    const owner = await prisma.organizationMember.findFirst({
      where: { tenantId: id, userId: ownerId, role: 'OWNER', status: 'ACTIVE', user: { deletedAt: null } },
      select: { user: { select: { email: true, isSuperAdmin: true } } },
    });
    if (!owner) throw new NotFoundException('This owner was not found in the studio');
    if (owner.user.isSuperAdmin) throw new BadRequestException('This is a superadmin account. Its password is changed on the server');
    const password = generatePassword(), secretHash = await this.crypto.hashPassword(password);
    await prisma.$transaction((tx) => setPassword(tx, ownerId, secretHash));
    await this.log('OWNER_PASSWORD_GENERATED', id, actor, { owner: owner.user.email });
    return { studioName: studio.name, loginId: owner.user.email, password };
  }

  private async find(id: string) {
    const studio = await prisma.organization.findFirst({ where: { id, ...LISTED }, select: { name: true, suspendedAt: true } });
    if (!studio) throw new NotFoundException('Studio not found');
    return studio;
  }

  private log(action: string, tenantId: string, actor: Actor, details: Record<string, string>) {
    return this.audit.log({ userId: actor.userId, tenantId, action, resourceType: 'Organization', resourceId: tenantId, ipAddress: actor.ip, userAgent: actor.userAgent, details });
  }
}
