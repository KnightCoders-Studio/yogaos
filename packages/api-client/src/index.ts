import {
  HealthCheckResponse,
  HealthCheckResponseSchema,
  RegisterRequest,
  LoginRequest,
  AuthResponse,
  AuthResponseSchema,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  OrganizationDetails,
  MembershipSummary,
  OrganizationMemberDetails,
  ProvisionMemberRequest,
  UpdateMemberStatusRequest,
  AuditLogListQuery,
  CreateTenantRoleRequest,
  UpdateTenantRoleRequest,
  TenantRoleDetails,
  PublicStudioInfo,
  PublicTrialInquiryRequest,
  PublicTrialInquiryResponse,
  OwnerStudioWebsiteState,
  PublicStudioWebsitePayload,
  PublicWebsiteBatchSummary,
  PublicWebsiteInquiryRequest,
  StudioWebsiteConfig,
  CreatePublicRegistrationRequest,
  CreateStudentRegistrationRequest,
  PublicRegistrationResponse,
  PublicReceiptResponse,
  SandboxPaymentActionRequest,
  OwnerRegistrationSummary,
  OwnerReviewRegistrationRequest,
  OwnerRefundRegistrationRequest,
  EngagementSettings,
  CreatePracticeLogRequest,
  LocationCheckInRequest,
  LocationCheckInResult,
  LocationExceptionView,
  ResolveLocationExceptionRequest,
  UpdateBranchLocationSettingsRequest,
  StudentEngagementBundle,
  FinanceQuery,
  FinanceDashboardResponse,
  RecordOfflinePaymentRequest,
  ReportKey,
  ReportsQuery,
  ReportsOverviewResponse,
  CreateBranchRequest,
  UpdateBranchRequest,
  BranchDetails,
  UpdateOrganizationSettingsRequest,
  CreateStudentRequest,
  UpdateStudentRequest,
  StudentSummary,
  StudentDetails,
  StudentListQuery,
  StudentHealthDisclaimerInput,
  StudentConsentInput,
  StudentActivityDetails,
  CreateStudentNoteRequest,
  StudentTrackingResponse,
  StudentRequestOtpInput,
  StudentVerifyOtpInput,
  StudentPinLoginInput,
  StudentPortalDashboard,
  CreateLeadRequest,
  UpdateLeadRequest,
  LeadDetails,
  LeadActivity,
  SendLeadEmailRequest,
  LogLeadCallRequest,
  ConvertLeadRequest,
  LeadListQuery,
  CreateClassTypeRequest,
  UpdateClassTypeRequest,
  ClassTypeDetails,
  ClassTypeListQuery,
  CreateBatchRequest,
  UpdateBatchRequest,
  BatchDetails,
  BatchListQuery,
  CreateBatchPricingPackageRequest,
  UpdateBatchPricingPackageRequest,
  BatchPricingPackageDetails,
  BatchWeeklySlotDetails,
  CreateBatchWeeklySlotRequest,
  UpdateBatchWeeklySlotRequest,
  BulkSaveWeeklySlotsRequest,
  SessionDetails,
  CreateMakeupSessionRequest,
  UpdateSessionInstanceRequest,
  CancelSessionInstanceRequest,
  SessionCalendarQuery,
  InstructorSummary,
  InstructorHubResponse,
  BatchEnrollmentDetails,
  BatchEnrollmentListQuery,
  CreateBatchEnrollmentRequest,
  UpdateBatchEnrollmentRequest,
  TransitionBatchEnrollmentRequest,
  BatchFeesSummary,
  StudentClassesView,
  EnrollmentPaymentRow,
  EnrollmentFeeRow,
  RecordEnrollmentPaymentRequest,
  SessionAttendanceRecordDetails,
  SessionAttendanceRosterResponse,
  MarkSessionAttendanceRequest,
  BulkMarkSessionAttendanceRequest,
  BatchAttendanceSummary,
  UpdateInstructorProfileRequest,
  InstructorProfileDetails,
  CreateBookingRequest,
  CancelBookingRequest,
  BookingDetails,
  BookingListQuery,
  MarkAttendanceRequest,
  AttendanceRecordDetails,
  SessionRoster,
  PublicJoinInfo,
  OnlineClassAccess,
  OrganizationTaxSettings,
  UpdateOrganizationTaxSettingsRequest,
  CreateInvoiceRequest,
  TaxInvoiceDetails,
  InvoiceListQuery,
  RecordPaymentRequest,
  PaymentTransactionDetails,
  PaymentListQuery,
  ProcessRefundRequest,
  RefundRecordDetails,
  RefundListQuery,
  CreditNoteDetails,
  DailyCollectionSummary,
  CreateBillingReminderInput,
  BillingReminderQuery,
  UpsertPaymentGatewayConfigInput,
  InitiateCheckoutInput,
  CheckoutSessionDetails,
  WebhookEventQuery,
  ReconcilePaymentInput,
  ReconciliationQuery,
  CreateMediaAssetInput,
  UploadMediaFileInput,
  UpdateMediaAssetInput,
  ReplaceMediaAssetInput,
  MediaListQuery,
  GenerateTtsInput,
  SaveTtsAudioInput,
  TtsVoiceOption,
  DashboardAnalytics,
  DashboardAnalyticsQuery,
  DashboardOperationsQuery,
  DashboardOperationsData,
  PayrollOverviewResponse,
  MyInstructorPayrollResponse,
  UpdateInstructorCompensationRequest,
  CreateTeacherPayoutRequest,
  MarkTeacherPayoutPaidRequest,
  TeacherPayoutDetails,
  CreateStudentFeeChallanRequest,
  CollectStudentFeeRequest,
} from '@yogaos/contracts';
import type {
  CreateElementTemplateInput,
  ElementTemplateListQuery,
  UpdateElementTemplateInput,
  TimelineDocumentV2,
} from '@yogaos/timeline-engine';

/** True when the server itself rejected the credentials (expired, revoked or wrong account). */
export function isAuthRejection(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return status === 401 || status === 403;
}

/** True for failures worth retrying: no response at all (API restarting, offline) or a 5xx. */
export function isTransientFailure(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return status === undefined || status >= 500;
}

/** Runs fn, retrying transient failures with a short backoff (0.5s, 1s, 2s, ...). */
export async function retryTransient<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientFailure(err) || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  throw lastError;
}

export interface BatchStudentRow {
  studentId: string;
  fullName: string;
  mobilePhone: string | null;
  email: string | null;
  /** COURSE = trainee added on admission Confirm; MEMBERSHIP = fixed-batch plan. */
  source: 'COURSE' | 'MEMBERSHIP';
  program: string;
  programKind: string | null;
  status: string;
  since: string;
  until: string | null;
  attendancePercent: number | null;
}
export interface BatchStudentRoster {
  batchId: string;
  capacity: number;
  activeCount: number;
  students: BatchStudentRow[];
}

export type AssignedBatchSequence = {
  batchId: string;
  batchName: string;
  status: 'ACTIVE' | 'PAUSED';
  classTypeName: string;
  branchName: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  deliveryMode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  sequence: {
    versionId: string;
    title: string;
    versionNumber: number;
    durationSeconds: number;
    timeline: TimelineDocumentV2;
  } | null;
};

export interface ApiClientOptions {
  baseUrl: string;
  tenantId?: string;
  authToken?: string;
}

