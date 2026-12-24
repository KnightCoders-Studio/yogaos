// The studio services Leo works through. Using the same services as the pages keeps permissions, branch rules,
// amounts and audit logs identical to what the user sees on screen.
import { Injectable } from '@nestjs/common';
import { LeadsService } from '../leads/leads.service.js';
import { BatchEnrollmentsService } from '../classes/batch-enrollments.service.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { SessionAttendanceService } from '../classes/session-attendance.service.js';
import { CoursePurchaseService } from '../institute/course-purchase.service.js';
import { CourseSyllabusService } from '../institute/course-syllabus.service.js';
import { InstituteService } from '../institute/institute.service.js';
import { ShopService } from '../institute/shop.service.js';
import { FinanceService } from '../finance/finance.service.js';
import { PayrollService } from '../payroll/payroll.service.js';
import { RemindersService } from '../reminders/reminders.service.js';
import { ChatsService } from '../chats/chats.service.js';
import { WebsiteService } from '../website/website.service.js';
import { PublicRegistrationService } from '../website/public-registration.service.js';

@Injectable()
export class LeoServices {
  constructor(
    readonly leads: LeadsService,
    readonly enrollments: BatchEnrollmentsService,
    readonly attendance: SessionAttendanceService,
    readonly fees: BatchFeesService,
    readonly purchases: CoursePurchaseService,
    readonly syllabus: CourseSyllabusService,
    readonly institute: InstituteService,
    readonly shop: ShopService,
    readonly finance: FinanceService,
    readonly payroll: PayrollService,
    readonly reminders: RemindersService,
    readonly registrations: PublicRegistrationService,
    readonly chats: ChatsService,
    readonly website: WebsiteService
  ) {}
}
