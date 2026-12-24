import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../services/crypto.service.js';

/** The only changes an owner's view of a student may make: end itself, and get the link that opens chat files. */
const ALLOWED = /\/(public\/student-portal\/logout|chats\/ticket)$/;

/**
 * An owner who opens a student's dashboard sees everything the student sees but acts as nobody:
 * every request that would change something is refused here, for all current and future student routes.
 */
@Injectable()
export class OwnerViewGuard implements CanActivate {
  private readonly crypto = new CryptoService();

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<{ method: string; url?: string; headers: Record<string, string | undefined> }>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    const token = req.headers.authorization?.match(/^Bearer\s+(st_\S+)\s*$/i)?.[1];
    if (!token || ALLOWED.test((req.url ?? '').split('?')[0]!)) return true;
    const session = await prisma.studentPortalSession.findUnique({ where: { tokenHash: this.crypto.hashToken(token) }, select: { viewerSessionId: true } });
    if (session?.viewerSessionId) throw new ForbiddenException('You are viewing this dashboard as the studio owner. Only the student can do this from their own login.');
    return true;
  }
}
