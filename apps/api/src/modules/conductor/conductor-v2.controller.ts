import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import { AuthGuard } from "../../common/guards/auth.guard.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { RequireRoles } from "../../common/decorators/roles.decorator.js";
import {
  AuthenticatedUser,
  CurrentUser,
} from "../../common/decorators/current-user.decorator.js";
import { ConductorV2Service } from "./conductor-v2.service.js";
@Controller("conductor-v2")
@UseGuards(AuthGuard, RolesGuard)
export class ConductorV2Controller {
  constructor(private readonly s: ConductorV2Service) {}
  @Post("sessions") @RequireRoles("OWNER", "MANAGER", "INSTRUCTOR") create(
    @CurrentUser() u: AuthenticatedUser,
    @Body() b: any,
  ) {
    if (!u.activeTenantId)
      throw new BadRequestException("Organization context required");
    return this.s.create(
      u.activeTenantId,
      u.id,
      z.object({ sequenceVersionId: z.string().uuid() }).parse(b)
        .sequenceVersionId,
      u.activeRole === 'INSTRUCTOR',
    );
  }
  @Get("sessions/:id/display")
  @RequireRoles("OWNER", "MANAGER", "INSTRUCTOR", "RECEPTIONIST")
  display(@CurrentUser() u: AuthenticatedUser, @Param("id") id: string) {
    if (!u.activeTenantId)
      throw new BadRequestException("Organization context required");
    return this.s.get(u.activeTenantId, id, u.activeRole === 'INSTRUCTOR' ? u.id : undefined);
  }
  @Get("sessions/:id") @RequireRoles("OWNER", "MANAGER", "INSTRUCTOR") get(
    @CurrentUser() u: AuthenticatedUser,
    @Param("id") id: string,
  ) {
    if (!u.activeTenantId)
      throw new BadRequestException("Organization context required");
    return this.s.get(u.activeTenantId, id, u.activeRole === 'INSTRUCTOR' ? u.id : undefined);
  }
  @Patch("sessions/:id") @RequireRoles("OWNER", "MANAGER", "INSTRUCTOR") act(
    @CurrentUser() u: AuthenticatedUser,
    @Param("id") id: string,
    @Body() b: any,
  ) {
    if (!u.activeTenantId)
      throw new BadRequestException("Organization context required");
    return this.s.act(
      u.activeTenantId,
      id,
      z
        .object({
          action: z.enum([
            "START",
            "PAUSE",
            "RESUME",
            "SEEK",
            "COMPLETE",
            "NEXT_ACTIVITY",
            "PREVIOUS_ACTIVITY",
            "SKIP",
            "REPEAT_ACTIVITY",
            "RESTART_ACTIVITY",
            "EXTEND",
          ]),
          positionMs: z.number().int().min(0).optional(),
          deltaMs: z.number().int().optional(),
        })
        .parse(b),
      u.activeRole === 'INSTRUCTOR' ? u.id : undefined,
    );
  }
}
