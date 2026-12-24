import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { StudentsModule } from '../students/students.module.js';
import { WebsiteController } from './website.controller.js';
import { PublicWebsiteController } from './public-website.controller.js';
import { WebsiteService } from './website.service.js';
import { PublicRegistrationService } from './public-registration.service.js';
import { PublicRegistrationController } from './public-registration.controller.js';
import { OwnerRegistrationsController } from './owner-registrations.controller.js';

@Module({
  imports: [StudentsModule],
  controllers: [
    WebsiteController,
    PublicWebsiteController,
    PublicRegistrationController,
    OwnerRegistrationsController,
  ],
  providers: [WebsiteService, PublicRegistrationService, AuditService],
  exports: [WebsiteService, PublicRegistrationService],
})
export class WebsiteModule {}
