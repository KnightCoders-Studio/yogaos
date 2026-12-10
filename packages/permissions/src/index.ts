export const UserRole = {
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  INSTRUCTOR: 'INSTRUCTOR',
  RECEPTIONIST: 'RECEPTIONIST',
  THERAPIST: 'THERAPIST',
  ACCOUNTANT: 'ACCOUNTANT',
} as const;

export type UserRoleType = (typeof UserRole)[keyof typeof UserRole];

export const StaffAssignableRoles: readonly UserRoleType[] = [
  UserRole.MANAGER,
  UserRole.INSTRUCTOR,
  UserRole.RECEPTIONIST,
  UserRole.THERAPIST,
  UserRole.ACCOUNTANT,
];

export const Permissions = {
  // Organization, Roles & Security
  ORG_MANAGE: 'org:manage',
  BRANCH_MANAGE: 'branch:manage',
  ROLES_MANAGE: 'roles:manage',
  SECURITY_MFA_POLICY_MANAGE: 'security:mfa_policy_manage',
  AUDIT_VIEW: 'audit:view',

  // Staff
  STAFF_INVITE: 'staff:invite',
  STAFF_VIEW: 'staff:view',

  // Students & CRM
  STUDENT_CREATE: 'student:create',
  STUDENT_EDIT_PROFILE: 'student:edit_profile',
  STUDENT_VIEW_BILLING_ONLY: 'student:view_billing_only',
  STUDENT_HEALTH_VIEW: 'student:health_view',

  // Therapy Continuity & Clinical Notes
  THERAPY_ASSIGNMENT_MANAGE: 'therapy:assignment_manage',
  THERAPY_CASE_READ_ASSIGNED: 'therapy:case_read_assigned',
  THERAPY_CASE_WRITE_ASSIGNED: 'therapy:case_write_assigned',
  THERAPY_CASE_READ_ALL_OWNER: 'therapy:case_read_all_owner',

  // Classes & Scheduling
  CLASSES_MANAGE_TYPES: 'classes:manage_types',
  SCHEDULE_CREATE: 'schedule:create',
  SCHEDULE_SUBSTITUTE: 'schedule:substitute',

  // Bookings & Attendance
  BOOKING_CREATE: 'booking:create',
  ATTENDANCE_CHECK_IN: 'attendance:check_in',

  // Memberships & Passes
  MEMBERSHIP_CREATE_PLAN: 'membership:create_plan',
  MEMBERSHIP_ASSIGN: 'membership:assign',
  MEMBERSHIP_FREEZE: 'membership:freeze',

  // Billing, Invoicing & Payroll
  BILLING_RECORD_PAYMENT: 'billing:record_payment',
  BILLING_VIEW_FINANCIALS: 'billing:view_financials',
  BILLING_ISSUE_REFUND: 'billing:issue_refund',
  BILLING_EXPORT_REPORTS: 'billing:export_reports',
  PAYROLL_VIEW: 'payroll:view',
  PAYROLL_MANAGE: 'payroll:manage',

  INSTITUTE_ACADEMICS: 'institute:academics_manage',
  INSTITUTE_ADMISSIONS: 'institute:admissions_manage',
  INSTITUTE_CERTIFICATES: 'institute:certificates_issue',
  INSTITUTE_PROGRAMS: 'institute:programs_manage',
  INSTITUTE_STORE: 'institute:store_manage',
  INSTITUTE_EXPENSES: 'institute:expenses_manage',
  INSTITUTE_FEEDBACK: 'institute:feedback_manage',
  INSTITUTE_CONTENT: 'institute:content_manage',
  INSTITUTE_TEACH_ASSIGNED: 'institute:teach_assigned',

  // Asanas & Sequences
  ASANA_MANAGE: 'asana:manage',
  SEQUENCE_CREATE_EDIT: 'sequence:create_edit',

  // Conductor
  CONDUCTOR_LAUNCH: 'conductor:launch',
  CONDUCTOR_SYNC_OFFLINE: 'conductor:sync_offline',
} as const;

export type PermissionType = (typeof Permissions)[keyof typeof Permissions];

export const AllPermissions: readonly PermissionType[] = Object.values(Permissions);
const AllPermissionSet = new Set<string>(AllPermissions);

/**
 * Student Portal permissions are intentionally separated from staff `Permissions`
 * and `TenantRole`. Students authenticate strictly via `StudentPortalSession`
 * and never enter `OrganizationMember` or `RolesGuard`.
 */
