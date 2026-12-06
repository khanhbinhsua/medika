import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
// pg trả numeric dạng string (giữ nguyên độ chính xác); ghi vào chấp nhận
// number|string, hoặc bỏ trống (undefined) khi cột có DEFAULT.
type Numeric = ColumnType<string, number | string | undefined, number | string>;

export type UserStatus = 'active' | 'suspended' | 'disabled';
export type PatientStatus = 'active' | 'inactive' | 'deceased' | 'merged';
export type AppointmentStatus =
  | 'scheduled' | 'confirmed' | 'checked_in' | 'in_progress'
  | 'completed' | 'cancelled' | 'no_show';
export type PrescriptionStatus = 'active' | 'completed' | 'cancelled' | 'expired';
export type SeverityLevel = 'mild' | 'moderate' | 'severe' | 'life_threatening';
export type ConsentType = 'treatment' | 'privacy_notice' | 'data_sharing' | 'research' | 'marketing';
export type AuditOutcome = 'success' | 'failure' | 'denied';
export type KeyStatus = 'active' | 'rotating' | 'retired' | 'destroyed';

export interface RolesTable {
  id: Generated<string>;
  name: string;
  description: Generated<string>;
  is_system: Generated<boolean>;
  created_at: Timestamp;
}

export interface PermissionsTable {
  id: Generated<string>;
  code: string;
  description: Generated<string>;
}

export interface RolePermissionsTable {
  role_id: string;
  permission_id: string;
}