export class ApiClient {
  private baseUrl: string;
  private tenantId?: string;
  private authToken?: string;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.tenantId = options.tenantId;
    this.authToken = options.authToken;
  }

  setTenantId(tenantId?: string) {
    this.tenantId = tenantId;
  }

  setAuthToken(authToken?: string) {
    this.authToken = authToken;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = new Headers(options.headers);

    if (options.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.tenantId && !headers.has('X-Tenant-ID')) {
      headers.set('X-Tenant-ID', this.tenantId);
    }
    if (this.authToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${this.authToken}`);
    }

    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'omit',
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw Object.assign(new Error(errorBody?.error?.message || errorBody?.message || `HTTP error ${response.status}`),{status:response.status});
    }

    const json = await response.json();
    return json.data !== undefined ? json.data : json;
  }

  async getHealth(): Promise<HealthCheckResponse> {
    const data = await this.request<unknown>('/health');
    return HealthCheckResponseSchema.parse(data);
  }

  async getInstructorHub(): Promise<InstructorHubResponse> {
    return this.request<InstructorHubResponse>('/classes/sessions/my-hub');
  }

  async getDelegatedInstructorHub(instructorId: string): Promise<InstructorHubResponse> {
    return this.request<InstructorHubResponse>(
      `/classes/sessions/instructors/${encodeURIComponent(instructorId)}/hub`
    );
  }

  async updateInstructorProfile(data: UpdateInstructorProfileRequest): Promise<InstructorProfileDetails> {
    return this.request<InstructorProfileDetails>('/classes/sessions/my-profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async updateTeacherProfile(
    instructorId: string,
    data: UpdateInstructorProfileRequest
  ): Promise<InstructorProfileDetails> {
    return this.request<InstructorProfileDetails>(
      `/classes/sessions/instructors/${instructorId}/profile`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      }
    );
  }

  async register(data: RegisterRequest): Promise<AuthResponse> {
    this.setTenantId(undefined);
    this.setAuthToken(undefined);
    const res = await this.request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    this.setAuthToken(res.token);
    return res;
  }

  async login(data: LoginRequest): Promise<AuthResponse> {
    this.setTenantId(undefined);
    this.setAuthToken(undefined);
    const res = await this.request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    this.setAuthToken(res.token);
    this.setTenantId(res.activeTenantId || undefined);
    return res;
  }

  async logout(): Promise<void> {
    this.setTenantId(undefined);
    await this.request<void>('/auth/logout', { method: 'POST' });
    this.setAuthToken(undefined);
    this.setTenantId(undefined);
  }

  async getMe(): Promise<any> {
    return this.request('/auth/me');
  }

  async switchTenant(tenantId: string): Promise<{ activeTenantId: string; role: string }> {
    this.setTenantId(undefined);
    const res = await this.request<{ activeTenantId: string; role: string }>('/auth/switch-tenant', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
    this.setTenantId(res.activeTenantId);
    return res;
  }

  async forgotPassword(data: ForgotPasswordRequest): Promise<{ message: string; resetToken?: string }> {
    return this.request<{ message: string; resetToken?: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Confirms a new sign-in location from the link in the verification email. */
  async verifyLoginChallenge(token: string): Promise<{ verified: boolean; message: string }> {
    return this.request<{ verified: boolean; message: string }>('/auth/login/verify-challenge', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async resetPassword(data: ResetPasswordRequest): Promise<{ message: string }> {
    return this.request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getOrganizations(): Promise<MembershipSummary[]> {
    return this.request<MembershipSummary[]>('/organizations');
  }

  async getMembers(): Promise<OrganizationMemberDetails[]> {
    return this.request<OrganizationMemberDetails[]>('/organizations/members');
  }

  async provisionMember(data: ProvisionMemberRequest): Promise<OrganizationMemberDetails> {
    return this.request<OrganizationMemberDetails>('/organizations/members/provision', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMemberStatus(memberId: string, data: UpdateMemberStatusRequest): Promise<void> {
    return this.request(`/organizations/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async removeMember(memberId: string): Promise<void> {
    return this.request(`/organizations/members/${memberId}`, {
      method: 'DELETE',
    });
  }

  async getAuditLogs(query?: AuditLogListQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.branchId) params.set('branchId', query.branchId);
    if (query?.action) params.set('action', query.action);
    if (query?.resourceType) params.set('resourceType', query.resourceType);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/audit-logs${qs}`);
  }

  async getPermissionCatalog(): Promise<{
    catalog: Array<{ key: string; group: string; label: string; description: string; sensitive?: boolean }>;
    defaultRolePermissions: Record<string, string[]>;
    callerPermissions: string[];
  }> {
    return this.request('/organizations/roles/permissions');
  }

  async listTenantRoles(): Promise<TenantRoleDetails[]> {
    return this.request<TenantRoleDetails[]>('/organizations/roles');
  }

  async createTenantRole(data: CreateTenantRoleRequest): Promise<TenantRoleDetails> {
    return this.request<TenantRoleDetails>('/organizations/roles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateTenantRole(roleId: string, data: UpdateTenantRoleRequest): Promise<TenantRoleDetails> {
    return this.request<TenantRoleDetails>(`/organizations/roles/${roleId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteTenantRole(roleId: string): Promise<void> {
    return this.request(`/organizations/roles/${roleId}`, {
      method: 'DELETE',
    });
  }

  async getPublicStudio(slug: string): Promise<PublicStudioInfo> {
    return this.request<PublicStudioInfo>(`/public/studios/${encodeURIComponent(slug)}`);
  }

  /** Free trial booking (with sessionInstanceId) or a plain studio enquiry from the public booking page. */
  async submitPublicTrial(slug: string, data: PublicTrialInquiryRequest): Promise<PublicTrialInquiryResponse> {
    return this.request(`/public/studios/${encodeURIComponent(slug)}/trial-inquiry`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getPublicJoinInfo(token: string): Promise<PublicJoinInfo> {
    return this.request<PublicJoinInfo>(`/public/join/${encodeURIComponent(token)}`);
  }

  async getStudentVideoAccess(token: string, studentToken: string): Promise<OnlineClassAccess> {
    return this.request<OnlineClassAccess>(`/public/join/${encodeURIComponent(token)}/video-token`, {
      method: 'POST', headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  async getStaffVideoAccess(sessionId: string): Promise<OnlineClassAccess> {
    return this.request<OnlineClassAccess>(`/bookings/roster/${encodeURIComponent(sessionId)}/video-token`, { method: 'POST' });
  }

  /** Mute, ask to unmute, take out or let back in; answers with who is out now. */
  async moderateOnlineClass(sessionId: string, input: import('@yogaos/contracts').ModerateOnlineClassRequest): Promise<import('@yogaos/contracts').RemovedFromClass> {
    return this.request(`/bookings/roster/${encodeURIComponent(sessionId)}/video-people`, { method: 'POST', body: JSON.stringify(input) });
  }
  async getRemovedFromOnlineClass(sessionId: string): Promise<import('@yogaos/contracts').RemovedFromClass> {
    return this.request(`/bookings/roster/${encodeURIComponent(sessionId)}/video-people`);
  }

  async checkInPublicJoin(token: string, studentToken: string): Promise<PublicJoinInfo> {
    return this.request<PublicJoinInfo>(`/public/join/${encodeURIComponent(token)}/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  async heartbeatPublicJoin(token: string, studentToken: string): Promise<PublicJoinInfo> {
    return this.request<PublicJoinInfo>(`/public/join/${encodeURIComponent(token)}/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  async checkOutPublicJoin(token: string, studentToken: string): Promise<PublicJoinInfo> {
    return this.request<PublicJoinInfo>(`/public/join/${encodeURIComponent(token)}/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  // --------------------------------------------------------------------------
  // Studio & Organization Settings
  // --------------------------------------------------------------------------
  async getOrganizationSettings(): Promise<OrganizationDetails & { panNumber?: string; settings?: Record<string, any> }> {
    return this.request('/organizations/current');
  }

  async updateOrganizationSettings(data: UpdateOrganizationSettingsRequest): Promise<void> {
    return this.request('/organizations/settings', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // Branches
  // --------------------------------------------------------------------------
  async getBranches(): Promise<BranchDetails[]> {
    return this.request<BranchDetails[]>('/branches');
  }

  async getBranch(id: string): Promise<BranchDetails> {
    return this.request<BranchDetails>(`/branches/${id}`);
  }

  async createBranch(data: CreateBranchRequest): Promise<BranchDetails> {
    return this.request<BranchDetails>('/branches', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBranch(id: string, data: UpdateBranchRequest): Promise<BranchDetails> {
    return this.request<BranchDetails>(`/branches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteBranch(id: string): Promise<void> {
    return this.request<void>(`/branches/${id}`, { method: 'DELETE' });
  }

  // --------------------------------------------------------------------------
  // Students & Privacy
  // --------------------------------------------------------------------------
  async getStudents(query?: StudentListQuery): Promise<{ students: StudentSummary[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.search) params.set('search', query.search);
    if (query?.branchId) params.set('branchId', query.branchId);
    if (query?.status) params.set('status', query.status);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/students${qs}`);
  }

  async getStudent(id: string): Promise<StudentDetails> {
    return this.request<StudentDetails>(`/students/${id}`);
  }

  async createStudent(data: CreateStudentRequest): Promise<StudentDetails> {
    return this.request<StudentDetails>('/students', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateStudent(id: string, data: UpdateStudentRequest): Promise<StudentDetails> {
    return this.request<StudentDetails>(`/students/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async updateStudentHealth(id: string, data: StudentHealthDisclaimerInput): Promise<void> {
    return this.request<void>(`/students/${id}/health`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async recordStudentConsent(id: string, data: StudentConsentInput): Promise<void> {
    return this.request<void>(`/students/${id}/consent`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentTimeline(id: string): Promise<StudentActivityDetails[]> {
    return this.request<StudentActivityDetails[]>(`/students/${id}/timeline`);
  }

  async addStudentNote(id: string, data: CreateStudentNoteRequest): Promise<StudentActivityDetails> {
    return this.request<StudentActivityDetails>(`/students/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentTracking(id: string): Promise<StudentTrackingResponse> {
    return this.request<StudentTrackingResponse>(`/students/${id}/tracking`);
  }

  // Student Portal Auth & Dashboard (Phone OTP or Magic Token — No Email Required)
  async requestStudentOtp(data: StudentRequestOtpInput): Promise<{
    sent: boolean;
    requiresStudioSelection: boolean;
    studios?: Array<{ slug: string; name: string; studentName: string }>;
    studioName?: string;
    studioSlug?: string;
    studentName?: string;
    expiresInMinutes?: number;
    devOtp?: string;
  }> {
    return this.request('/public/student-auth/request-otp', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async verifyStudentOtp(data: StudentVerifyOtpInput): Promise<{
    token: string;
    student: { id: string; fullName: string; mobilePhone: string; email: string | null };
    studio: { id: string; name: string; slug: string; timezone: string };
  }> {
    return this.request('/public/student-auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async loginStudentWithPin(data: StudentPinLoginInput): Promise<{
    requiresStudioSelection?: boolean;
    studios?: Array<{ slug: string; name: string; studentName: string }>;
    token?: string;
    student?: { id: string; fullName: string; mobilePhone: string; email: string | null };
    studio?: { id: string; name: string; slug: string; timezone: string };
  }> {
    return this.request('/public/student-auth/pin-login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentPortalDashboard(studentToken: string): Promise<StudentPortalDashboard> {
    return this.request<StudentPortalDashboard>('/public/student-portal/dashboard', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  async bookSessionAsStudent(
    studentToken: string,
    sessionInstanceId: string,
    attendanceMode?: 'OFFLINE' | 'ONLINE'
  ): Promise<StudentPortalDashboard> {
    return this.request<StudentPortalDashboard>('/public/student-portal/book', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ sessionInstanceId, attendanceMode }),
    });
  }

  async setStudentPortalPin(studentToken: string, pinOrPassword: string): Promise<{ updated: boolean }> {
    return this.request<{ updated: boolean }>('/public/student-portal/set-pin', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ pinOrPassword }),
    });
  }

  async logoutStudentPortal(studentToken: string): Promise<void> {
    return this.request<void>('/public/student-portal/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  // --------------------------------------------------------------------------
  // Leads & Pipeline
  // --------------------------------------------------------------------------
  async getLeads(query?: LeadListQuery): Promise<{ leads: LeadDetails[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.search) params.set('search', query.search);
    if (query?.branchId) params.set('branchId', query.branchId);
    if (query?.status) params.set('status', query.status);
    if (query?.source) params.set('source', query.source);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/leads${qs}`);
  }

  async getLead(id: string): Promise<LeadDetails> {
    return this.request<LeadDetails>(`/leads/${id}`);
  }

  async getLeadActivities(id: string): Promise<LeadActivity[]> {
    return this.request<LeadActivity[]>(`/leads/${id}/activities`);
  }

  async sendLeadEmail(id: string, data: SendLeadEmailRequest = {}): Promise<{ message: string; providerId: string }> {
    return this.request(`/leads/${id}/email`, { method: 'POST', body: JSON.stringify(data) });
  }

  async logLeadCall(id: string, data: LogLeadCallRequest): Promise<{ message: string }> {
    return this.request(`/leads/${id}/call`, { method: 'POST', body: JSON.stringify(data) });
  }

  async createLead(data: CreateLeadRequest): Promise<LeadDetails> {
    return this.request<LeadDetails>('/leads', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateLead(id: string, data: UpdateLeadRequest): Promise<LeadDetails> {
    return this.request<LeadDetails>(`/leads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async convertLead(id: string, data: ConvertLeadRequest): Promise<{ studentId: string; message: string }> {
    return this.request<{ studentId: string; message: string }>(`/leads/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // Class Types / Programs
  // --------------------------------------------------------------------------
  async getClassTypes(query?: ClassTypeListQuery): Promise<{ classTypes: ClassTypeDetails[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.search) params.set('search', query.search);
    if (query?.category) params.set('category', query.category);
    if (query?.level) params.set('level', query.level);
    if (query?.isActive !== undefined) params.set('isActive', String(query.isActive));
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/classes/types${qs}`);
  }

  async getClassType(id: string): Promise<ClassTypeDetails> {
    return this.request<ClassTypeDetails>(`/classes/types/${id}`);
  }

  async createClassType(data: CreateClassTypeRequest): Promise<ClassTypeDetails> {
    return this.request<ClassTypeDetails>('/classes/types', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateClassType(id: string, data: UpdateClassTypeRequest): Promise<ClassTypeDetails> {
    return this.request<ClassTypeDetails>(`/classes/types/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async archiveClassType(id: string): Promise<void> {
    return this.request<void>(`/classes/types/${id}`, { method: 'DELETE' });
  }

  // --------------------------------------------------------------------------
  // Batches & Class Groups
  // --------------------------------------------------------------------------
  async getBatches(query?: BatchListQuery): Promise<{ batches: BatchDetails[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.search) params.set('search', query.search);
    if (query?.branchId) params.set('branchId', query.branchId);
    if (query?.classTypeId) params.set('classTypeId', query.classTypeId);
    if (query?.instructorId) params.set('instructorId', query.instructorId);
    if (query?.category) params.set('category', query.category);
    if (query?.deliveryMode) params.set('deliveryMode', query.deliveryMode);
    if (query?.status) params.set('status', query.status);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/classes/batches${qs}`);
  }

  async getBatch(id: string): Promise<BatchDetails> {
    return this.request<BatchDetails>(`/classes/batches/${id}`);
  }

  async getBatchStudents(id: string): Promise<BatchStudentRoster> {
    return this.request<BatchStudentRoster>(`/classes/batches/${id}/students`);
  }

  async getMyAssignedSequences(): Promise<AssignedBatchSequence[]> {
    return this.request<AssignedBatchSequence[]>('/classes/batches/my-sequences');
  }

  async assignBatchDefaultSequence(batchId: string, sequenceVersionId: string): Promise<BatchDetails> {
    return this.request<BatchDetails>(`/classes/batches/${batchId}/default-sequence`, { method: 'PATCH', body: JSON.stringify({ sequenceVersionId }) });
  }

  async removeBatchDefaultSequence(batchId: string): Promise<BatchDetails> {
    return this.request<BatchDetails>(`/classes/batches/${batchId}/default-sequence`, { method: 'DELETE', body: JSON.stringify({}) });
  }

  async createBatch(data: CreateBatchRequest): Promise<BatchDetails> {
    return this.request<BatchDetails>('/classes/batches', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBatch(id: string, data: UpdateBatchRequest): Promise<BatchDetails> {
    return this.request<BatchDetails>(`/classes/batches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async addBatchPricingPackage(batchId: string, data: CreateBatchPricingPackageRequest): Promise<BatchPricingPackageDetails> {
    return this.request<BatchPricingPackageDetails>(`/classes/batches/${batchId}/pricing`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBatchPricingPackage(
    batchId: string,
    packageId: string,
    data: UpdateBatchPricingPackageRequest,
  ): Promise<BatchPricingPackageDetails> {
    return this.request<BatchPricingPackageDetails>(`/classes/batches/${batchId}/pricing/${packageId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async archiveBatch(id: string): Promise<void> {
    return this.request<void>(`/classes/batches/${id}`, { method: 'DELETE' });
  }

  async generateBatchSessions(batchId: string, upToDate: string): Promise<{ generatedCount: number; message: string }> {
    return this.request<{ generatedCount: number; message: string }>(`/classes/batches/${batchId}/generate-sessions`, {
      method: 'POST',
      body: JSON.stringify({ upToDate }),
    });
  }

  // --------------------------------------------------------------------------
  // Weekly Planner Schedule Slots
  // --------------------------------------------------------------------------
  async getBatchWeeklySchedule(batchId: string): Promise<BatchWeeklySlotDetails[]> {
    return this.request<BatchWeeklySlotDetails[]>(`/classes/batches/${batchId}/schedule`);
  }

  async createBatchWeeklySlot(batchId: string, data: CreateBatchWeeklySlotRequest): Promise<BatchWeeklySlotDetails> {
    return this.request<BatchWeeklySlotDetails>(`/classes/batches/${batchId}/schedule/slots`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBatchWeeklySlot(
    batchId: string,
    slotId: string,
    data: UpdateBatchWeeklySlotRequest,
  ): Promise<BatchWeeklySlotDetails> {
    return this.request<BatchWeeklySlotDetails>(`/classes/batches/${batchId}/schedule/slots/${slotId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async removeBatchWeeklySlot(
    batchId: string,
    slotId: string,
    mode: 'DEACTIVATE' | 'DELETE' = 'DEACTIVATE',
  ): Promise<void> {
    return this.request<void>(`/classes/batches/${batchId}/schedule/slots/${slotId}?mode=${mode}`, {
      method: 'DELETE',
    });
  }

  async saveBatchWeeklySchedule(
    batchId: string,
    data: BulkSaveWeeklySlotsRequest,
  ): Promise<BatchWeeklySlotDetails[]> {
    return this.request<BatchWeeklySlotDetails[]>(`/classes/batches/${batchId}/schedule`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // Scheduling & Calendar Sessions
  // --------------------------------------------------------------------------
  async getSessions(query: SessionCalendarQuery): Promise<SessionDetails[]> {
    const params = new URLSearchParams();
    params.set('startDate', query.startDate);
    params.set('endDate', query.endDate);
    if (query.batchId) params.set('batchId', query.batchId);
    if (query.branchId) params.set('branchId', query.branchId);
    if (query.roomId) params.set('roomId', query.roomId);
    if (query.instructorId) params.set('instructorId', query.instructorId);
    if (query.classTypeId) params.set('classTypeId', query.classTypeId);
    if (query.status) params.set('status', query.status);
    return this.request<SessionDetails[]>(`/classes/sessions?${params.toString()}`);
  }

  async getSession(id: string): Promise<SessionDetails> {
    return this.request<SessionDetails>(`/classes/sessions/${id}`);
  }

  async createMakeupSession(data: CreateMakeupSessionRequest): Promise<SessionDetails> {
    return this.request<SessionDetails>('/classes/sessions/makeup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // V2 Batch Enrollments & Session Attendance
  // --------------------------------------------------------------------------
  async getBatchEnrollments(
    batchId: string,
    query?: BatchEnrollmentListQuery,
  ): Promise<{ enrollments: BatchEnrollmentDetails[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.status) params.set('status', query.status);
    if (query?.search) params.set('search', query.search);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return this.request(`/classes/batches/${batchId}/enrollments${qs ? `?${qs}` : ''}`);
  }

  async enrollStudentInBatch(
    batchId: string,
    data: CreateBatchEnrollmentRequest,
  ): Promise<BatchEnrollmentDetails> {
    return this.request<BatchEnrollmentDetails>(`/classes/batches/${batchId}/enrollments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getBatchEnrollment(enrollmentId: string): Promise<BatchEnrollmentDetails> {
    return this.request<BatchEnrollmentDetails>(`/classes/enrollments/${enrollmentId}`);
  }

  async updateBatchEnrollment(
    enrollmentId: string,
    data: UpdateBatchEnrollmentRequest,
  ): Promise<BatchEnrollmentDetails> {
    return this.request<BatchEnrollmentDetails>(`/classes/enrollments/${enrollmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /** Student portal: every studio class (regular & fixed) with fee plans, plus the student's own fees. */
  async getStudentClasses(studentToken: string): Promise<StudentClassesView> {
    return this.request<StudentClassesView>('/public/student-portal/classes', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  /** Leaderboards of the signed-in student's own batches. `month` is YYYY-MM, this month by default. */
  async getStudentLeaderboards(studentToken: string, month?: string): Promise<import('@yogaos/contracts').StudentLeaderboards> {
    return this.request(`/public/student-portal/leaderboard${month ? `?month=${month}` : ''}`, { headers: { Authorization: `Bearer ${studentToken}` } });
  }
  async getClassmate(studentToken: string, studentId: string): Promise<import('@yogaos/contracts').ClassmateProfile> {
    return this.request(`/public/student-portal/classmates/${studentId}`, { headers: { Authorization: `Bearer ${studentToken}` } });
  }
  async getStudentAttendance(studentToken: string): Promise<import('@yogaos/contracts').StudentAttendanceView> {
    return this.request('/public/student-portal/attendance', { headers: { Authorization: `Bearer ${studentToken}` } });
  }
  /** Students who missed several class days in a row (a teacher gets only their own). */
  async getAbsenceFollowUps(): Promise<import('@yogaos/contracts').AbsenceFollowUps> {
    return this.request('/follow-ups/absent');
  }
  async logAbsenceCall(studentId: string, input: import('@yogaos/contracts').LogAbsenceCallRequest): Promise<import('@yogaos/contracts').AbsenceFollowUps> {
    return this.request(`/follow-ups/absent/${studentId}`, { method: 'POST', body: JSON.stringify(input) });
  }
  /** Leaderboard of a batch for staff. */
  async getBatchLeaderboard(batchId: string, month?: string): Promise<import('@yogaos/contracts').BatchLeaderboard & { thisMonth: string }> {
    return this.request(`/classes/batches/${batchId}/leaderboard${month ? `?month=${month}` : ''}`);
  }
  async setLeaderboardPrizes(batchId: string, percents: number[]): Promise<{ percents: number[] }> {
    return this.request(`/classes/batches/${batchId}/leaderboard/prizes`, { method: 'PUT', body: JSON.stringify({ percents }) });
  }

  /** Fees of every active/paused student in a batch (regular monthly or fixed-duration). */
  async getBatchFees(batchId: string, dueSoonDays?: number): Promise<BatchFeesSummary> {
    const q = dueSoonDays != null ? `?dueSoonDays=${dueSoonDays}` : '';
    return this.request<BatchFeesSummary>(`/classes/batches/${batchId}/fees${q}`);
  }

  /** Studio-wide students whose class fee is overdue, due soon or not set. */
  async getFeesDue(dueSoonDays?: number): Promise<BatchFeesSummary> {
    const q = dueSoonDays != null ? `?dueSoonDays=${dueSoonDays}` : '';
    return this.request<BatchFeesSummary>(`/classes/fees/due${q}`);
  }

  async listEnrollmentPayments(enrollmentId: string): Promise<EnrollmentPaymentRow[]> {
    return this.request<EnrollmentPaymentRow[]>(`/classes/enrollments/${enrollmentId}/payments`);
  }

  /** Renew / mark paid: records the fee and moves "paid until" forward by the plan's duration. */
  async recordEnrollmentPayment(
    enrollmentId: string,
    data: RecordEnrollmentPaymentRequest,
  ): Promise<{ payment: EnrollmentPaymentRow; fee: EnrollmentFeeRow }> {
    return this.request<{ payment: EnrollmentPaymentRow; fee: EnrollmentFeeRow }>(`/classes/enrollments/${enrollmentId}/payments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async transitionBatchEnrollment(
    enrollmentId: string,
    data: TransitionBatchEnrollmentRequest,
  ): Promise<BatchEnrollmentDetails> {
    return this.request<BatchEnrollmentDetails>(`/classes/enrollments/${enrollmentId}/transition`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentBatchEnrollments(studentId: string): Promise<BatchEnrollmentDetails[]> {
    return this.request<BatchEnrollmentDetails[]>(`/classes/students/${studentId}/enrollments`);
  }

  /** Today's and recent classes to take attendance for, with present / absent / unmarked counts. */
  async getMyAttendanceClasses(days = 7): Promise<Array<{
    sessionId: string; batchId: string | null; batchName: string; title: string; branchName: string; instructorName: string;
    sessionDate: string; isToday: boolean; startTimestamp: string; endTimestamp: string;
    status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; deliveryMode: string;
    totalStudents: number; present: number; absent: number; excused: number; unmarked: number;
  }>> {
    return this.request(`/classes/attendance/my-classes?days=${days}`);
  }

  async getSessionAttendanceRoster(sessionId: string): Promise<SessionAttendanceRosterResponse> {
    return this.request<SessionAttendanceRosterResponse>(`/classes/sessions/${sessionId}/roster`);
  }

  async getSessionAttendance(sessionId: string): Promise<SessionAttendanceRecordDetails[]> {
    return this.request<SessionAttendanceRecordDetails[]>(`/classes/sessions/${sessionId}/attendance`);
  }

  async markSessionAttendance(
    sessionId: string,
    studentId: string,
    data: MarkSessionAttendanceRequest,
  ): Promise<SessionAttendanceRecordDetails> {
    return this.request<SessionAttendanceRecordDetails>(`/classes/sessions/${sessionId}/attendance/${studentId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async bulkMarkSessionAttendance(
    sessionId: string,
    data: BulkMarkSessionAttendanceRequest,
  ): Promise<SessionAttendanceRecordDetails[]> {
    return this.request<SessionAttendanceRecordDetails[]>(`/classes/sessions/${sessionId}/attendance`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getEnrollmentAttendanceHistory(enrollmentId: string): Promise<SessionAttendanceRecordDetails[]> {
    return this.request<SessionAttendanceRecordDetails[]>(`/classes/enrollments/${enrollmentId}/attendance`);
  }

  async getStudentSessionAttendanceHistory(studentId: string): Promise<SessionAttendanceRecordDetails[]> {
    return this.request<SessionAttendanceRecordDetails[]>(`/classes/students/${studentId}/attendance`);
  }

  async getBatchAttendanceSummary(batchId: string): Promise<BatchAttendanceSummary> {
    return this.request<BatchAttendanceSummary>(`/classes/batches/${batchId}/attendance-summary`);
  }

  async updateSession(id: string, data: UpdateSessionInstanceRequest): Promise<SessionDetails> {
    return this.request<SessionDetails>(`/classes/sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async cancelSession(id: string, data: CancelSessionInstanceRequest): Promise<SessionDetails> {
    return this.request<SessionDetails>(`/classes/sessions/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // Instructors Lookup
  // --------------------------------------------------------------------------
  async getInstructors(): Promise<InstructorSummary[]> {
    return this.request<InstructorSummary[]>('/classes/sessions/instructors');
  }

  // --------------------------------------------------------------------------
  // P10: Bookings, Waitlists & Attendance
  // --------------------------------------------------------------------------
  async getBookings(query?: BookingListQuery): Promise<{ bookings: BookingDetails[]; total: number; page: number; limit: number }> {
    const params = new URLSearchParams();
    if (query?.sessionInstanceId) params.set('sessionInstanceId', query.sessionInstanceId);
    if (query?.studentId) params.set('studentId', query.studentId);
    if (query?.status) params.set('status', query.status);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/bookings${qs}`);
  }

  async getBooking(id: string): Promise<BookingDetails> {
    return this.request<BookingDetails>(`/bookings/${id}`);
  }

  async createBooking(data: CreateBookingRequest): Promise<BookingDetails> {
    return this.request<BookingDetails>('/bookings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async cancelBooking(id: string, data?: CancelBookingRequest): Promise<BookingDetails> {
    return this.request<BookingDetails>(`/bookings/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async getSessionRoster(sessionId: string): Promise<SessionRoster> {
    return this.request<SessionRoster>(`/bookings/roster/${sessionId}`);
  }

  async markAttendance(bookingId: string, data: MarkAttendanceRequest): Promise<AttendanceRecordDetails> {
    return this.request<AttendanceRecordDetails>(`/bookings/${bookingId}/attendance`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentBookings(studentId: string): Promise<BookingDetails[]> {
    return this.request<BookingDetails[]>(`/bookings/student/${studentId}`);
  }

  async finalizeMissedAttendance(sessionId: string): Promise<{ markedCount: number }> {
    return this.request<{ markedCount: number }>(`/bookings/roster/${sessionId}/mark-missed`, {
      method: 'POST',
    });
  }

  async checkOutAttendance(bookingId: string, notes?: string): Promise<AttendanceRecordDetails> {
    return this.request<AttendanceRecordDetails>(`/bookings/${bookingId}/checkout`, {
      method: 'POST',
      ...(notes ? { body: JSON.stringify({ notes }) } : {}),
    });
  }

  async completeSessionAttendance(sessionId: string): Promise<{ completedCount: number }> {
    return this.request<{ completedCount: number }>(`/bookings/roster/${sessionId}/complete-session`, {
      method: 'POST',
    });
  }

  // Billing, Invoicing & GST
  async getTaxSettings(): Promise<OrganizationTaxSettings> {
    return this.request<OrganizationTaxSettings>('/billing/settings/tax');
  }

  async updateTaxSettings(data: UpdateOrganizationTaxSettingsRequest): Promise<OrganizationTaxSettings> {
    return this.request<OrganizationTaxSettings>('/billing/settings/tax', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async createInvoice(data: CreateInvoiceRequest): Promise<TaxInvoiceDetails> {
    return this.request<TaxInvoiceDetails>('/billing/invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getInvoices(query?: InvoiceListQuery): Promise<TaxInvoiceDetails[]> {
    const params = new URLSearchParams();
    if (query?.outstanding) params.append('outstanding', query.outstanding);
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.status) params.append('status', query.status);
    if (query?.startDate) params.append('startDate', query.startDate);
    if (query?.endDate) params.append('endDate', query.endDate);
    if (query?.search) params.append('search', query.search);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<TaxInvoiceDetails[]>(`/billing/invoices${qs}`);
  }

  async getInvoice(id: string): Promise<TaxInvoiceDetails> {
    return this.request<TaxInvoiceDetails>(`/billing/invoices/${id}`);
  }

  async voidInvoice(id: string, reason: string): Promise<TaxInvoiceDetails> {
    return this.request<TaxInvoiceDetails>(`/billing/invoices/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async recordPayment(data: RecordPaymentRequest): Promise<PaymentTransactionDetails> {
    return this.request<PaymentTransactionDetails>('/billing/payments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getPayments(query?: PaymentListQuery): Promise<PaymentTransactionDetails[]> {
    const params = new URLSearchParams();
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.invoiceId) params.append('invoiceId', query.invoiceId);
    if (query?.paymentMode) params.append('paymentMode', query.paymentMode);
    if (query?.status) params.append('status', query.status);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<PaymentTransactionDetails[]>(`/billing/payments${qs}`);
  }

  async getPayment(id: string): Promise<PaymentTransactionDetails> {
    return this.request<PaymentTransactionDetails>(`/billing/payments/${id}`);
  }

  async getStudentPayments(studentId: string): Promise<PaymentTransactionDetails[]> {
    return this.request<PaymentTransactionDetails[]>(`/billing/payments/student/${studentId}`);
  }

  async processRefund(data: ProcessRefundRequest): Promise<RefundRecordDetails> {
    return this.request<RefundRecordDetails>('/billing/refunds', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getRefunds(query?: RefundListQuery): Promise<RefundRecordDetails[]> {
    const params = new URLSearchParams();
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.paymentTransactionId) params.append('paymentTransactionId', query.paymentTransactionId);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<RefundRecordDetails[]>(`/billing/refunds${qs}`);
  }

  async getCreditNotes(invoiceId?: string): Promise<CreditNoteDetails[]> {
    const qs = invoiceId ? `?invoiceId=${invoiceId}` : '';
    return this.request<CreditNoteDetails[]>(`/billing/credit-notes${qs}`);
  }

  async getDailyCollections(date?: string): Promise<DailyCollectionSummary> {
    const qs = date ? `?date=${date}` : '';
    return this.request<DailyCollectionSummary>(`/billing/summary/daily${qs}`);
  }

  // Reminders
  async createBillingReminder(data: CreateBillingReminderInput): Promise<any> {
    return this.request<any>('/billing/reminders', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getBillingReminders(query?: BillingReminderQuery): Promise<any[]> {
    const params = new URLSearchParams();
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.studentMembershipId) params.append('studentMembershipId', query.studentMembershipId);
    if (query?.invoiceId) params.append('invoiceId', query.invoiceId);
    if (query?.reminderType) params.append('reminderType', query.reminderType);
    if (query?.channel) params.append('channel', query.channel);
    if (query?.status) params.append('status', query.status);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any[]>(`/billing/reminders${qs}`);
  }

  async dispatchBillingReminder(reminderId: string): Promise<any> {
    return this.request<any>(`/billing/reminders/${reminderId}/dispatch`, {
      method: 'POST',
    });
  }

  // Payment Gateways & Checkout
  async getGatewayConfigs(): Promise<any[]> {
    return this.request<any[]>('/billing/gateways/configs');
  }

  async upsertGatewayConfig(data: UpsertPaymentGatewayConfigInput): Promise<any> {
    return this.request<any>('/billing/gateways/configs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async initiateCheckout(data: InitiateCheckoutInput): Promise<CheckoutSessionDetails> {
    return this.request<CheckoutSessionDetails>('/billing/gateways/checkout', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getWebhookEvents(query?: WebhookEventQuery): Promise<any[]> {
    const params = new URLSearchParams();
    if (query?.provider) params.append('provider', query.provider);
    if (query?.status) params.append('status', query.status);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any[]>(`/billing/gateways/webhooks${qs}`);
  }

  // Reconciliation
  async reconcilePayment(data: ReconcilePaymentInput): Promise<any> {
    return this.request<any>('/billing/gateways/reconcile', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getReconciliationList(query?: ReconciliationQuery): Promise<any[]> {
    const params = new URLSearchParams();
    if (query?.status) params.append('status', query.status);
    if (query?.provider) params.append('provider', query.provider);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any[]>(`/billing/gateways/reconciliation${qs}`);
  }

  // Media Assets
  async getMediaAssets(query?: MediaListQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.folderId) params.append('folderId', query.folderId);
    if (query?.unfiledOnly) params.append('unfiledOnly', 'true');
    if (query?.libraryCategory) params.append('libraryCategory', query.libraryCategory);
    if (query?.search) params.append('search', query.search);
    if (query?.mediaType) params.append('mediaType', query.mediaType);
    if (query?.mediaStatus) params.append('mediaStatus', query.mediaStatus);
    if (query?.sourceKind) params.append('sourceKind', query.sourceKind);
    if (query?.purpose) params.append('purpose', query.purpose);
    if (query?.includeArchived !== undefined) params.append('includeArchived', String(query.includeArchived));
    if (query?.includeShared !== undefined) params.append('includeShared', String(query.includeShared));
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/media${qs}`);
  }

  async getMediaAsset(id: string): Promise<any> {
    return this.request<any>(`/media/${id}`);
  }

  /** A PDF of the library; it has no public link. */
  async getMediaDocument(id: string): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (this.authToken) headers['Authorization'] = `Bearer ${this.authToken}`;
    if (this.tenantId) headers['X-Tenant-ID'] = this.tenantId;
    const res = await fetch(`${this.baseUrl}/media/${encodeURIComponent(id)}/file`, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error('This file could not be opened.');
    return res.blob();
  }

  async uploadMediaFile(data: UploadMediaFileInput): Promise<{
    fileName: string;
    fileSize: number;
    mimeType: string;
    storageKey: string;
    url: string;
    sha256Hash: string;
    durationSeconds?: number;
    durationMs?: number | null;
  }> {
    return this.request('/media/upload', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async uploadMediaFileMultipart(params: {
    file: File;
    mediaType: string;
    onProgress?: (percent: number) => void;
  }): Promise<{
    fileName: string;
    fileSize: number;
    mimeType: string;
    mediaType: string;
    storageKey: string;
    url: string;
    sha256Hash: string;
    durationSeconds?: number;
    durationMs?: number | null;
  }> {
    const formData = new FormData();
    formData.append('mediaType', params.mediaType);
    formData.append('file', params.file);

    const endpoint = `${this.baseUrl}/media/upload-multipart`;

    if (typeof XMLHttpRequest !== 'undefined' && params.onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint);
        if (this.authToken) xhr.setRequestHeader('Authorization', `Bearer ${this.authToken}`);
        if (this.tenantId) xhr.setRequestHeader('X-Tenant-ID', this.tenantId);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            params.onProgress?.(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
          }
        };

        xhr.onload = () => {
          let payload: any = null;
          try {
            payload = JSON.parse(xhr.responseText);
          } catch {
            // ignore
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(payload?.data ?? payload);
          } else {
            const msg = payload?.error?.message || payload?.message || `Upload failed (${xhr.status})`;
            reject(Object.assign(new Error(msg), { status: xhr.status }));
          }
        };

        xhr.onerror = () => reject(Object.assign(new Error('Network error during file upload'), { status: 0 }));
        xhr.send(formData);
      });
    }

    const headers: Record<string, string> = {};
    if (this.authToken) headers['Authorization'] = `Bearer ${this.authToken}`;
    if (this.tenantId) headers['X-Tenant-ID'] = this.tenantId;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: formData,
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = payload?.error?.message || payload?.message || `Upload failed (${res.status})`;
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return payload?.data ?? payload;
  }

  // Voiceover Studio (TTS)
  async getTtsVoices(): Promise<{
    provider: string;
    license: string;
    voices: TtsVoiceOption[];
  }> {
    return this.request('/media/tts/voices');
  }

  async generateTtsPreview(data: GenerateTtsInput): Promise<{
    audioDataUrl: string;
    mimeType: string;
    durationMs: number;
    durationSeconds: number;
    textHash: string;
    provider: string;
    cached: boolean;
    existingAssetId: string | null;
  }> {
    return this.request('/media/tts/generate', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async saveTtsAudio(data: SaveTtsAudioInput): Promise<{
    asset: any;
    reusedExisting: boolean;
  }> {
    return this.request('/media/tts/save', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async generateFunctionalCues(data:{texts:string[];language:'en-us'|'en-gb'|'hi'|'hinglish';voiceId:string;speed?:number}):Promise<{assets:Array<{text:string;mediaAssetId:string;durationMs:number;reused:boolean}>}> {
    return this.request('/media/tts/functional-cues',{method:'POST',body:JSON.stringify(data)});
  }

  async getMediaFolders(category:'VISUALS'|'VOICEOVERS'|'SUPPORTING_AUDIO'|'ELEMENTS'):Promise<any[]> {
    return this.request(`/media/library/folders?category=${category}`);
  }
  async createMediaFolder(input:{category:'VISUALS'|'VOICEOVERS'|'SUPPORTING_AUDIO'|'ELEMENTS';name:string;parentId?:string|null}):Promise<any> {
    return this.request('/media/library/folders',{method:'POST',body:JSON.stringify(input)});
  }
  async updateMediaFolder(id:string,input:{name?:string;parentId?:string|null}):Promise<any> {
    return this.request(`/media/library/folders/${id}`,{method:'PATCH',body:JSON.stringify(input)});
  }
  async moveMediaLibraryItem(input:{kind:'media'|'element';itemId:string;folderId:string|null;category:'VISUALS'|'VOICEOVERS'|'SUPPORTING_AUDIO'|'ELEMENTS'}):Promise<any> {
    return this.request('/media/library/folders/items/move',{method:'PATCH',body:JSON.stringify(input)});
  }

  // Reusable Element Templates
  async getElementTemplates(query?: ElementTemplateListQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.folderId) params.append('folderId', query.folderId);
    if (query?.unfiledOnly) params.append('unfiledOnly', 'true');
    if (query?.search) params.append('search', query.search);
    if (query?.elementType) params.append('elementType', query.elementType);
    if (query?.includeArchived !== undefined) params.append('includeArchived', String(query.includeArchived));
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/element-templates${qs}`);
  }

  async getPracticeActivities(query?: {folderId?:string;unfiledOnly?:boolean;search?:string;category?:string;asanaId?:string;includeArchived?:boolean;page?:number;limit?:number}): Promise<any> {
    const p=new URLSearchParams(); for(const [k,v] of Object.entries(query??{})) if(v!==undefined&&v!=='')p.set(k,String(v));
    return this.request<any>(`/practice-activities${p.size?`?${p}`:''}`);
  }
  async getPracticeActivity(id:string):Promise<any>{return this.request<any>(`/practice-activities/${id}`);}
  async createPracticeActivity(data:any):Promise<any>{return this.request<any>('/practice-activities',{method:'POST',body:JSON.stringify(data)});}
  async updatePracticeActivity(id:string,data:any):Promise<any>{return this.request<any>(`/practice-activities/${id}`,{method:'PATCH',body:JSON.stringify(data)});}
  async duplicatePracticeActivity(id:string):Promise<any>{return this.request<any>(`/practice-activities/${id}/duplicate`,{method:'POST'});}
  async archivePracticeActivity(id:string):Promise<any>{return this.request<any>(`/practice-activities/${id}`,{method:'DELETE'});}
  async getStudioFolders(kind?:'SEQUENCE'|'ASANA'):Promise<any>{return this.request<any>(`/studio-folders${kind?`?kind=${kind}`:''}`);}
  async createStudioFolder(input:{name:string;kind:'SEQUENCE'|'ASANA';parentId?:string|null}):Promise<any>{return this.request<any>('/studio-folders',{method:'POST',body:JSON.stringify(input)});}
  async renameStudioFolder(id:string,name:string):Promise<any>{return this.request<any>(`/studio-folders/${id}`,{method:'PATCH',body:JSON.stringify({name})});}
  async deleteStudioFolder(id:string):Promise<any>{return this.request<any>(`/studio-folders/${id}`,{method:'DELETE'});}
  async archiveSequenceV2(id:string):Promise<any>{return this.request<any>(`/sequences-v2/${id}`,{method:'DELETE'});}
  async getSequencesV2(search?:string,folderId?:string):Promise<any>{const p=new URLSearchParams();if(search)p.set('search',search);if(folderId)p.set('folderId',folderId);const q=p.toString();const value=await this.request<any>(`/sequences-v2${q?`?${q}`:''}`);return {data:value?.data??value};}
  async getSequenceV2(id:string):Promise<any>{const value=await this.request<any>(`/sequences-v2/${id}`);return {data:value?.data??value};}
  async createSequenceV2(data:any):Promise<any>{const value=await this.request<any>('/sequences-v2',{method:'POST',body:JSON.stringify(data)});return {data:value?.data??value};}
  async updateSequenceV2(id:string,data:any):Promise<any>{const value=await this.request<any>(`/sequences-v2/${id}`,{method:'PATCH',body:JSON.stringify(data)});return {data:value?.data??value};}
  async duplicateSequenceV2(id:string):Promise<any>{return this.request<any>(`/sequences-v2/${id}/duplicate`,{method:'POST'});}
  async publishSequenceV2(id:string):Promise<any>{return this.request<any>(`/sequences-v2/${id}/publish`,{method:'POST'});}
  async createConductorV2Session(sequenceVersionId:string):Promise<any>{return this.request<any>('/conductor-v2/sessions',{method:'POST',body:JSON.stringify({sequenceVersionId})});}
  async launchConductorV2ForClassSession(classSessionId:string):Promise<any>{return this.request<any>(`/conductor-v2/sessions/for-class/${encodeURIComponent(classSessionId)}`,{method:'POST'});}
  async getConductorV2Session(id:string,display=false):Promise<any>{return this.request<any>(`/conductor-v2/sessions/${id}${display?'/display':''}`);}
  async actConductorV2Session(id:string,action:string,positionMs?:number,deltaMs?:number):Promise<any>{return this.request<any>(`/conductor-v2/sessions/${id}`,{method:'PATCH',body:JSON.stringify({action,positionMs,deltaMs})});}
  async getStudentV2Dashboard(studentToken?: string): Promise<any> {
    return this.request<any>('/public/student-portal/v2-dashboard', studentToken ? { headers: { Authorization: `Bearer ${studentToken}` } } : undefined);
  }
  async getStudentSelfProfile(studentToken: string): Promise<import('@yogaos/contracts').StudentSelfProfile> {
    return this.request('/public/student-portal/profile', { headers: { Authorization: `Bearer ${studentToken}` } });
  }
  /** `photo` is a data URL; null removes the photo. */
  async setStudentPhoto(studentToken: string, photo: string | null): Promise<void> {
    await this.request('/public/student-portal/profile/photo', { method: 'PUT', body: JSON.stringify({ photo }), headers: { Authorization: `Bearer ${studentToken}` } });
  }
  async updateStudentSelfProfile(payload: Record<string, any>, studentToken?: string): Promise<any> {
    return this.request<any>(
      '/public/student-portal/profile',
      studentToken
        ? { method: 'PATCH', body: JSON.stringify(payload), headers: { Authorization: `Bearer ${studentToken}` } }
        : { method: 'PATCH', body: JSON.stringify(payload) }
    );
  }
  async getDelegatedStudentDashboard(studentId: string): Promise<any> { return this.request<any>(`/students/${encodeURIComponent(studentId)}/dashboard`); }
  /** A read-only session on the student's own dashboard, for the studio owner. */
  async openStudentDashboardView(studentId: string): Promise<{ token: string; academyJourney: 'student' | 'training'; fullName: string; expiresAt: string }> { return this.request(`/students/${encodeURIComponent(studentId)}/dashboard-view`, { method: 'POST' }); }
  async setOwnerStudentPassword(studentId: string, input: import('@yogaos/contracts').OwnerStudentPasswordInput): Promise<import('@yogaos/contracts').OwnerStudentPasswordResult> {
    return this.request(`/students/${encodeURIComponent(studentId)}/login-access/password`, { method: 'POST', body: JSON.stringify(input) });
  }

  async getStudentLoginAccess(studentId: string): Promise<any> {
    return this.request<any>(`/students/${encodeURIComponent(studentId)}/login-access`);
  }
  async startStudentActivation(studentId: string): Promise<any> {
    return this.request<any>(`/students/${encodeURIComponent(studentId)}/activation/start`, { method: 'POST' });
  }
  async initiateStudentPinReset(studentId: string): Promise<any> {
    return this.request<any>(`/students/${encodeURIComponent(studentId)}/pin-reset/initiate`, { method: 'POST' });
  }
  async completeStudentActivation(payload: { token: string; pinOrPassword: string }): Promise<any> {
    return this.request<any>('/public/student-auth/activate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  async studentEmailLogin(payload: { email: string; password: string; studioSlug?: string }): Promise<any> {
    return this.request<any>('/public/student-auth/email-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  async provisionLocalTestStudentLogin(studentId: string, payload?: { email?: string }): Promise<any> {
    return this.request<any>(`/students/${encodeURIComponent(studentId)}/local-test-login`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  }
  async unifiedLogin(payload: { email: string; password: string; currentApp?: 'MANAGEMENT' | 'ACADEMY' }): Promise<any> {
    return this.request<any>('/auth/unified-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  async selectUnifiedWorkspace(payload: { selectionToken: string; choiceId: string; currentApp?: 'MANAGEMENT' | 'ACADEMY' }): Promise<any> {
    return this.request<any>('/auth/unified-login/select', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  async exchangeAuthHandoff(payload: { handoffCode: string; expectedApp: 'MANAGEMENT' | 'ACADEMY' }): Promise<any> {
    return this.request<any>('/auth/exchange-handoff', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  async getEnrolledStudentVideoAccess(sessionId: string, studentToken?: string): Promise<OnlineClassAccess> {
    return this.request<OnlineClassAccess>(
      `/public/student-portal/sessions/${encodeURIComponent(sessionId)}/video-token`,
      studentToken
        ? { method: 'POST', headers: { Authorization: `Bearer ${studentToken}` } }
        : { method: 'POST' }
    );
  }
  async confirmStudentClassJoin(sessionId: string, studentToken: string): Promise<any> {
    return this.request<any>(`/public/student-portal/sessions/${encodeURIComponent(sessionId)}/confirm-join`, { method: 'POST', headers: { Authorization: `Bearer ${studentToken}` } });
  }
  async getStudentSessionSequence(sessionId: string, studentToken?: string): Promise<any> {
    return this.request<any>(
      `/public/student-portal/sessions/${encodeURIComponent(sessionId)}/sequence`,
      studentToken ? { headers: { Authorization: `Bearer ${studentToken}` } } : undefined
    );
  }
  async getStudentLivePresentation(sessionId: string, studentToken?: string): Promise<any> {
    return this.request<any>(
      `/public/student-portal/sessions/${encodeURIComponent(sessionId)}/live-presentation`,
      studentToken ? { headers: { Authorization: `Bearer ${studentToken}` } } : undefined
    );
  }

  async getElementTemplate(id: string): Promise<any> {
    return this.request<any>(`/element-templates/${id}`);
  }

  async createElementTemplate(data: CreateElementTemplateInput): Promise<any> {
    return this.request<any>('/element-templates', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateElementTemplate(id: string, data: UpdateElementTemplateInput): Promise<any> {
    return this.request<any>(`/element-templates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async duplicateElementTemplate(id: string): Promise<any> {
    return this.request<any>(`/element-templates/${id}/duplicate`, {
      method: 'POST',
    });
  }

  async archiveElementTemplate(id: string): Promise<any> {
    return this.request<any>(`/element-templates/${id}`, {
      method: 'DELETE',
    });
  }

  async createMediaAsset(data: CreateMediaAssetInput): Promise<any> {
    return this.request<any>('/media', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMediaAsset(id: string, data: UpdateMediaAssetInput): Promise<any> {
    return this.request<any>(`/media/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async replaceMediaAsset(id: string, data: ReplaceMediaAssetInput): Promise<any> {
    return this.request<any>(`/media/${id}/replace`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async archiveMediaAsset(id: string): Promise<any> {
    return this.request<any>(`/media/${id}`, {
      method: 'DELETE',
    });
  }

  async getDashboardOperations(
    query?: DashboardOperationsQuery
  ): Promise<DashboardOperationsData> {
    const params = new URLSearchParams();
    if (query?.branchId) params.set('branchId', query.branchId);
    if (query?.startDate) params.set('startDate', query.startDate);
    if (query?.endDate) params.set('endDate', query.endDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<DashboardOperationsData>(`/dashboard/operations${qs}`);
  }

  async getDashboardAnalytics(query: { range?: DashboardAnalyticsQuery['range']; branchId?: string } = {}): Promise<DashboardAnalytics> {
    const params = new URLSearchParams();
    if (query.range) params.set('range', query.range);
    if (query.branchId) params.set('branchId', query.branchId);
    return this.request<DashboardAnalytics>(`/dashboard/analytics?${params.toString()}`);
  }

  async retryBillingReminder(reminderId: string): Promise<any> {
    return this.request<any>(`/billing/reminders/${reminderId}/retry`, {
      method: 'POST',
    });
  }

  // Payroll & Student Fee Ledger
  async getPayrollOverview(query?: {
    periodStart?: string;
    periodEnd?: string;
  }): Promise<PayrollOverviewResponse> {
    const params = new URLSearchParams();
    if (query?.periodStart) params.set('periodStart', query.periodStart);
    if (query?.periodEnd) params.set('periodEnd', query.periodEnd);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<PayrollOverviewResponse>(`/payroll/overview${qs}`);
  }

  async getMyInstructorPayroll(): Promise<MyInstructorPayrollResponse> {
    return this.request<MyInstructorPayrollResponse>('/payroll/my-payouts');
  }

  async updateTeacherCompensation(
    instructorId: string,
    data: UpdateInstructorCompensationRequest
  ): Promise<any> {
    return this.request(`/payroll/teachers/${instructorId}/compensation`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async createTeacherPayout(data: CreateTeacherPayoutRequest): Promise<TeacherPayoutDetails> {
    return this.request<TeacherPayoutDetails>('/payroll/teachers/payouts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async markTeacherPayoutPaid(
    payoutId: string,
    data: MarkTeacherPayoutPaidRequest
  ): Promise<TeacherPayoutDetails> {
    return this.request<TeacherPayoutDetails>(`/payroll/teachers/payouts/${payoutId}/pay`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Cancels an unpaid payslip so a corrected one can be made. */
  async cancelTeacherPayout(payoutId: string): Promise<TeacherPayoutDetails> {
    return this.request<TeacherPayoutDetails>(`/payroll/teachers/payouts/${payoutId}/cancel`, { method: 'POST' });
  }

  async createStudentFeeChallan(data: CreateStudentFeeChallanRequest): Promise<any> {
    return this.request('/payroll/students/fee-challan', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async collectStudentFee(data: CollectStudentFeeRequest): Promise<any> {
    return this.request('/payroll/students/collect', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }
  // Public Studio Website & Owner Website Builder (Phase 6 Part 1)
  async getOwnerWebsiteState(): Promise<OwnerStudioWebsiteState> {
    return this.request<OwnerStudioWebsiteState>('/website');
  }

  async getOwnerWebsitePreview(): Promise<PublicStudioWebsitePayload> {
    return this.request<PublicStudioWebsitePayload>('/website/preview');
  }

  async saveWebsiteDraft(config: StudioWebsiteConfig): Promise<OwnerStudioWebsiteState> {
    return this.request<OwnerStudioWebsiteState>('/website/draft', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  }

  async publishWebsite(): Promise<OwnerStudioWebsiteState> {
    return this.request<OwnerStudioWebsiteState>('/website/publish', {
      method: 'POST',
    });
  }

  async restoreWebsiteDraft(): Promise<OwnerStudioWebsiteState> {
    return this.request<OwnerStudioWebsiteState>('/website/restore-draft', {
      method: 'POST',
    });
  }

  async getLatestPublishedWebsite(): Promise<PublicStudioWebsitePayload> {
    return this.request<PublicStudioWebsitePayload>('/public/website');
  }

  async getPublicWebsite(slug: string): Promise<PublicStudioWebsitePayload> {
    return this.request<PublicStudioWebsitePayload>(`/public/website/${encodeURIComponent(slug)}`);
  }

  async getPublicWebsiteBatch(
    slug: string,
    batchId: string
  ): Promise<{
    studio: { id: string; name: string; slug: string; currency: string; timezone: string };
    batch: PublicWebsiteBatchSummary;
  }> {
    return this.request(
      `/public/website/${encodeURIComponent(slug)}/batches/${encodeURIComponent(batchId)}`
    );
  }

  async submitPublicWebsiteInquiry(
    slug: string,
    payload: PublicWebsiteInquiryRequest
  ): Promise<{ id: string; receivedAt: string; message: string }> {
    return this.request(`/public/website/${encodeURIComponent(slug)}/inquiries`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Public Batch Registration, Checkout, Receipts & Owner Review (Phase 6 Part 2)
  async registerForPublicBatch(
    slug: string,
    batchId: string,
    payload: CreatePublicRegistrationRequest | CreateStudentRegistrationRequest,
    /** Set when a student is signed in, so the class goes to their own account. */
    studentToken?: string
  ): Promise<PublicRegistrationResponse> {
    return this.request<PublicRegistrationResponse>(
      `/public/website/${encodeURIComponent(slug)}/batches/${encodeURIComponent(batchId)}/register`,
      {
        method: 'POST',
        ...(studentToken ? { headers: { Authorization: `Bearer ${studentToken}` } } : {}),
        body: JSON.stringify(payload),
      }
    );
  }

  async getPublicRegistrationStatus(
    slug: string,
    reference: string
  ): Promise<PublicRegistrationResponse> {
    return this.request<PublicRegistrationResponse>(
      `/public/website/${encodeURIComponent(slug)}/registrations/${encodeURIComponent(reference)}`
    );
  }

  async getPublicRegistrationReceipt(
    slug: string,
    reference: string
  ): Promise<PublicReceiptResponse> {
    return this.request<PublicReceiptResponse>(
      `/public/website/${encodeURIComponent(slug)}/registrations/${encodeURIComponent(reference)}/receipt`
    );
  }

  async submitSandboxCheckout(
    slug: string,
    reference: string,
    payload: SandboxPaymentActionRequest
  ): Promise<PublicRegistrationResponse> {
    return this.request<PublicRegistrationResponse>(
      `/public/website/${encodeURIComponent(slug)}/registrations/${encodeURIComponent(reference)}/sandbox-checkout`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async listOwnerWebsiteRegistrations(): Promise<OwnerRegistrationSummary[]> {
    return this.request<OwnerRegistrationSummary[]>('/website/registrations');
  }

  async reviewOwnerWebsiteRegistration(
    id: string,
    payload: OwnerReviewRegistrationRequest
  ): Promise<any> {
    return this.request(`/website/registrations/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async refundOwnerWebsiteRegistration(
    id: string,
    payload: OwnerRefundRegistrationRequest
  ): Promise<any> {
    return this.request(`/website/registrations/${encodeURIComponent(id)}/refund`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Phase 7: Student Experience & Engagement
  async getEngagementSettings(): Promise<EngagementSettings> {
    return this.request<EngagementSettings>('/engagement/settings');
  }

  async updateEngagementSettings(payload: Partial<EngagementSettings>): Promise<EngagementSettings> {
    return this.request<EngagementSettings>('/engagement/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async updateBranchLocationSettings(
    branchId: string,
    payload: UpdateBranchLocationSettingsRequest
  ): Promise<any> {
    return this.request(`/engagement/branches/${encodeURIComponent(branchId)}/location`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async listLocationExceptions(): Promise<LocationExceptionView[]> {
    return this.request<LocationExceptionView[]>('/engagement/location-exceptions');
  }

  async resolveLocationException(
    id: string,
    payload: ResolveLocationExceptionRequest
  ): Promise<any> {
    return this.request(`/engagement/location-exceptions/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getStaffStudentEngagement(studentId: string): Promise<StudentEngagementBundle> {
    return this.request<StudentEngagementBundle>(`/engagement/students/${encodeURIComponent(studentId)}`);
  }

  async getStudentEngagementBundle(studentToken: string): Promise<StudentEngagementBundle> {
    return this.request<StudentEngagementBundle>('/public/student-portal/engagement', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
  }

  async createStudentPracticeLog(
    studentToken: string,
    payload: CreatePracticeLogRequest
  ): Promise<any> {
    return this.request('/public/student-portal/engagement/practice-logs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify(payload),
    });
  }

  async performStudentLocationCheckIn(
    studentToken: string,
    sessionId: string,
    payload: LocationCheckInRequest
  ): Promise<LocationCheckInResult> {
    return this.request<LocationCheckInResult>(
      `/public/student-portal/engagement/sessions/${encodeURIComponent(sessionId)}/location-check-in`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify(payload),
      }
    );
  }

  // Phase 9: Unified Studio Finance & Revenue Management
  async getFinanceDashboard(query?: FinanceQuery): Promise<FinanceDashboardResponse> {
    const params = new URLSearchParams();
    if (query?.dateFrom) params.append('dateFrom', query.dateFrom);
    if (query?.dateTo) params.append('dateTo', query.dateTo);
    if (query?.branchId) params.append('branchId', query.branchId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<FinanceDashboardResponse>(`/finance/dashboard${qs}`);
  }

  async recordOfflineFinancePayment(payload: RecordOfflinePaymentRequest): Promise<any> {
    return this.request('/finance/offline-payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Reports
  private reportsPath(path: string, query?: ReportsQuery) {
    const params = new URLSearchParams(Object.entries(query ?? {}).filter((e): e is [string, string] => !!e[1]));
    return `/reports/${path}${params.size ? `?${params}` : ''}`;
  }

  async getReportsOverview(query?: ReportsQuery): Promise<ReportsOverviewResponse> {
    return this.request<ReportsOverviewResponse>(this.reportsPath('overview', query));
  }

  /** CSV file of one report, or of all reports together. */
  async getReportCsv(key: ReportKey | 'all', query?: ReportsQuery): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (this.authToken) headers['Authorization'] = `Bearer ${this.authToken}`;
    if (this.tenantId) headers['X-Tenant-ID'] = this.tenantId;
    const res = await fetch(`${this.baseUrl}${this.reportsPath(`export/${key}`, query)}`, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message || 'The file could not be downloaded.');
    return res.blob();
  }
}

let clientInstance: ApiClient | null = null;

export function getApiClient(
  baseUrl: string = (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) ? process.env.NEXT_PUBLIC_API_URL : 'http://localhost:4000/v1'
): ApiClient {
  const normalized = baseUrl.replace(/\/$/, '');
  if (!clientInstance || clientInstance.getBaseUrl() !== normalized) {
    clientInstance = new ApiClient({ baseUrl: normalized });
  }
  return clientInstance;
}

export async function downloadInvoicePdf(path: string, token: string, filename: string, tenantId?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (tenantId) headers['X-Tenant-ID'] = tenantId;
  const response = await fetch(`${getApiClient().getBaseUrl()}${path}`, { headers, cache: 'no-store', credentials: 'omit' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message || body?.message || `PDF download failed (${response.status})`);
  }
  const blob = await response.blob();
  if (blob.type !== 'application/pdf' || blob.size < 5) throw new Error('Invoice PDF was not returned');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `invoice-${filename.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
