import {
  HealthCheckResponse,
  HealthCheckResponseSchema,
  RegisterRequest,
  LoginRequest,
  AuthResponse,
  AuthResponseSchema,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  CreateOrganizationRequest,
  OrganizationDetails,
  MembershipSummary,
  OrganizationMemberDetails,
  InviteMemberRequest,
  ProvisionMemberRequest,
  UpdateMemberStatusRequest,
  AuditLogListQuery,
  CreateTenantRoleRequest,
  UpdateTenantRoleRequest,
  TenantRoleDetails,
  PublicStudioInfo,
  PublicTrialInquiryRequest,
  CreateBranchRequest,
  UpdateBranchRequest,
  BranchDetails,
  CreateRoomRequest,
  UpdateRoomRequest,
  RoomDetails,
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
  StudentTokenLoginInput,
  StudentBuyPlanInput,
  StudentPortalDashboard,
  CreateLeadRequest,
  UpdateLeadRequest,
  LeadDetails,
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
  CreateMakeupSessionRequest,
  SessionDetails,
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
  JoinWaitlistRequest,
  WaitlistEntryDetails,
  MarkAttendanceRequest,
  AttendanceRecordDetails,
  SessionRoster,
  PublicJoinInfo,
  OnlineClassAccess,
  CreateMembershipPlanRequest,
  UpdateMembershipPlanRequest,
  MembershipPlanDetails,
  MembershipPlanListQuery,
  AssignStudentMembershipRequest,
  FreezeMembershipRequest,
  CancelMembershipRequest,
  StudentMembershipDetails,
  StudentMembershipListQuery,
  CreditLedgerEntryDetails,
  ManualCreditAdjustmentRequest,
  CreditLedgerListQuery,
  CheckBookingEligibilityQuery,
  MembershipEligibilityResult,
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
  UpcomingRenewalsQuery,
  RenewMembershipInput,
  MembershipRenewalResult,
  CreateBillingReminderInput,
  BillingReminderQuery,
  UpsertPaymentGatewayConfigInput,
  InitiateCheckoutInput,
  CheckoutSessionDetails,
  WebhookEventQuery,
  ReconcilePaymentInput,
  ReconciliationQuery,
  CreateAsanaInput,
  UpdateAsanaInput,
  AsanaListQuery,
  AssociateAsanaMediaInput,
  CreateMediaAssetInput,
  UploadMediaFileInput,
  UpdateMediaAssetInput,
  ReplaceMediaAssetInput,
  MediaListQuery,
  GenerateTtsInput,
  SaveTtsAudioInput,
  TtsVoiceOption,
  CreateSequenceInput,
  UpdateSequenceInput,
  SequenceListQuery,
  ReorderSequenceStepsInput,
  PublishSequenceInput,
  SequenceStepInput,
  InitConductorSessionInput,
  ConductorActionInput,
  ConductorSessionState,
  ConductorSessionMediaManifest,
  PrepareConductorSessionInput,
  ConductorBatchSyncInput,
  ConductorBatchSyncResponse,
  ConductorRecoveryResponse,
  ConductorRecoverSessionInput,
  ConductorSessionHistoryFilter,
  ConductorSessionHistoryResponse,
  ConductorExecutionEventDetail,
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
} from '@yogaos/timeline-engine';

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

  async resetPassword(data: ResetPasswordRequest): Promise<{ message: string }> {
    return this.request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createOrganization(data: CreateOrganizationRequest): Promise<OrganizationDetails> {
    this.setTenantId(undefined);
    return this.request<OrganizationDetails>('/organizations', {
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

  async inviteMember(
    data: InviteMemberRequest
  ): Promise<{ invitationId: string; inviteToken: string; status: string }> {
    return this.request('/organizations/members/invite', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async provisionMember(data: ProvisionMemberRequest): Promise<OrganizationMemberDetails> {
    return this.request<OrganizationMemberDetails>('/organizations/members/provision', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async acceptInvite(token: string): Promise<{ tenantId: string; role: string; customRoleId?: string | null }> {
    return this.request('/organizations/members/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token }),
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

  async submitPublicTrial(
    slug: string,
    data: PublicTrialInquiryRequest
  ): Promise<{ leadId: string; status: string; message: string }> {
    return this.request(`/public/studios/${encodeURIComponent(slug)}/trial-inquiry`, {
      method: 'POST',
      body: JSON.stringify(data),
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
  // Rooms
  // --------------------------------------------------------------------------
  async getRooms(branchId?: string): Promise<RoomDetails[]> {
    const query = branchId ? `?branchId=${branchId}` : '';
    return this.request<RoomDetails[]>(`/rooms${query}`);
  }

  async createRoom(data: CreateRoomRequest): Promise<RoomDetails> {
    return this.request<RoomDetails>('/rooms', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateRoom(id: string, data: UpdateRoomRequest): Promise<RoomDetails> {
    return this.request<RoomDetails>(`/rooms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteRoom(id: string): Promise<void> {
    return this.request<void>(`/rooms/${id}`, { method: 'DELETE' });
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

  async loginStudentWithToken(data: StudentTokenLoginInput): Promise<{
    token: string;
    student: { id: string; fullName: string; mobilePhone: string; email: string | null };
    studio: { id: string; name: string; slug: string; timezone: string };
  }> {
    return this.request('/public/student-auth/token-login', {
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

  async requestMembershipPlanAsStudent(
    studentToken: string,
    membershipPlanId: string
  ): Promise<StudentPortalDashboard> {
    return this.request<StudentPortalDashboard>('/public/student-portal/request-plan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ membershipPlanId }),
    });
  }

  async buyPlanAsStudent(
    studentToken: string,
    input: StudentBuyPlanInput
  ): Promise<StudentPortalDashboard> {
    return this.request<StudentPortalDashboard>('/public/student-portal/buy-plan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify(input),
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
    if (query?.status) params.set('status', query.status);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/classes/batches${qs}`);
  }

  async getBatch(id: string): Promise<BatchDetails> {
    return this.request<BatchDetails>(`/classes/batches/${id}`);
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

  async joinWaitlist(data: JoinWaitlistRequest): Promise<WaitlistEntryDetails> {
    return this.request<WaitlistEntryDetails>('/bookings/waitlist', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async cancelWaitlist(id: string): Promise<void> {
    return this.request<void>(`/bookings/waitlist/${id}/cancel`, {
      method: 'POST',
    });
  }

  async promoteWaitlistEntry(id: string): Promise<BookingDetails> {
    return this.request<BookingDetails>(`/bookings/waitlist/${id}/promote`, {
      method: 'POST',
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

  // Memberships & Plans
  async getMembershipPlans(query?: MembershipPlanListQuery): Promise<MembershipPlanDetails[]> {
    const params = new URLSearchParams();
    if (query?.planType) params.append('planType', query.planType);
    if (query?.isActive !== undefined) params.append('isActive', String(query.isActive));
    if (query?.search) params.append('search', query.search);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<MembershipPlanDetails[]>(`/memberships/plans${qs}`);
  }

  async getMembershipPlan(id: string): Promise<MembershipPlanDetails> {
    return this.request<MembershipPlanDetails>(`/memberships/plans/${id}`);
  }

  async createMembershipPlan(data: CreateMembershipPlanRequest): Promise<MembershipPlanDetails> {
    return this.request<MembershipPlanDetails>('/memberships/plans', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMembershipPlan(id: string, data: UpdateMembershipPlanRequest): Promise<MembershipPlanDetails> {
    return this.request<MembershipPlanDetails>(`/memberships/plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async archiveMembershipPlan(id: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/memberships/plans/${id}`, {
      method: 'DELETE',
    });
  }

  async assignStudentMembership(data: AssignStudentMembershipRequest): Promise<StudentMembershipDetails> {
    return this.request<StudentMembershipDetails>('/memberships/student-memberships', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getStudentMemberships(query?: StudentMembershipListQuery): Promise<StudentMembershipDetails[]> {
    const params = new URLSearchParams();
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.status) params.append('status', query.status);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<StudentMembershipDetails[]>(`/memberships/student-memberships${qs}`);
  }

  async getStudentMembership(id: string): Promise<StudentMembershipDetails> {
    return this.request<StudentMembershipDetails>(`/memberships/student-memberships/${id}`);
  }

  async freezeStudentMembership(id: string, data: FreezeMembershipRequest): Promise<StudentMembershipDetails> {
    return this.request<StudentMembershipDetails>(`/memberships/student-memberships/${id}/freeze`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async unfreezeStudentMembership(id: string): Promise<StudentMembershipDetails> {
    return this.request<StudentMembershipDetails>(`/memberships/student-memberships/${id}/unfreeze`, {
      method: 'POST',
    });
  }

  async cancelStudentMembership(id: string, data: CancelMembershipRequest): Promise<StudentMembershipDetails> {
    return this.request<StudentMembershipDetails>(`/memberships/student-memberships/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getCreditLedger(query?: CreditLedgerListQuery): Promise<CreditLedgerEntryDetails[]> {
    const params = new URLSearchParams();
    if (query?.studentMembershipId) params.append('studentMembershipId', query.studentMembershipId);
    if (query?.studentId) params.append('studentId', query.studentId);
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<CreditLedgerEntryDetails[]>(`/memberships/credit-ledger${qs}`);
  }

  async adjustCreditsManually(membershipId: string, data: ManualCreditAdjustmentRequest): Promise<CreditLedgerEntryDetails> {
    return this.request<CreditLedgerEntryDetails>(`/memberships/student-memberships/${membershipId}/adjust-credits`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async checkStudentEligibility(studentId: string, sessionInstanceId: string): Promise<MembershipEligibilityResult> {
    return this.request<MembershipEligibilityResult>(`/memberships/eligibility?studentId=${studentId}&sessionInstanceId=${sessionInstanceId}`);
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

  // Renewals
  async getUpcomingRenewals(query?: UpcomingRenewalsQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.daysAhead !== undefined) params.append('daysAhead', String(query.daysAhead));
    if (query?.status) params.append('status', query.status);
    if (query?.branchId) params.append('branchId', query.branchId);
    if (query?.includeExpired !== undefined) params.append('includeExpired', String(query.includeExpired));
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/billing/renewals/upcoming${qs}`);
  }

  async renewMembership(data: RenewMembershipInput): Promise<MembershipRenewalResult> {
    return this.request<MembershipRenewalResult>('/billing/renewals', {
      method: 'POST',
      body: JSON.stringify(data),
    });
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

  // Asanas
  async getAsanas(query?: AsanaListQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.search) params.append('search', query.search);
    if (query?.category) params.append('category', query.category);
    if (query?.difficulty) params.append('difficulty', query.difficulty);
    if (query?.status) params.append('status', query.status);
    if (query?.includeShared !== undefined) params.append('includeShared', String(query.includeShared));
    if (query?.onlyCustom !== undefined) params.append('onlyCustom', String(query.onlyCustom));
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/asanas${qs}`);
  }

  async getAsana(id: string): Promise<any> {
    return this.request<any>(`/asanas/${id}`);
  }

  async createAsana(data: CreateAsanaInput): Promise<any> {
    return this.request<any>('/asanas', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateAsana(id: string, data: UpdateAsanaInput): Promise<any> {
    return this.request<any>(`/asanas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async archiveAsana(id: string): Promise<any> {
    return this.request<any>(`/asanas/${id}`, {
      method: 'DELETE',
    });
  }

  async associateAsanaMedia(asanaId: string, data: AssociateAsanaMediaInput): Promise<any> {
    return this.request<any>(`/asanas/${asanaId}/media`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async removeAsanaMedia(asanaId: string, mediaAssetId: string): Promise<any> {
    return this.request<any>(`/asanas/${asanaId}/media/${mediaAssetId}`, {
      method: 'DELETE',
    });
  }

  async seedClassicalAsanas(): Promise<any> {
    return this.request<any>('/asanas/seed', {
      method: 'POST',
    });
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
  async getConductorV2Session(id:string,display=false):Promise<any>{return this.request<any>(`/conductor-v2/sessions/${id}${display?'/display':''}`);}
  async actConductorV2Session(id:string,action:string,positionMs?:number,deltaMs?:number):Promise<any>{return this.request<any>(`/conductor-v2/sessions/${id}`,{method:'PATCH',body:JSON.stringify({action,positionMs,deltaMs})});}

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

  // --------------------------------------------------------------------------
  // Instructor Sequence Builder (P15)
  // --------------------------------------------------------------------------
  async getSequences(query?: SequenceListQuery): Promise<any> {
    const params = new URLSearchParams();
    if (query?.search) params.append('search', query.search);
    if (query?.targetLevel) params.append('targetLevel', query.targetLevel);
    if (query?.status) params.append('status', query.status);
    if (query?.isStudioTemplate !== undefined) params.append('isStudioTemplate', String(query.isStudioTemplate));
    if (query?.page) params.append('page', String(query.page));
    if (query?.limit) params.append('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/sequences${qs}`);
  }

  async getSequence(id: string): Promise<any> {
    return this.request<any>(`/sequences/${id}`);
  }

  async createSequence(data: CreateSequenceInput): Promise<any> {
    return this.request<any>('/sequences', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSequence(id: string, data: UpdateSequenceInput): Promise<any> {
    return this.request<any>(`/sequences/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async duplicateSequence(id: string): Promise<any> {
    return this.request<any>(`/sequences/${id}/duplicate`, {
      method: 'POST',
    });
  }

  async publishSequence(id: string, data?: PublishSequenceInput): Promise<any> {
    return this.request<any>(`/sequences/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
    });
  }

  async archiveSequence(id: string): Promise<any> {
    return this.request<any>(`/sequences/${id}`, {
      method: 'DELETE',
    });
  }

  async addSequenceStep(sequenceId: string, data: SequenceStepInput): Promise<any> {
    return this.request<any>(`/sequences/${sequenceId}/steps`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSequenceStep(sequenceId: string, stepId: string, data: Partial<SequenceStepInput>): Promise<any> {
    return this.request<any>(`/sequences/${sequenceId}/steps/${stepId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteSequenceStep(sequenceId: string, stepId: string): Promise<any> {
    return this.request<any>(`/sequences/${sequenceId}/steps/${stepId}`, {
      method: 'DELETE',
    });
  }

  async reorderSequenceSteps(sequenceId: string, data: ReorderSequenceStepsInput): Promise<any> {
    return this.request<any>(`/sequences/${sequenceId}/steps/reorder`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // P16: Automated Class Conductor
  // --------------------------------------------------------------------------
  async initConductorSession(data: InitConductorSessionInput): Promise<ConductorSessionState> {
    return this.request<ConductorSessionState>('/conductor/sessions/init', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getConductorSession(sessionInstanceId: string): Promise<ConductorSessionState> {
    return this.request<ConductorSessionState>(`/conductor/sessions/${sessionInstanceId}`);
  }

  async sendConductorAction(sessionInstanceId: string, action: ConductorActionInput): Promise<ConductorSessionState> {
    return this.request<ConductorSessionState>(`/conductor/sessions/${sessionInstanceId}/action`, {
      method: 'POST',
      body: JSON.stringify(action),
    });
  }

  // --------------------------------------------------------------------------
  // P17: Offline-First Media Manifest & Preparation
  // --------------------------------------------------------------------------
  async getConductorMediaManifest(sessionInstanceId: string): Promise<ConductorSessionMediaManifest> {
    return this.request<ConductorSessionMediaManifest>(`/conductor/sessions/${sessionInstanceId}/media-manifest`);
  }

  async submitConductorPreparation(
    sessionInstanceId: string,
    data: PrepareConductorSessionInput
  ): Promise<ConductorSessionState> {
    return this.request<ConductorSessionState>(`/conductor/sessions/${sessionInstanceId}/prepare`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // --------------------------------------------------------------------------
  // P18: Recovery, Event Sync & Session History
  // --------------------------------------------------------------------------
  async syncConductorEvents(
    sessionInstanceId: string,
    data: ConductorBatchSyncInput
  ): Promise<ConductorBatchSyncResponse> {
    return this.request<ConductorBatchSyncResponse>(`/conductor/sessions/${sessionInstanceId}/events/sync`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getConductorRecoveryState(sessionInstanceId: string): Promise<ConductorRecoveryResponse> {
    return this.request<ConductorRecoveryResponse>(`/conductor/sessions/${sessionInstanceId}/recovery`);
  }

  async recoverConductorSession(
    sessionInstanceId: string,
    data: ConductorRecoverSessionInput
  ): Promise<ConductorSessionState> {
    return this.request<ConductorSessionState>(`/conductor/sessions/${sessionInstanceId}/recover`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getConductorSessionHistory(
    query?: ConductorSessionHistoryFilter
  ): Promise<ConductorSessionHistoryResponse> {
    const params = new URLSearchParams();
    if (query?.status) params.set('status', query.status);
    if (query?.instructorId) params.set('instructorId', query.instructorId);
    if (query?.limit !== undefined) params.set('limit', String(query.limit));
    if (query?.offset !== undefined) params.set('offset', String(query.offset));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<ConductorSessionHistoryResponse>(`/conductor/history${qs}`);
  }

  async getConductorSessionEvents(sessionInstanceId: string): Promise<ConductorExecutionEventDetail[]> {
    return this.request<ConductorExecutionEventDetail[]>(`/conductor/sessions/${sessionInstanceId}/events`);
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
