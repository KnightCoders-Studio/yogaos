import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { LeoServices } from '../src/modules/assistant/services.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { PaymentsService } from '../src/modules/billing/payments.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { BatchEnrollmentsService } from '../src/modules/classes/batch-enrollments.service.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { FinanceService } from '../src/modules/finance/finance.service.js';
import { CoursePurchaseService } from '../src/modules/institute/course-purchase.service.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';
import { InstituteService } from '../src/modules/institute/institute.service.js';
import { ShopService } from '../src/modules/institute/shop.service.js';
import { LeadsService } from '../src/modules/leads/leads.service.js';
import { PayrollService } from '../src/modules/payroll/payroll.service.js';
import { RemindersService } from '../src/modules/reminders/reminders.service.js';
import { ChatsService } from '../src/modules/chats/chats.service.js';
import { WebsiteService } from '../src/modules/website/website.service.js';
import { PublicRegistrationService } from '../src/modules/website/public-registration.service.js';

/** The real services Leo works through, built without Nest. */
export function leoServices(): LeoServices {
  const audit = new AuditService(), crypto = new CryptoService(), numbering = new NumberingService();
  const invoices = new InvoicesService(numbering, new TaxSettingsService(audit), audit), fees = new BatchFeesService(audit);
  return new LeoServices(
    new LeadsService(audit),
    new BatchEnrollmentsService(audit),
    new SessionAttendanceService(new SessionsService(new ConflictValidationService(), audit), audit),
    fees,
    new CoursePurchaseService(crypto, invoices, numbering),
    new CourseSyllabusService(crypto),
    new InstituteService(crypto, invoices),
    new ShopService(crypto),
    new FinanceService(audit, fees),
    new PayrollService(audit, invoices, new PaymentsService(numbering, audit)),
    new RemindersService(),
    new PublicRegistrationService(audit),
    new ChatsService(crypto),
    new WebsiteService(audit)
  );
}
