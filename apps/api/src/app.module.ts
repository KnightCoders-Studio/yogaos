import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';
import { MembershipsModule } from './modules/memberships/memberships.module.js';
import { BranchesModule } from './modules/branches/branches.module.js';
import { StudentsModule } from './modules/students/students.module.js';
import { FollowUpsModule } from './modules/follow-ups/follow-ups.module.js';
import { LeadsModule } from './modules/leads/leads.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { ClassesModule } from './modules/classes/classes.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { SequencesModule } from './modules/sequences/sequences.module.js';
import { ConductorModule } from './modules/conductor/conductor.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { PayrollModule } from './modules/payroll/payroll.module.js';

import { InstituteModule } from './modules/institute/institute.module.js';
import { ElementTemplatesModule } from './modules/element-templates/element-templates.module.js';
import { PracticeActivitiesModule } from './modules/practice-activities/practice-activities.module.js';
import { WebsiteModule } from './modules/website/website.module.js';
import { EngagementModule } from './modules/engagement/engagement.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { APP_GUARD } from '@nestjs/core';
import { OwnerViewGuard } from './common/guards/owner-view.guard.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ChatsModule } from './modules/chats/chats.module.js';
import { TeacherAttendanceModule } from './modules/teacher-attendance/teacher-attendance.module.js';
import { FaceAttendanceModule } from './modules/face-attendance/face-attendance.module.js';
import { RemindersModule } from './modules/reminders/reminders.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';

@Module({
  imports: [
    HealthModule,
    AuthModule,
    OrganizationsModule,
    MembershipsModule,
    BranchesModule,
    StudentsModule,
    LeadsModule,
    FollowUpsModule,
    AssistantModule,
    ClassesModule,
    BookingsModule,
    BillingModule,
    MediaModule,
    SequencesModule,
    ConductorModule,
    DashboardModule,
    PayrollModule,
    InstituteModule,
    ElementTemplatesModule,
    PracticeActivitiesModule,
    WebsiteModule,
    EngagementModule,
    FinanceModule,
    ReportsModule,
    ChatsModule,
    RemindersModule,
    NotificationsModule,
    FaceAttendanceModule,
    TeacherAttendanceModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: OwnerViewGuard }],
})
export class AppModule {}