export const StudentPortalPermissions = {
  PORTAL_SELF_PROFILE_READ: 'portal:self_profile_read',
  PORTAL_CLASSES_BROWSE: 'portal:classes_browse',
  PORTAL_BOOKING_MANAGE: 'portal:booking_manage',
  PORTAL_PLAN_PURCHASE: 'portal:plan_purchase',
  PORTAL_WALLET_VIEW: 'portal:wallet_view',
  PORTAL_INVOICES_VIEW: 'portal:invoices_view',
  PORTAL_WAIVER_SIGN: 'portal:waiver_sign',
} as const;

export type StudentPortalPermissionType =
  (typeof StudentPortalPermissions)[keyof typeof StudentPortalPermissions];

export interface PermissionCatalogItem {
  key: PermissionType;
  group: string;
  label: string;
  description: string;
  sensitive?: boolean;
}

export const PermissionCatalog: readonly PermissionCatalogItem[] = [
  { key: Permissions.INSTITUTE_ACADEMICS, group: 'Institute', label: 'Manage course curriculum and assessments', description: 'Manage course curriculum and assessments' },
  { key: Permissions.INSTITUTE_ADMISSIONS, group: 'Institute', label: 'Manage enrollments and event bookings', description: 'Manage enrollments and event bookings' },
  { key: Permissions.INSTITUTE_CERTIFICATES, group: 'Institute', label: 'Issue institute certificates', description: 'Issue institute certificates' },
  { key: Permissions.INSTITUTE_PROGRAMS, group: 'Institute', label: 'Manage retreats and events', description: 'Manage retreats and events' },
  { key: Permissions.INSTITUTE_STORE, group: 'Institute', label: 'Manage products and stock', description: 'Manage products and stock' },
  { key: Permissions.INSTITUTE_EXPENSES, group: 'Institute', label: 'Record operating expenses', description: 'Record operating expenses' },
  { key: Permissions.INSTITUTE_FEEDBACK, group: 'Institute', label: 'Manage feedback records', description: 'Manage feedback records' },
  { key: Permissions.INSTITUTE_CONTENT, group: 'Institute', label: 'Publish public institute pages', description: 'Publish public institute pages' },
  { key: Permissions.INSTITUTE_TEACH_ASSIGNED, group: 'Institute', label: 'Manage own assigned courses', description: 'Manage own assigned courses' },
  {
    key: Permissions.ORG_MANAGE,
    group: 'Organization & Security',
    label: 'Manage Organization',
    description: 'Update studio legal, tax, and organization settings',
  },
  {
    key: Permissions.BRANCH_MANAGE,
    group: 'Organization & Security',
    label: 'Manage Branches & Rooms',
    description: 'Create and update branches and practice rooms',
  },
  {
    key: Permissions.ROLES_MANAGE,
    group: 'Organization & Security',
    label: 'Manage Custom Roles',
    description: 'Create, edit, and assign custom tenant roles',
    sensitive: true,
  },
  {
    key: Permissions.SECURITY_MFA_POLICY_MANAGE,
    group: 'Organization & Security',
    label: 'Manage MFA Security Policy',
    description: 'Configure studio-wide MFA policy requirements',
    sensitive: true,
  },
  {
    key: Permissions.AUDIT_VIEW,
    group: 'Organization & Security',
    label: 'View Audit Logs',
    description: 'Inspect security and compliance audit logs',
    sensitive: true,
  },
  {
    key: Permissions.STAFF_INVITE,
    group: 'Staff & Team',
    label: 'Invite & Manage Staff',
    description: 'Invite, provision, and update team memberships',
  },
  {
    key: Permissions.STAFF_VIEW,
    group: 'Staff & Team',
    label: 'View Staff Directory',
    description: 'View studio team members and instructors',
  },
  {
    key: Permissions.STUDENT_CREATE,
    group: 'Students & CRM',
    label: 'Create Students',
    description: 'Onboard new student profiles and leads',
  },
  {
    key: Permissions.STUDENT_EDIT_PROFILE,
    group: 'Students & CRM',
    label: 'Edit Student Profiles',
    description: 'Update student contact, notes, and consents',
  },
  {
    key: Permissions.STUDENT_VIEW_BILLING_ONLY,
    group: 'Students & CRM',
    label: 'View Student Billing Details',
    description: 'Read student name and GST/billing fields without health records',
  },
  {
    key: Permissions.STUDENT_HEALTH_VIEW,
    group: 'Students & CRM',
    label: 'View Decrypted Health Disclaimers',
    description: 'Decrypt and view student health notes and injury history',
    sensitive: true,
  },
  {
    key: Permissions.THERAPY_ASSIGNMENT_MANAGE,
    group: 'Therapy & Clinical',
    label: 'Manage Therapist Assignments',
    description: 'Assign and hand off therapy clients between therapists',
  },
  {
    key: Permissions.THERAPY_CASE_READ_ASSIGNED,
    group: 'Therapy & Clinical',
    label: 'Read Assigned Therapy Cases',
    description: 'Read therapy case notes for assigned clients',
    sensitive: true,
  },
  {
    key: Permissions.THERAPY_CASE_WRITE_ASSIGNED,
    group: 'Therapy & Clinical',
    label: 'Write Assigned Therapy Cases',
    description: 'Create and update clinical notes for assigned clients',
    sensitive: true,
  },
  {
    key: Permissions.THERAPY_CASE_READ_ALL_OWNER,
    group: 'Therapy & Clinical',
    label: 'Owner Therapy Case Override',
    description: 'Audited owner override to read therapy case notes across studio',
    sensitive: true,
  },
  {
    key: Permissions.CLASSES_MANAGE_TYPES,
    group: 'Classes & Schedule',
    label: 'Manage Class Types',
    description: 'Create and edit class formats and durations',
  },
  {
    key: Permissions.SCHEDULE_CREATE,
    group: 'Classes & Schedule',
    label: 'Create Batches & Schedules',
    description: 'Schedule recurring batches and class sessions',
  },
  {
    key: Permissions.SCHEDULE_SUBSTITUTE,
    group: 'Classes & Schedule',
    label: 'Substitute & Adjust Sessions',
    description: 'Assign substitute teachers or adjust class sessions',
  },
  {
    key: Permissions.BOOKING_CREATE,
    group: 'Bookings & Attendance',
    label: 'Manage Bookings & Waitlists',
    description: 'Book, cancel, and promote student class spots',
  },
  {
    key: Permissions.ATTENDANCE_CHECK_IN,
    group: 'Bookings & Attendance',
    label: 'Mark Attendance',
    description: 'Check in/out students for class sessions',
  },
  {
    key: Permissions.MEMBERSHIP_CREATE_PLAN,
    group: 'Memberships',
    label: 'Create Membership Plans',
    description: 'Create and update membership plans and pricing',
  },
  {
    key: Permissions.MEMBERSHIP_ASSIGN,
    group: 'Memberships',
    label: 'Assign Memberships',
    description: 'Enroll students into plans and manage wallets',
  },
  {
    key: Permissions.MEMBERSHIP_FREEZE,
    group: 'Memberships',
    label: 'Freeze & Unfreeze Memberships',
    description: 'Temporarily freeze or reactivate active memberships',
  },
  {
    key: Permissions.BILLING_RECORD_PAYMENT,
    group: 'Billing & Payroll',
    label: 'Record Payments',
    description: 'Create invoices and record manual/front-desk payments',
  },
  {
    key: Permissions.BILLING_VIEW_FINANCIALS,
    group: 'Billing & Payroll',
    label: 'View Financial Reports & Invoices',
    description: 'View invoices, collections summaries, and credit notes',
  },
  {
    key: Permissions.BILLING_ISSUE_REFUND,
    group: 'Billing & Payroll',
    label: 'Issue Refunds & Void Invoices',
    description: 'Process refunds and credit notes',
    sensitive: true,
  },
  {
    key: Permissions.BILLING_EXPORT_REPORTS,
    group: 'Billing & Payroll',
    label: 'Export Billing & GST Reports',
    description: 'Export financial ledgers and tax reports',
  },
  {
    key: Permissions.PAYROLL_VIEW,
    group: 'Billing & Payroll',
    label: 'View Teacher Payroll',
    description: 'View payroll overview and compensation records',
  },
  {
    key: Permissions.PAYROLL_MANAGE,
    group: 'Billing & Payroll',
    label: 'Manage Teacher Payroll',
    description: 'Configure teacher pay rates and record payouts',
    sensitive: true,
  },
  {
    key: Permissions.ASANA_MANAGE,
    group: 'Curriculum & Teaching',
    label: 'Manage Asana Library',
    description: 'Create and edit studio asanas and media assets',
  },
  {
    key: Permissions.SEQUENCE_CREATE_EDIT,
    group: 'Curriculum & Teaching',
    label: 'Build Sequences',
    description: 'Author and publish yoga teaching sequences',
  },
  {
    key: Permissions.CONDUCTOR_LAUNCH,
    group: 'Curriculum & Teaching',
    label: 'Launch Class Conductor',
    description: 'Start and operate live digital class conduction',
  },
  {
    key: Permissions.CONDUCTOR_SYNC_OFFLINE,
    group: 'Curriculum & Teaching',
    label: 'Sync Offline Conductor Events',
    description: 'Synchronize offline conductor events with the server',
  },
];

