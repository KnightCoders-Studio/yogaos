import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller.js';
import { PublicStudioController } from './public-studio.controller.js';
import { OrganizationsService } from './organizations.service.js';
import { SuperadminController } from './superadmin.controller.js';
import { SuperadminService } from './superadmin.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [OrganizationsController, PublicStudioController, SuperadminController],
  providers: [OrganizationsService, SuperadminService],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