export interface UsersTable {
  id: Generated<string>;
  email: string;
  password_hash: string;
  full_name: string;
  role_id: string;
  status: Generated<UserStatus>;
  locale: Generated<string>;
  mfa_enabled: Generated<boolean>;
  failed_login_attempts: Generated<number>;
  locked_until: Timestamp | null;
  password_changed_at: Timestamp;
  last_login_at: Timestamp | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MfaSecretsTable {
  user_id: string;
  secret_enc: Buffer;
  dek_id: string;
  recovery_codes_hashed: Generated<string[]>;
  confirmed_at: Timestamp | null;
  /** Bước TOTP (unix_time/30) đã dùng gần nhất — chặn tái sử dụng mã. */
  last_used_step: string | null;
  created_at: Timestamp;
}

export interface SessionsTable {
  id: Generated<string>;
  user_id: string;
  refresh_token_hash: string;
  ip_address: string | null;
  user_agent: string | null;
  last_activity_at: Timestamp;
  expires_at: Timestamp;
  revoked_at: Timestamp | null;
  revoked_reason: string | null;
  created_at: Timestamp;
}

export interface PasswordResetTokensTable {
  id: Generated<string>;
  user_id: string;
  token_hash: string;
  expires_at: Timestamp;
  used_at: Timestamp | null;
  created_at: Timestamp;
}

export interface EncryptionKeysTable {
  id: Generated<string>;
  key_type: string;
  wrapped_dek: Buffer;
  kek_reference: string;
  version: Generated<number>;
  status: Generated<KeyStatus>;
  created_at: Timestamp;
  rotated_at: Timestamp | null;
  destroyed_at: Timestamp | null;
}

export interface PatientsTable {
  id: Generated<string>;
  mrn: string;
  first_name_enc: Buffer;
  last_name_enc: Buffer;
  name_search_hash: string;
  dob_enc: Buffer;
  gender: string | null;
  email_enc: Buffer | null;
  email_search_hash: string | null;
  phone_enc: Buffer | null;
  phone_search_hash: string | null;
  insurance_id_enc: Buffer | null;
  address_enc: Buffer | null;
  zalo_id_enc: Buffer | null;
  dek_id: string;
  status: Generated<PatientStatus>;
  created_by: string;
  /** Nguồn tiếp cận marketing (facebook/zalo/google/walk_in…) — KHÔNG phải PHI. */
  source: Generated<string>;
  /** Nhãn chiến dịch marketing — KHÔNG phải PHI. */
  campaign: string | null;
  /** External link to the DK-link patient id (integration sync). Unique when set. */
  dklink_patient_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  deleted_at: Timestamp | null;
  /** Thời điểm DEK bị crypto-shredded — khác null nghĩa là PHI vĩnh viễn không giải mã được. */
  purged_at: Timestamp | null;
  purged_by: string | null;
  purged_reason: string | null;
}

export interface PatientContactsTable {
  id: Generated<string>;
  patient_id: string;
  contact_type: string;
  name_enc: Buffer;
  value_enc: Buffer;
  relationship_enc: Buffer | null;
  is_primary: Generated<boolean>;
  created_at: Timestamp;
}

export interface PatientAllergiesTable {
  id: Generated<string>;
  patient_id: string;
  allergy_name: string;
  reaction: string | null;
  severity: Generated<SeverityLevel>;
  notes_enc: Buffer | null;
  recorded_by: string;
  recorded_at: Timestamp;
}

export interface PatientMedicalHistoryTable {
  id: Generated<string>;
  patient_id: string;
  condition: string;
  icd10_code: string | null;
  status: Generated<string>;
  notes_enc: Buffer | null;
  onset_date: Date | null;
  recorded_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface PatientConsentsTable {
  id: Generated<string>;
  patient_id: string;
  consent_type: ConsentType;
  granted: boolean;
  document_version: string;
  granted_at: Timestamp;
  revoked_at: Timestamp | null;
  witnessed_by: string | null;
  notes: string | null;
  /** #24 — ảnh chữ ký tay (PNG) mã hoá bằng DEK bệnh nhân. */
  signature_enc: Buffer | null;
  signed_at: Timestamp | null;
}

export interface AppointmentsTable {
  id: Generated<string>;
  patient_id: string;
  doctor_id: string;
  branch_id: string | null;
  customer_package_id: string | null;
  source: Generated<string>;
  scheduled_start: Timestamp;
  scheduled_end: Timestamp;
  room: string | null;
  status: Generated<AppointmentStatus>;
  /** Lý do khám — PHI, mã hoá bằng DEK của bệnh nhân. */
  reason_enc: Buffer | null;
  checked_in_at: Timestamp | null;
  completed_at: Timestamp | null;
  cancelled_at: Timestamp | null;
  cancel_reason_enc: Buffer | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AppointmentNotesTable {
  id: Generated<string>;
  appointment_id: string;
  note_enc: Buffer;
  author_id: string;
  created_at: Timestamp;
}

export type AppointmentEventType = 'created' | 'rescheduled' | 'status_changed' | 'cancelled';

/** #14 — nhật ký thay đổi lịch hẹn (không PHI): đổi giờ/phòng/trạng thái/huỷ. */
export interface AppointmentEventsTable {
  id: Generated<string>;
  appointment_id: string;
  event_type: AppointmentEventType;
  old_start: Timestamp | null;
  new_start: Timestamp | null;
  old_end: Timestamp | null;
  new_end: Timestamp | null;
  old_room: string | null;
  new_room: string | null;
  old_status: string | null;
  new_status: string | null;
  actor_id: string;
  created_at: Timestamp;
}

export interface PatientPortalAccountsTable {
  id: Generated<string>;
  patient_id: string;
  login_email_hash: string;
  password_hash: string;
  status: Generated<string>;
  failed_login_attempts: Generated<number>;
  locked_until: Timestamp | null;
  last_login_at: Timestamp | null;
  must_change_password: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface PatientPortalSessionsTable {
  id: Generated<string>;
  portal_account_id: string;
  refresh_token_hash: string;
  ip_address: string | null;
  user_agent: string | null;
  last_activity_at: Timestamp;
  expires_at: Timestamp;
  revoked_at: Timestamp | null;
  revoked_reason: string | null;
  created_at: Timestamp;
}

export type ReminderChannel = 'email' | 'sms';
export type ReminderStatus = 'pending' | 'sent' | 'failed' | 'cancelled';

export interface AppointmentRemindersTable {
  id: Generated<string>;
  appointment_id: string;
  channel: Generated<ReminderChannel>;
  scheduled_for: Timestamp;
  sent_at: Timestamp | null;
  status: Generated<ReminderStatus>;
  failure_reason: string | null;
  attempts: Generated<number>;
  last_attempt_at: Timestamp | null;
  created_at: Timestamp;
}

export interface PrescriptionsTable {
  id: Generated<string>;
  patient_id: string;
  encounter_id: string | null;
  prescriber_id: string;
  medication: string;
  rxnorm_code: string | null;
  dosage: string;
  frequency: string;
  duration_days: number | null;
  quantity: string | null;
  instructions_enc: Buffer | null;
  status: Generated<PrescriptionStatus>;
  prescribed_at: Timestamp;
  expires_at: Timestamp | null;
  cancelled_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DocumentsTable {
  id: Generated<string>;
  patient_id: string;
  file_name_enc: Buffer;
  mime_type: string;
  size_bytes: string;
  storage_key: string;
  file_dek_enc: Buffer;
  sha256: string;
  uploaded_by: string;
  created_at: Timestamp;
  deleted_at: Timestamp | null;
}

export interface ClinicalPhotosTable {
  id: Generated<string>;
  patient_id: string;
  encounter_id: string | null;
  category: 'before' | 'after' | 'progress';
  body_area: string | null;
  caption_enc: Buffer | null;
  taken_at: ColumnType<Date, Date | string | undefined, Date | string>;
  mime_type: string;
  size_bytes: string;
  storage_key: string;
  file_dek_enc: Buffer;
  sha256: string;
  uploaded_by: string;
  created_at: Timestamp;
  deleted_at: Timestamp | null;
}

export interface AuditLogsTable {
  id: Generated<string>;
  request_id: string | null;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  changes: unknown | null;
  ip_address: string | null;
  user_agent: string | null;
  outcome: Generated<AuditOutcome>;
  reason: string | null;
  prev_hash: string;
  entry_hash: string;
  created_at: Timestamp;
}

export interface PhiAccessLogsTable {
  id: Generated<string>;
  request_id: string | null;
  patient_id: string;
  accessed_by: string;
  access_type: string;
  fields_accessed: Generated<string[]>;
  purpose: string | null;
  ip_address: string | null;
  accessed_at: Timestamp;
}

export type NotificationChannel = 'zalo' | 'sms' | 'email';
export type NotificationStatus = 'pending' | 'sent' | 'failed' | 'read';
export type NotificationKind =
  | 'appointment_reminder'
  | 'appointment_confirm'
  | 'appointment_cancel'
  | 'rebooking_reminder'
  | 'treatment_next'
  | 'survey'
  | 'marketing'
  | 'custom';

export interface NotificationTemplatesTable {
  id: Generated<string>;
  code: string;
  name: string;
  kind: NotificationKind;
  channel: NotificationChannel;
  subject: string | null;
  content: string;
  zalo_template_id: string | null;
  active: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface NotificationsTable {
  id: Generated<string>;
  patient_id: string;
  kind: NotificationKind;
  status: Generated<NotificationStatus>;
  channel_sent: NotificationChannel | null;
  provider_message_id: string | null;
  scheduled_at: Timestamp;
  sent_at: Timestamp | null;
  read_at: Timestamp | null;
  attempts: Generated<number>;
  last_error: string | null;
  related_type: string | null;
  related_id: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface NotificationLogsTable {
  id: Generated<string>;
  notification_id: string;
  channel: NotificationChannel;
  event: string;
  detail: string | null;
  at: Timestamp;
}

export type TreatmentPlanStatus = 'draft' | 'pending_approval' | 'active' | 'completed' | 'cancelled';
export type TreatmentStepStatus = 'pending' | 'scheduled' | 'completed' | 'skipped' | 'cancelled';

export interface TreatmentPlanTemplatesTable {
  id: Generated<string>;
  code: string;
  name: string;
  condition: string | null;
  description: string | null;
  active: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TreatmentPlanTemplateStepsTable {
  id: Generated<string>;
  template_id: string;
  step_order: number;
  title: string;
  description: string | null;
  estimated_cost: Numeric;
  created_at: Timestamp;
}

export interface TreatmentPlansTable {
  id: Generated<string>;
  patient_id: string;
  doctor_id: string;
  template_id: string | null;
  title_enc: Buffer;
  status: Generated<TreatmentPlanStatus>;
  total_cost: Numeric;
  approved_by: string | null;
  approved_at: Timestamp | null;
  cancel_reason_enc: Buffer | null;
  cancelled_at: Timestamp | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TreatmentStepsTable {
  id: Generated<string>;
  treatment_plan_id: string;
  step_order: number;
  title_enc: Buffer;
  description_enc: Buffer | null;
  cost: Numeric;
  status: Generated<TreatmentStepStatus>;
  scheduled_date: Timestamp | null;
  completed_at: Timestamp | null;
  appointment_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';
export type CampaignRecipientStatus = 'pending' | 'sent' | 'failed' | 'skipped' | 'read';
export type CareStatus = 'pending' | 'sent' | 'cancelled';

// Tiêu chí phân nhóm — chỉ trên trường KHÔNG phải PHI (query được bằng SQL).
export interface SegmentCriteria {
  gender?: string | undefined;
  minVisits?: number | undefined;
  maxVisits?: number | undefined;
  conditionLike?: string | undefined; // khớp patient_medical_history.condition / icd10_code
  inactiveSinceDays?: number | undefined; // không có lịch hẹn trong N ngày (win-back)
  newWithinDays?: number | undefined; // bệnh nhân tạo trong N ngày
  minTotalSpend?: number | undefined; // tổng chi tiêu ≥ (VND) — nhắm khách VIP
  maxTotalSpend?: number | undefined; // tổng chi tiêu ≤ (VND)
}

export interface CustomerSegmentsTable {
  id: Generated<string>;
  name: string;
  description: string | null;
  // jsonb: pg trả về object đã parse; ghi vào bằng chuỗi JSON.
  criteria: ColumnType<SegmentCriteria, string, string>;
  active: Generated<boolean>;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type CareTrigger = 'birthday' | 'recall' | 'dormant' | 'post_treatment';
export type CareRuleKind = 'marketing' | 'treatment_next' | 'custom';

export interface CareAutomationRulesTable {
  id: Generated<string>;
  code: Generated<string>;
  name: string;
  trigger: CareTrigger;
  offset_days: Generated<number>;
  cooldown_days: Generated<number>;
  kind: Generated<CareRuleKind>;
  message: string;
  segment_id: string | null;
  require_consent: Generated<boolean>;
  enabled: Generated<boolean>;
  last_run_at: Timestamp | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CareAutomationSendsTable {
  id: Generated<string>;
  rule_id: string;
  patient_id: string;
  notification_id: string | null;
  status: 'sent' | 'failed';
  sent_at: Timestamp;
}

export interface CampaignsTable {
  id: Generated<string>;
  name: string;
  segment_id: string | null;
  kind: NotificationKind;
  message: string;
  status: Generated<CampaignStatus>;
  scheduled_at: Timestamp | null;
  sent_at: Timestamp | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CampaignRecipientsTable {
  id: Generated<string>;
  campaign_id: string;
  patient_id: string;
  notification_id: string | null;
  status: Generated<CampaignRecipientStatus>;
  sent_at: Timestamp | null;
  opened_at: Timestamp | null;
  error: string | null;
}

export interface PostTreatmentCareTable {
  id: Generated<string>;
  patient_id: string;
  treatment_plan_id: string | null;
  care_type: string;
  message: string;
  status: Generated<CareStatus>;
  scheduled_at: Timestamp;
  sent_at: Timestamp | null;
  notification_id: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export type SurveyType = 'nps' | 'csat' | 'custom';
export type SurveyStatus = 'draft' | 'active' | 'closed';
export type SurveyInvitationStatus = 'pending' | 'sent' | 'responded' | 'failed';

export interface SurveyQuestion {
  id: string;
  text: string;
  type: 'scale' | 'text' | 'choice';
  required?: boolean | undefined;
  // scale: thang điểm tuỳ chỉnh + nhãn hai đầu + câu điểm chính + ngưỡng tiêu cực.
  min?: number | undefined;
  max?: number | undefined;
  lowLabel?: string | undefined;
  highLabel?: string | undefined;
  primary?: boolean | undefined; // câu đưa vào score/báo cáo (mỗi khảo sát 1 câu)
  negativeAtOrBelow?: number | undefined; // điểm ≤ ngưỡng → chấm cờ tiêu cực
  // choice:
  options?: string[] | undefined;
}

export interface SurveysTable {
  id: Generated<string>;
  name: string;
  type: SurveyType;
  questions: ColumnType<SurveyQuestion[], string, string>;
  status: Generated<SurveyStatus>;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SurveyInvitationsTable {
  id: Generated<string>;
  survey_id: string;
  patient_id: string;
  appointment_id: string | null;
  doctor_id: string | null;
  token_hash: string;
  status: Generated<SurveyInvitationStatus>;
  notification_id: string | null;
  sent_at: Timestamp | null;
  responded_at: Timestamp | null;
  created_at: Timestamp;
}

export interface SurveyResponsesTable {
  id: Generated<string>;
  survey_id: string;
  invitation_id: string | null;
  patient_id: string;
  appointment_id: string | null;
  doctor_id: string | null;
  score: number | null;
  answers_enc: Buffer | null;
  comment_enc: Buffer | null;
  is_negative: Generated<boolean>;
  submitted_at: Timestamp;
}

export interface PatientTransactionsTable {
  id: Generated<string>;
  patient_id: string;
  occurred_at: Timestamp;
  amount: Numeric;
  category: Generated<string>;
  note_enc: Buffer | null;
  source: Generated<string>;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  deleted_at: Timestamp | null;
}

export interface SpendingTiersTable {
  code: string;
  name: string;
  min_total: Numeric;
  sort: number;
}

export interface Icd10CodesTable {
  code: string;
  name: string;
  search: string;
}

export interface BranchesTable {
  id: Generated<string>;
  code: string | null;
  name: string;
  address: string | null;
  phone: string | null;
  geo_radius_m: number | null;
  opening_hours: ColumnType<Record<string, unknown>, string | undefined, string>;
  holidays: ColumnType<unknown[], string | undefined, string>;
  slot_capacity: number | null;
  is_default: Generated<boolean>;
  active: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface UserBranchesTable {
  user_id: string;
  branch_id: string;
}

export type BookingStatus = 'pending' | 'confirmed' | 'rejected';

export interface BookingRequestsTable {
  id: Generated<string>;
  branch_id: string;
  requested_start: Timestamp;
  requested_end: Timestamp;
  full_name: string;
  phone: string;
  note: string | null;
  status: Generated<BookingStatus>;
  source: Generated<string>;
  confirmed_appointment_id: string | null;
  reject_reason: string | null;
  handled_by: string | null;
  handled_at: Timestamp | null;
  created_at: Timestamp;
}

export type OrderStatus = 'draft' | 'unpaid' | 'partial' | 'paid' | 'cancelled';

export interface ServicesTable {
  id: Generated<string>;
  branch_id: string | null;
  code: string | null;
  name: string;
  category: string | null;
  price_vnd: Numeric;
  active: Generated<boolean>;
  created_at: Timestamp;
}

export interface ServiceBranchPricesTable {
  service_id: string;
  branch_id: string;
  price_vnd: Numeric;
  updated_at: Timestamp;
}

export interface SmsSettingsTable {
  id: string;
  enabled: Generated<boolean>;
  provider: Generated<'esms'>;
  brandname: string | null;
  api_key_enc: Buffer | null;
  secret_key_enc: Buffer | null;
  dek_wrapped: Buffer | null;
  kek_reference: string | null;
  updated_at: Timestamp;
}

export interface ZaloOaSettingsTable {
  id: string;
  enabled: Generated<boolean>;
  send_endpoint: string | null;
  access_token_enc: Buffer | null;
  dek_wrapped: Buffer | null;
  kek_reference: string | null;
  webhook_secret: string | null;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface SecuritySettingsTable {
  id: string;
  ip_restriction_enabled: Generated<boolean>;
  updated_at: Timestamp;
}

export interface IpAllowlistTable {
  id: Generated<string>;
  value: string;
  label: string | null;
  created_by: string;
  created_at: Timestamp;
}

export interface PackagesTable {
  id: Generated<string>;
  name: string;
  unit: string;
  qty: number;
  price_vnd: Numeric;
  validity_days: number | null;
  active: Generated<boolean>;
  created_at: Timestamp;
}

export interface OrdersTable {
  id: Generated<string>;
  code: Generated<string>;
  branch_id: string | null;
  patient_id: string;
  appointment_id: string | null;
  status: Generated<OrderStatus>;
  total_vnd: Numeric;
  note: string | null;
  staff_id: string | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface OrderLinesTable {
  id: Generated<string>;
  order_id: string;
  kind: string;
  ref_id: string | null;
  name: string;
  qty: Generated<number>;
  unit_price_vnd: Numeric;
  discount_vnd: Numeric;
  amount_vnd: Numeric;
  created_at: Timestamp;
}

export interface PaymentsTable {
  id: Generated<string>;
  order_id: string;
  method: string;
  amount_vnd: Numeric;
  received_by: string;
  paid_at: Timestamp;
}

export interface CustomerPackagesTable {
  id: Generated<string>;
  patient_id: string;
  package_id: string;
  order_id: string | null;
  name: string;
  total: number;
  used: Generated<number>;
  expires_at: Date | null;
  created_at: Timestamp;
}

export type EncounterStatus = 'draft' | 'signed' | 'amended';

export interface EncountersTable {
  id: Generated<string>;
  branch_id: string | null;
  patient_id: string;
  appointment_id: string | null;
  doctor_id: string;
  reason_enc: Buffer | null;
  history_enc: Buffer | null;
  past_personal_enc: Buffer | null;
  past_family_enc: Buffer | null;
  vitals: ColumnType<Record<string, unknown>, string | undefined, string>;
  exam_general_enc: Buffer | null;
  exam_organs_enc: Buffer | null;
  labs_summary_enc: Buffer | null;
  treatment_enc: Buffer | null;
  dx_note_enc: Buffer | null;
  dx_primary_icd10: string | null;
  dx_secondary_icd10: Generated<string[]>;
  treatment_from: Date | null;
  treatment_to: Date | null;
  status: Generated<EncounterStatus>;
  signed_at: Timestamp | null;
  signed_by: string | null;
  locked: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface EncounterVersionsTable {
  id: Generated<string>;
  encounter_id: string;
  version: number;
  snapshot_enc: Buffer;
  changed_by: string;
  change_reason: string;
  created_at: Timestamp;
}

export type VoucherDiscountType = 'percent' | 'fixed';

export interface VouchersTable {
  id: Generated<string>;
  code: Generated<string>;
  campaign: string | null;
  discount_type: VoucherDiscountType;
  percent: number | null;
  amount_vnd: Numeric | null;
  max_discount_vnd: Numeric | null;
  min_order_vnd: Numeric;
  valid_from: Date | null;
  valid_to: Date | null;
  usage_limit: number | null;
  used_count: Generated<number>;
  per_patient_limit: number | null;
  active: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
}

export interface OrderAdjustmentsTable {
  id: Generated<string>;
  order_id: string;
  kind: 'voucher' | 'points';
  ref_id: string | null;
  code: string | null;
  amount_vnd: Numeric;
  points: number | null;
  created_by: string;
  created_at: Timestamp;
}

export type LoyaltyTxnKind = 'earn' | 'redeem' | 'adjust';

export interface LoyaltySettingsTable {
  id: Generated<string>;
  earn_per_vnd: Numeric;
  redeem_vnd_per_point: Numeric;
  updated_at: Timestamp;
}

export interface LoyaltyTransactionsTable {
  id: Generated<string>;
  patient_id: string;
  points: number;
  kind: LoyaltyTxnKind;
  order_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export type ComplaintStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface ComplaintsTable {
  id: Generated<string>;
  code: Generated<string>;
  patient_id: string;
  category: string;
  severity: Generated<string>;
  status: Generated<ComplaintStatus>;
  title: string;
  detail_enc: Buffer | null;
  assigned_to: string | null;
  resolution_enc: Buffer | null;
  resolved_at: Timestamp | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type WalletTxnKind = 'topup' | 'bonus' | 'spend' | 'transfer_in' | 'transfer_out' | 'adjust';

export interface PatientWalletsTable {
  patient_id: string;
  locked: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface WalletTransactionsTable {
  id: Generated<string>;
  patient_id: string;
  amount_vnd: Numeric;
  kind: WalletTxnKind;
  order_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export type InventoryMovementKind = 'receipt' | 'issue' | 'adjust' | 'transfer_in' | 'transfer_out';

export interface WarehousesTable {
  id: Generated<string>;
  code: Generated<string>;
  name: string;
  branch_id: string | null;
  is_default: Generated<boolean>;
  active: Generated<boolean>;
  created_at: Timestamp;
}

export type PurchaseRequestStatus = 'pending' | 'approved' | 'rejected' | 'received' | 'cancelled';

export interface PurchaseRequestsTable {
  id: Generated<string>;
  code: Generated<string>;
  warehouse_id: string;
  status: Generated<PurchaseRequestStatus>;
  note: string | null;
  requested_by: string;
  approved_by: string | null;
  approved_at: Timestamp | null;
  received_at: Timestamp | null;
  reject_reason: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface PurchaseRequestLinesTable {
  id: Generated<string>;
  request_id: string;
  item_id: string;
  qty: number;
  est_unit_cost_vnd: Numeric | null;
}

export interface InventoryItemsTable {
  id: Generated<string>;
  code: Generated<string>;
  name: string;
  unit: Generated<string>;
  category: string | null;
  cost_vnd: Numeric;
  reorder_level: Generated<number>;
  active: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface InventoryMovementsTable {
  id: Generated<string>;
  item_id: string;
  kind: InventoryMovementKind;
  qty: number;
  unit_cost_vnd: Numeric | null;
  reason: string | null;
  supplier: string | null;
  note: string | null;
  warehouse_id: string;
  transfer_id: string | null;
  created_by: string;
  created_at: Timestamp;
}

export type CommissionKind = 'sale' | 'referral';
export type CommissionStatus = 'pending' | 'paid';

export type CommissionMethod = 'revenue' | 'per_case' | 'revenue_first';

export interface CommissionRatesTable {
  user_id: string;
  rate_pct: Numeric;
  method: Generated<CommissionMethod>;
  per_case_vnd: Numeric;
  updated_at: Timestamp;
}

export interface CommissionEntriesTable {
  id: Generated<string>;
  kind: CommissionKind;
  order_id: string | null;
  patient_id: string | null;
  earner_user_id: string | null;
  earner_referrer_id: string | null;
  base_vnd: Numeric;
  rate_pct: Numeric;
  amount_vnd: Numeric;
  status: Generated<CommissionStatus>;
  note: string | null;
  created_by: string | null;
  created_at: Timestamp;
  paid_at: Timestamp | null;
}

export interface CommissionSettingsTable {
  id: Generated<string>;
  referral_rate_pct: Numeric;
  updated_at: Timestamp;
}

export interface ReferrersTable {
  id: Generated<string>;
  name: string;
  phone: string | null;
  note: string | null;
  active: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
}

export type ReferrerKind = 'patient' | 'external';

export interface PatientReferralsTable {
  patient_id: string;
  referrer_kind: ReferrerKind;
  referrer_patient_id: string | null;
  referrer_id: string | null;
  rewarded_at: Timestamp | null;
  created_by: string;
  created_at: Timestamp;
}

export type TelesaleCampaignStatus = 'active' | 'closed';
export type TelesaleTaskStatus = 'pending' | 'in_progress' | 'done';
export type TelesaleCallOutcome = 'answered' | 'no_answer' | 'busy' | 'refused' | 'callback' | 'converted' | 'wrong_number';

export interface TelesaleCampaignsTable {
  id: Generated<string>;
  code: Generated<string>;
  name: string;
  description: string | null;
  status: Generated<TelesaleCampaignStatus>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TelesaleTasksTable {
  id: Generated<string>;
  campaign_id: string | null;
  patient_id: string;
  assigned_to: string | null;
  status: Generated<TelesaleTaskStatus>;
  outcome: string | null;
  converted: Generated<boolean>;
  callback_at: Timestamp | null;
  note: string | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TelesaleCallsTable {
  id: Generated<string>;
  task_id: string;
  outcome: TelesaleCallOutcome;
  note: string | null;
  callback_at: Timestamp | null;
  called_by: string;
  called_at: Timestamp;
}

export interface ZaloConversationsTable {
  id: Generated<string>;
  oa_user_id: string;
  display_name: string | null;
  patient_id: string | null;
  status: Generated<'open' | 'closed'>;
  unread: Generated<number>;
  last_message_at: Timestamp;
  created_at: Timestamp;
}

export interface ZaloMessagesTable {
  id: Generated<string>;
  conversation_id: string;
  direction: 'in' | 'out';
  content: string;
  provider_message_id: string | null;
  sent_by: string | null;
  created_at: Timestamp;
}

// ── #9 Kế toán · Công nợ ──────────────────────────────────────────────

export interface SuppliersTable {
  id: Generated<string>;
  code: Generated<string>;
  name: string;
  phone: string | null;
  note: string | null;
  active: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
}

export type SupplierInvoiceStatus = 'open' | 'partial' | 'paid' | 'cancelled';

export interface SupplierInvoicesTable {
  id: Generated<string>;
  code: Generated<string>;
  supplier_id: string;
  description: string;
  amount_vnd: Numeric;
  paid_vnd: Numeric;
  status: Generated<SupplierInvoiceStatus>;
  invoice_date: Timestamp;
  due_date: Timestamp | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type CashDirection = 'in' | 'out';

export interface CashEntriesTable {
  id: Generated<string>;
  direction: CashDirection;
  amount_vnd: Numeric;
  category: string;
  note: string | null;
  ref_type: string | null;
  ref_id: string | null;
  entry_date: Timestamp;
  created_by: string;
  created_at: Timestamp;
}

export interface AccountingPeriodsTable {
  period: string;
  closed_by: string;
  closed_at: Timestamp;
}

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'converted';

export interface QuotesTable {
  id: Generated<string>;
  code: Generated<string>;
  patient_id: string;
  branch_id: string | null;
  status: Generated<QuoteStatus>;
  valid_until: Date | null;
  note: string | null;
  total_vnd: Numeric;
  converted_order_id: string | null;
  staff_id: string | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface QuoteLinesTable {
  id: Generated<string>;
  quote_id: string;
  kind: string;
  ref_id: string | null;
  name: string;
  qty: Generated<number>;
  unit_price_vnd: Numeric;
  discount_vnd: Numeric;
  amount_vnd: Numeric;
  created_at: Timestamp;
}

export interface ChatbotSettingsTable {
  id: string;
  enabled: Generated<boolean>;
  reply_unmatched: Generated<boolean>;
  fallback_message: string | null;
  ai_enabled: Generated<boolean>;
  ai_system_prompt: string | null;
  ai_api_key_enc: Buffer | null;
  ai_dek_wrapped: Buffer | null;
  ai_kek_reference: string | null;
  ai_model: string | null;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface ChatbotFaqsTable {
  id: Generated<string>;
  label: string;
  keywords: string;
  answer: string;
  active: Generated<boolean>;
  sort: Generated<number>;
  created_by: string | null;
  created_at: Timestamp;
}

export type IntegrationSystem = 'his' | 'lis' | 'pacs' | 'erp';

export interface IntegrationSettingsTable {
  system: IntegrationSystem;
  enabled: Generated<boolean>;
  base_url: string | null;
  api_key_enc: Buffer | null;
  dek_wrapped: Buffer | null;
  kek_reference: string | null;
  note: string | null;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface IntegrationSyncLogTable {
  id: Generated<string>;
  system: string;
  direction: string;
  event_type: string;
  status: string;
  message: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export type InboxChannel = 'facebook' | 'call';

export interface InboxSettingsTable {
  id: string;
  fb_enabled: Generated<boolean>;
  fb_send_endpoint: string | null;
  fb_page_token_enc: Buffer | null;
  fb_dek_wrapped: Buffer | null;
  fb_kek_reference: string | null;
  fb_verify_token: string | null;
  fb_webhook_secret: string | null;
  call_webhook_secret: string | null;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface InboxThreadsTable {
  id: Generated<string>;
  channel: InboxChannel;
  external_id: string;
  display_name: string | null;
  patient_id: string | null;
  status: Generated<string>;
  unread: Generated<number>;
  last_message_at: Timestamp;
  created_at: Timestamp;
}

export interface InboxMessagesTable {
  id: Generated<string>;
  thread_id: string;
  direction: string;
  kind: Generated<string>;
  content: Generated<string>;
  call_seconds: number | null;
  recording_url: string | null;
  provider_message_id: string | null;
  sent_by: string | null;
  created_at: Timestamp;
}

export interface Database {
  roles: RolesTable;
  permissions: PermissionsTable;
  role_permissions: RolePermissionsTable;
  users: UsersTable;
  mfa_secrets: MfaSecretsTable;
  sessions: SessionsTable;
  password_reset_tokens: PasswordResetTokensTable;
  encryption_keys: EncryptionKeysTable;
  patients: PatientsTable;
  patient_contacts: PatientContactsTable;
  patient_allergies: PatientAllergiesTable;
  patient_medical_history: PatientMedicalHistoryTable;
  patient_consents: PatientConsentsTable;
  appointments: AppointmentsTable;
  appointment_notes: AppointmentNotesTable;
  appointment_events: AppointmentEventsTable;
  appointment_reminders: AppointmentRemindersTable;
  patient_portal_accounts: PatientPortalAccountsTable;
  patient_portal_sessions: PatientPortalSessionsTable;
  prescriptions: PrescriptionsTable;
  documents: DocumentsTable;
  audit_logs: AuditLogsTable;
  phi_access_logs: PhiAccessLogsTable;
  notification_templates: NotificationTemplatesTable;
  notifications: NotificationsTable;
  notification_logs: NotificationLogsTable;
  treatment_plan_templates: TreatmentPlanTemplatesTable;
  treatment_plan_template_steps: TreatmentPlanTemplateStepsTable;
  treatment_plans: TreatmentPlansTable;
  treatment_steps: TreatmentStepsTable;
  customer_segments: CustomerSegmentsTable;
  campaigns: CampaignsTable;
  campaign_recipients: CampaignRecipientsTable;
  post_treatment_care: PostTreatmentCareTable;
  surveys: SurveysTable;
  survey_invitations: SurveyInvitationsTable;
  survey_responses: SurveyResponsesTable;
  patient_transactions: PatientTransactionsTable;
  spending_tiers: SpendingTiersTable;
  icd10_codes: Icd10CodesTable;
  branches: BranchesTable;
  user_branches: UserBranchesTable;
  booking_requests: BookingRequestsTable;
  services: ServicesTable;
  service_branch_prices: ServiceBranchPricesTable;
  security_settings: SecuritySettingsTable;
  ip_allowlist: IpAllowlistTable;
  sms_settings: SmsSettingsTable;
  zalo_oa_settings: ZaloOaSettingsTable;
  packages: PackagesTable;
  orders: OrdersTable;
  order_lines: OrderLinesTable;
  payments: PaymentsTable;
  customer_packages: CustomerPackagesTable;
  encounters: EncountersTable;
  encounter_versions: EncounterVersionsTable;
  clinical_photos: ClinicalPhotosTable;
  complaints: ComplaintsTable;
  vouchers: VouchersTable;
  order_adjustments: OrderAdjustmentsTable;
  loyalty_settings: LoyaltySettingsTable;
  loyalty_transactions: LoyaltyTransactionsTable;
  patient_wallets: PatientWalletsTable;
  wallet_transactions: WalletTransactionsTable;
  inventory_items: InventoryItemsTable;
  inventory_movements: InventoryMovementsTable;
  warehouses: WarehousesTable;
  purchase_requests: PurchaseRequestsTable;
  purchase_request_lines: PurchaseRequestLinesTable;
  commission_rates: CommissionRatesTable;
  commission_entries: CommissionEntriesTable;
  commission_settings: CommissionSettingsTable;
  referrers: ReferrersTable;
  patient_referrals: PatientReferralsTable;
  telesale_campaigns: TelesaleCampaignsTable;
  telesale_tasks: TelesaleTasksTable;
  telesale_calls: TelesaleCallsTable;
  zalo_conversations: ZaloConversationsTable;
  zalo_messages: ZaloMessagesTable;
  care_automation_rules: CareAutomationRulesTable;
  care_automation_sends: CareAutomationSendsTable;
  suppliers: SuppliersTable;
  supplier_invoices: SupplierInvoicesTable;
  cash_entries: CashEntriesTable;
  accounting_periods: AccountingPeriodsTable;
  quotes: QuotesTable;
  quote_lines: QuoteLinesTable;
  inbox_threads: InboxThreadsTable;
  inbox_messages: InboxMessagesTable;
  inbox_settings: InboxSettingsTable;
  integration_settings: IntegrationSettingsTable;
  integration_sync_log: IntegrationSyncLogTable;
  chatbot_settings: ChatbotSettingsTable;
  chatbot_faqs: ChatbotFaqsTable;
}
