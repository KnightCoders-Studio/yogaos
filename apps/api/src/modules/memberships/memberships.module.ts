import { Module } from '@nestjs/common';
import { MembershipsController } from './memberships.controller.js';
import { MembershipsService } from './memberships.service.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [MembershipsController, RolesController],
  providers: [MembershipsService, RolesService],
  exports: [MembershipsService, RolesService],
})
export class MembershipsModule {}
