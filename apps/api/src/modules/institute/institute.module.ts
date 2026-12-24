import { Module } from '@nestjs/common';
import { InstituteController, InstitutePublicController } from './institute.controller.js';
import { InstituteService } from './institute.service.js';
import {BillingModule} from '../billing/billing.module.js';
import {AdmissionsService} from './admissions.service.js';
import {CoursePurchaseService} from './course-purchase.service.js';
import {CourseSyllabusService} from './course-syllabus.service.js';
import {ShopService} from './shop.service.js';
import {ShopController,StudentShopController} from './shop.controller.js';
import {CourseSyllabusController,TraineePlanController} from './course-syllabus.controller.js';
import {AdmissionsPublicController,AdmissionsApplicantController,AdmissionsManagementController} from './admissions.controller.js';
@Module({imports:[BillingModule],controllers:[ShopController,StudentShopController,CourseSyllabusController,TraineePlanController,InstituteController,InstitutePublicController,AdmissionsPublicController,AdmissionsApplicantController,AdmissionsManagementController],providers:[InstituteService,AdmissionsService,CoursePurchaseService,CourseSyllabusService,ShopService],exports:[CourseSyllabusService,CoursePurchaseService,InstituteService,ShopService]})
export class InstituteModule{}