export const RolePermissionsMap: Record<UserRoleType, readonly PermissionType[]> = {
  OWNER: AllPermissions,
  MANAGER: [
    Permissions.INSTITUTE_ACADEMICS,
    Permissions.INSTITUTE_ADMISSIONS,
    Permissions.INSTITUTE_CERTIFICATES,
    Permissions.INSTITUTE_PROGRAMS,
    Permissions.INSTITUTE_STORE,
    Permissions.INSTITUTE_EXPENSES,
    Permissions.INSTITUTE_FEEDBACK,
    Permissions.INSTITUTE_CONTENT,
    Permissions.BRANCH_MANAGE,
    Permissions.AUDIT_VIEW,
    Permissions.STAFF_INVITE,
    Permissions.STAFF_VIEW,
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW,
    Permissions.THERAPY_ASSIGNMENT_MANAGE,
    Permissions.CLASSES_MANAGE_TYPES,
    Permissions.SCHEDULE_CREATE,
    Permissions.SCHEDULE_SUBSTITUTE,
    Permissions.BOOKING_CREATE,
    Permissions.ATTENDANCE_CHECK_IN,
    Permissions.MEMBERSHIP_ASSIGN,
    Permissions.MEMBERSHIP_FREEZE,
    Permissions.BILLING_RECORD_PAYMENT,
    Permissions.BILLING_VIEW_FINANCIALS,
    Permissions.BILLING_ISSUE_REFUND,
    Permissions.BILLING_EXPORT_REPORTS,
    Permissions.PAYROLL_VIEW,
    Permissions.ASANA_MANAGE,
    Permissions.SEQUENCE_CREATE_EDIT,
    Permissions.CONDUCTOR_LAUNCH,
    Permissions.CONDUCTOR_SYNC_OFFLINE,
  ],
  INSTRUCTOR: [
    Permissions.INSTITUTE_TEACH_ASSIGNED,
    Permissions.STAFF_VIEW,
    Permissions.STUDENT_HEALTH_VIEW,
    Permissions.SCHEDULE_SUBSTITUTE,
    Permissions.ATTENDANCE_CHECK_IN,
    Permissions.ASANA_MANAGE,
    Permissions.SEQUENCE_CREATE_EDIT,
    Permissions.CONDUCTOR_LAUNCH,
    Permissions.CONDUCTOR_SYNC_OFFLINE,
  ],
  THERAPIST: [
    Permissions.STAFF_VIEW,
    Permissions.STUDENT_HEALTH_VIEW,
    Permissions.THERAPY_CASE_READ_ASSIGNED,
    Permissions.THERAPY_CASE_WRITE_ASSIGNED,
    Permissions.ATTENDANCE_CHECK_IN,
    Permissions.ASANA_MANAGE,
    Permissions.SEQUENCE_CREATE_EDIT,
    Permissions.CONDUCTOR_LAUNCH,
    Permissions.CONDUCTOR_SYNC_OFFLINE,
  ],
  ACCOUNTANT: [
    Permissions.INSTITUTE_EXPENSES,
    Permissions.STAFF_VIEW,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.BILLING_VIEW_FINANCIALS,
    Permissions.BILLING_RECORD_PAYMENT,
    Permissions.BILLING_EXPORT_REPORTS,
    Permissions.PAYROLL_VIEW,
    Permissions.PAYROLL_MANAGE,
  ],
  RECEPTIONIST: [
    Permissions.INSTITUTE_ADMISSIONS,
    Permissions.STAFF_VIEW,
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.BOOKING_CREATE,
    Permissions.ATTENDANCE_CHECK_IN,
    Permissions.MEMBERSHIP_ASSIGN,
    Permissions.BILLING_RECORD_PAYMENT,
  ],
};

export function isStaffPermission(value: string): value is PermissionType {
  return AllPermissionSet.has(value);
}

export function getDefaultPermissionsForRole(role: UserRoleType): PermissionType[] {
  return [...(RolePermissionsMap[role] ?? [])];
}

export function resolveEffectivePermissions(input: {
  role?: UserRoleType | null;
  customRolePermissions?: readonly string[] | null;
}): PermissionType[] {
  if (!input.role) {
    return [];
  }

  // OWNER is immutable and always retains full tenant permissions
  if (input.role === UserRole.OWNER) {
    return [...AllPermissions];
  }

  if (Array.isArray(input.customRolePermissions)) {
    const valid = input.customRolePermissions.filter(isStaffPermission);
    return Array.from(new Set(valid));
  }

  return getDefaultPermissionsForRole(input.role);
}

export function hasPermission(
  roleOrPermissions: UserRoleType | readonly string[] | null | undefined,
  permission: PermissionType
): boolean {
  if (!roleOrPermissions) {
    return false;
  }
  if (Array.isArray(roleOrPermissions)) {
    return roleOrPermissions.includes(permission);
  }
  const allowed = RolePermissionsMap[roleOrPermissions as UserRoleType];
  return allowed ? allowed.includes(permission) : false;
}
