import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, HttpCode, Injectable, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { CreateStudioRequestSchema, SuspendStudioRequestSchema } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { SuperadminService } from './superadmin.service.js';

type Request = FastifyRequest & { user: AuthenticatedUser };

@Injectable()
export class SuperadminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!context.switchToHttp().getRequest<Request>().user?.isSuperAdmin) throw new ForbiddenException('Only the superadmin can manage studios');
    return true;
  }
}

const actor = (req: Request) => ({ userId: req.user.id, ip: req.ip, userAgent: req.headers['user-agent'] });
const ok = <T>(data: T) => ({ success: true, data, timestamp: new Date().toISOString() });

@Controller('superadmin/studios')
@UseGuards(AuthGuard, SuperadminGuard)
export class SuperadminController {
  constructor(private readonly studios: SuperadminService) {}

  @Get()
  async list() {
    return ok(await this.studios.listStudios());
  }

  @Post()
  async create(@Body() body: unknown, @Req() req: Request) {
    return ok(await this.studios.createStudio(CreateStudioRequestSchema.parse(body), actor(req)));
  }

  @Patch(':id')
  async suspend(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const { suspended } = SuspendStudioRequestSchema.parse(body);
    await this.studios.setSuspended(id, suspended, actor(req));
    return ok({ suspended });
  }

  @Post(':id/owners/:ownerId/password')
  @HttpCode(200)
  async password(@Param('id', ParseUUIDPipe) id: string, @Param('ownerId', ParseUUIDPipe) ownerId: string, @Req() req: Request) {
    return ok(await this.studios.newOwnerPassword(id, ownerId, actor(req)));
  }
}
