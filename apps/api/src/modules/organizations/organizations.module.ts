import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller.js';
import { PublicStudioController } from './public-studio.controller.js';
import { OrganizationsService } from './organizations.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [OrganizationsController, PublicStudioController],
  providers: [OrganizationsService],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
