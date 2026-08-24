import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export const USER_ROLES = [
  "SUPER_ADMIN",
  "COMPANY_ADMIN",
  "DISPATCH",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const COMPANY_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const USER_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const TRACKING_REQUEST_STATUSES = [
  "DRAFT",
  "CREATED",
  "MESSAGE_SENT",
  "LINK_OPENED",
  "WAITING_FOR_PERMISSION",
  "CONSENTED",
  "PERMISSION_DENIED",
  "ACTIVE",
  "LOCATION_STALE",
  "RECIPIENT_STOPPED",
  "RECIPIENT_OFFLINE",
  "ENDED_BY_SENDER",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
  "LINK_REPLACED",
  "ARCHIVED",
] as const;
export type TrackingRequestStatus =
  (typeof TRACKING_REQUEST_STATUSES)[number];

export const TRACKING_RECIPIENT_EVENTS = [
  "LINK_OPENED",
  "WAITING_FOR_PERMISSION",
  "PERMISSION_GRANTED",
  "PERMISSION_DENIED",
  "LOCATION_RECEIVED",
  "RECIPIENT_SHARED_LOCATION_ONCE",
  "RECIPIENT_STOPPED_SHARING",
  "RECIPIENT_RESTARTED_SHARING",
  "RECIPIENT_OFFLINE",
] as const;
export type TrackingRecipientEvent =
  (typeof TRACKING_RECIPIENT_EVENTS)[number];

export const NOTIFICATION_TYPES = [
  "TRACKING_STARTED",
  "TRACKING_UPDATE",
  "TRACKING_ENDED",
  "ACCESS_REQUEST",
  "USAGE_WARNING",
  "BILLING",
  "SECURITY",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const TRACKING_NOTIFICATION_EVENTS = [
  "LINK_OPENED",
  "PERMISSION_GRANTED",
  "FIRST_LOCATION",
  "LOCATION_STALE",
  "RECIPIENT_STOPPED",
  "RECIPIENT_OFFLINE",
  "EXPIRING_SOON",
  "EXPIRED",
  "LINK_REGENERATED",
  "SUSPICIOUS_JUMP",
] as const;
export type TrackingNotificationEvent =
  (typeof TRACKING_NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_SEVERITIES = [
  "INFO",
  "SUCCESS",
  "WARNING",
  "ERROR",
] as const;
export type NotificationSeverity =
  (typeof NOTIFICATION_SEVERITIES)[number];

const objectId = Schema.Types.ObjectId;
const timestamps = { timestamps: true, versionKey: false } as const;

export interface CompanyRecord {
  name: string;
  slug: string;
  ownerId: Types.ObjectId;
  isTest: boolean;
  billingEmail: string;
  countryCode: string;
  timeZone: string;
  status: CompanyStatus;
  onboardingComplete: boolean;
  dataRetentionDays: number;
  locationRefreshSeconds: number;
  suspendedAt?: Date | null;
  suspensionReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const companySchema = new Schema<CompanyRecord>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 90,
    },
    ownerId: { type: objectId, ref: "User", required: true },
    isTest: { type: Boolean, required: true, default: false },
    billingEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    countryCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 2,
      default: "US",
    },
    timeZone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      default: "UTC",
    },
    status: {
      type: String,
      enum: COMPANY_STATUSES,
      required: true,
      default: "ACTIVE",
    },
    onboardingComplete: { type: Boolean, required: true, default: false },
    dataRetentionDays: {
      type: Number,
      required: true,
      min: 1,
      max: 365,
      default: 7,
    },
    locationRefreshSeconds: {
      type: Number,
      required: true,
      min: 5,
      max: 300,
      default: 10,
    },
    suspendedAt: { type: Date, default: null },
    suspensionReason: { type: String, trim: true, maxlength: 500, default: null },
  },
  timestamps,
);
companySchema.index({ slug: 1 }, { unique: true });
companySchema.index({ ownerId: 1 }, { unique: true });
companySchema.index({ isTest: 1, status: 1, createdAt: -1 });
companySchema.index({ status: 1, createdAt: -1 });

export interface UserRecord {
  companyId?: Types.ObjectId | null;
  fullName: string;
  email: string;
  emailVerifiedAt?: Date | null;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  sessionVersion: number;
  twoFactorEnabled: boolean;
  twoFactorSecretEncrypted?: string | null;
  twoFactorRecoveryCodeHashes: string[];
  twoFactorEnabledAt?: Date | null;
  twoFactorLastUsedCounter?: number | null;
  locale: string;
  timeZone: string;
  mustChangePassword: boolean;
  invitedAt?: Date | null;
  invitedById?: Types.ObjectId | null;
  lastLoginAt?: Date | null;
  passwordChangedAt?: Date | null;
  termsAcceptedAt?: Date | null;
  privacyAcceptedAt?: Date | null;
  suspendedAt?: Date | null;
  suspensionReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserRecord>(
  {
    companyId: { type: objectId, ref: "Company", default: null },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    emailVerifiedAt: { type: Date, default: null },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: "DISPATCH",
    },
    status: {
      type: String,
      enum: USER_STATUSES,
      required: true,
      default: "ACTIVE",
    },
    sessionVersion: { type: Number, required: true, min: 1, default: 1 },
    twoFactorEnabled: { type: Boolean, required: true, default: false },
    twoFactorSecretEncrypted: {
      type: String,
      select: false,
      default: null,
    },
    twoFactorRecoveryCodeHashes: {
      type: [String],
      select: false,
      default: [],
    },
    twoFactorEnabledAt: { type: Date, default: null },
    twoFactorLastUsedCounter: {
      type: Number,
      select: false,
      default: null,
    },
    locale: { type: String, required: true, trim: true, default: "en" },
    timeZone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      default: "UTC",
    },
    mustChangePassword: { type: Boolean, required: true, default: false },
    invitedAt: { type: Date, default: null },
    invitedById: { type: objectId, ref: "User", default: null },
    lastLoginAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    termsAcceptedAt: { type: Date, default: null },
    privacyAcceptedAt: { type: Date, default: null },
    suspendedAt: { type: Date, default: null },
    suspensionReason: { type: String, trim: true, maxlength: 500, default: null },
  },
  timestamps,
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ companyId: 1, emailVerifiedAt: 1, status: 1 });
userSchema.index({ companyId: 1, role: 1, status: 1 });
userSchema.index({ role: 1, createdAt: -1 });

export interface LatestLocationSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt: Date;
  receivedAt: Date;
  source: "BROWSER_GEOLOCATION";
  clientEventId: string;
  queuedOffline: boolean;
}

export interface TrackingRequestRecord {
  companyId: Types.ObjectId;
  createdById: Types.ObjectId;
  isTest: boolean;
  publicId: string;
  accessTokenHash: string;
  replacedAccessTokenHashes: string[];
  tokenVersion: number;
  tokenRegeneratedAt?: Date | null;
  tokenRegeneratedById?: Types.ObjectId | null;
  title: string;
  driverName: string;
  driverPhone?: string | null;
  vehicleLabel?: string | null;
  jobNumber?: string | null;
  reasonForLocation?: string | null;
  requesterName?: string | null;
  requesterDepartment?: string | null;
  supportPhone?: string | null;
  status: TrackingRequestStatus;
  startsAt: Date;
  expiresAt: Date;
  consentedAt?: Date | null;
  firstLocationAt?: Date | null;
  lastLocationAt?: Date | null;
  latestLocation?: LatestLocationSnapshot | null;
  locationCount: number;
  lastRecipientEvent?: TrackingRecipientEvent | null;
  lastRecipientEventAt?: Date | null;
  recipientStoppedAt?: Date | null;
  recipientSharingResumedAt?: Date | null;
  endedAt?: Date | null;
  endedById?: Types.ObjectId | null;
  cancelledById?: Types.ObjectId | null;
  archivedAt?: Date | null;
  archivedById?: Types.ObjectId | null;
  expiringSoonNotifiedFor?: Date | null;
  pingCount: number;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const latestLocationSchema = new Schema<LatestLocationSnapshot>(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracy: {
      type: Number,
      required: true,
      min: Number.MIN_VALUE,
      max: 100_000,
    },
    altitude: { type: Number, default: null },
    heading: { type: Number, min: 0, max: 360, default: null },
    speed: { type: Number, min: 0, default: null },
    capturedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    source: {
      type: String,
      enum: ["BROWSER_GEOLOCATION"],
      required: true,
      default: "BROWSER_GEOLOCATION",
    },
    clientEventId: {
      type: String,
      required: true,
      trim: true,
      minlength: 16,
      maxlength: 80,
    },
    queuedOffline: { type: Boolean, required: true, default: false },
  },
  { _id: false, versionKey: false },
);

const trackingRequestSchema = new Schema<TrackingRequestRecord>(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    createdById: { type: objectId, ref: "User", required: true },
    isTest: { type: Boolean, required: true, default: false },
    publicId: {
      type: String,
      required: true,
      trim: true,
      minlength: 12,
      maxlength: 80,
    },
    accessTokenHash: { type: String, required: true, select: false },
    replacedAccessTokenHashes: {
      type: [String],
      required: true,
      select: false,
      default: [],
    },
    tokenVersion: { type: Number, required: true, min: 1, default: 1 },
    tokenRegeneratedAt: { type: Date, default: null },
    tokenRegeneratedById: {
      type: objectId,
      ref: "User",
      default: null,
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    driverName: { type: String, required: true, trim: true, maxlength: 100 },
    driverPhone: { type: String, trim: true, maxlength: 32, default: null },
    vehicleLabel: { type: String, trim: true, maxlength: 60, default: null },
    jobNumber: { type: String, trim: true, maxlength: 80, default: null },
    reasonForLocation: {
      type: String,
      trim: true,
      maxlength: 240,
      default: null,
    },
    requesterName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    requesterDepartment: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    supportPhone: {
      type: String,
      trim: true,
      maxlength: 32,
      default: null,
    },
    status: {
      type: String,
      enum: TRACKING_REQUEST_STATUSES,
      required: true,
      default: "DRAFT",
    },
    startsAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    consentedAt: { type: Date, default: null },
    firstLocationAt: { type: Date, default: null },
    lastLocationAt: { type: Date, default: null },
    latestLocation: { type: latestLocationSchema, default: null },
    locationCount: { type: Number, required: true, min: 0, default: 0 },
    lastRecipientEvent: {
      type: String,
      enum: TRACKING_RECIPIENT_EVENTS,
      default: null,
    },
    lastRecipientEventAt: { type: Date, default: null },
    recipientStoppedAt: { type: Date, default: null },
    recipientSharingResumedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    endedById: { type: objectId, ref: "User", default: null },
    cancelledById: { type: objectId, ref: "User", default: null },
    archivedAt: { type: Date, default: null },
    archivedById: { type: objectId, ref: "User", default: null },
    expiringSoonNotifiedFor: { type: Date, default: null },
    pingCount: { type: Number, required: true, min: 0, default: 0 },
    notes: { type: String, trim: true, maxlength: 1_000, default: null },
  },
  timestamps,
);
trackingRequestSchema.index({ publicId: 1 }, { unique: true });
trackingRequestSchema.index(
  { accessTokenHash: 1 },
  { unique: true, name: "unique_tracking_access_token" },
);
trackingRequestSchema.index(
  { replacedAccessTokenHashes: 1 },
  { name: "replaced_tracking_access_tokens" },
);
trackingRequestSchema.index({ companyId: 1, status: 1, updatedAt: -1 });
trackingRequestSchema.index({ companyId: 1, createdById: 1, createdAt: -1 });
trackingRequestSchema.index(
  { companyId: 1, isTest: 1, status: 1, createdAt: -1 },
  { name: "company_test_tracking_requests" },
);
trackingRequestSchema.index({ status: 1, expiresAt: 1 });
trackingRequestSchema.index(
  { status: 1, expiresAt: 1, _id: 1 },
  { name: "tracking_expiry_maintenance_cursor" },
);
trackingRequestSchema.index(
  { status: 1, lastLocationAt: 1 },
  { name: "tracking_freshness_maintenance" },
);
trackingRequestSchema.index(
  { status: 1, lastLocationAt: 1, _id: 1 },
  { name: "tracking_freshness_maintenance_cursor" },
);
trackingRequestSchema.index(
  { companyId: 1, status: 1, lastLocationAt: 1 },
  { name: "company_tracking_freshness" },
);
trackingRequestSchema.index({
  companyId: 1,
  "latestLocation.receivedAt": -1,
});

export interface LocationPingRecord {
  companyId: Types.ObjectId;
  trackingRequestId: Types.ObjectId;
  deviceId: string;
  clientEventId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt: Date;
  receivedAt: Date;
  source: "BROWSER_GEOLOCATION";
  queuedOffline: boolean;
  sequence?: number | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const locationPingSchema = new Schema<LocationPingRecord>(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    trackingRequestId: {
      type: objectId,
      ref: "TrackingRequest",
      required: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
    },
    clientEventId: {
      type: String,
      required: true,
      trim: true,
      minlength: 16,
      maxlength: 80,
    },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracy: {
      type: Number,
      required: true,
      min: Number.MIN_VALUE,
      max: 100_000,
    },
    altitude: { type: Number, default: null },
    heading: { type: Number, min: 0, max: 360, default: null },
    speed: { type: Number, min: 0, default: null },
    capturedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true, default: Date.now },
    source: {
      type: String,
      enum: ["BROWSER_GEOLOCATION"],
      required: true,
      default: "BROWSER_GEOLOCATION",
    },
    queuedOffline: { type: Boolean, required: true, default: false },
    sequence: { type: Number, min: 0, default: null },
    expiresAt: { type: Date, required: true },
  },
  timestamps,
);
locationPingSchema.index({
  trackingRequestId: 1,
  capturedAt: -1,
});
locationPingSchema.index({ companyId: 1, receivedAt: -1 });
locationPingSchema.index(
  { trackingRequestId: 1, clientEventId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientEventId: { $type: "string" } },
    name: "unique_tracking_client_event",
  },
);
locationPingSchema.index(
  { trackingRequestId: 1, deviceId: 1, sequence: 1 },
  {
    unique: true,
    partialFilterExpression: { sequence: { $type: "number" } },
    name: "unique_tracking_device_sequence",
  },
);
locationPingSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "location_retention_ttl" },
);

export interface AuditLogRecord {
  companyId?: Types.ObjectId | null;
  actorId?: Types.ObjectId | null;
  actorEmail?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogRecord>(
  {
    companyId: { type: objectId, ref: "Company", default: null },
    actorId: { type: objectId, ref: "User", default: null },
    actorEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: null,
    },
    actorRole: { type: String, enum: USER_ROLES, default: null },
    action: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 100,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    entityId: { type: String, trim: true, maxlength: 120, default: null },
    ipAddress: { type: String, trim: true, maxlength: 64, default: null },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 500,
      select: false,
      default: null,
    },
    metadata: { type: Schema.Types.Mixed, required: true, default: {} },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);
auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export interface NotificationRecord {
  companyId: Types.ObjectId;
  userId?: Types.ObjectId | null;
  type: NotificationType;
  trackingEvent?: TrackingNotificationEvent | null;
  trackingRequestId?: Types.ObjectId | null;
  dedupeKey?: string | null;
  severity: NotificationSeverity;
  title: string;
  message: string;
  actionUrl?: string | null;
  readAt?: Date | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<NotificationRecord>(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    userId: { type: objectId, ref: "User", default: null },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
      default: "SYSTEM",
    },
    trackingEvent: {
      type: String,
      enum: TRACKING_NOTIFICATION_EVENTS,
      default: null,
    },
    trackingRequestId: {
      type: objectId,
      ref: "TrackingRequest",
      default: null,
    },
    dedupeKey: {
      type: String,
      trim: true,
      maxlength: 160,
      default: null,
      select: false,
    },
    severity: {
      type: String,
      enum: NOTIFICATION_SEVERITIES,
      required: true,
      default: "INFO",
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, required: true, trim: true, maxlength: 1_000 },
    actionUrl: { type: String, trim: true, maxlength: 500, default: null },
    readAt: { type: Date, default: null },
    metadata: { type: Schema.Types.Mixed, required: true, default: {} },
  },
  timestamps,
);
notificationSchema.index({ companyId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index(
  { companyId: 1, userId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: "string" } },
    name: "unique_user_notification_event",
  },
);
notificationSchema.index({
  companyId: 1,
  trackingRequestId: 1,
  trackingEvent: 1,
  createdAt: -1,
});

export type TrackingNotificationPreferenceMap = Record<
  TrackingNotificationEvent,
  boolean
>;

export interface NotificationPreferenceRecord {
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  events: TrackingNotificationPreferenceMap;
  createdAt: Date;
  updatedAt: Date;
}

const notificationPreferenceSchema =
  new Schema<NotificationPreferenceRecord>(
    {
      companyId: { type: objectId, ref: "Company", required: true },
      userId: { type: objectId, ref: "User", required: true },
      events: {
        LINK_OPENED: { type: Boolean, required: true, default: true },
        PERMISSION_GRANTED: {
          type: Boolean,
          required: true,
          default: true,
        },
        FIRST_LOCATION: { type: Boolean, required: true, default: true },
        LOCATION_STALE: { type: Boolean, required: true, default: true },
        RECIPIENT_STOPPED: {
          type: Boolean,
          required: true,
          default: true,
        },
        RECIPIENT_OFFLINE: {
          type: Boolean,
          required: true,
          default: true,
        },
        EXPIRING_SOON: { type: Boolean, required: true, default: true },
        EXPIRED: { type: Boolean, required: true, default: true },
        LINK_REGENERATED: {
          type: Boolean,
          required: true,
          default: true,
        },
        SUSPICIOUS_JUMP: { type: Boolean, required: true, default: true },
      },
    },
    timestamps,
  );
notificationPreferenceSchema.index(
  { companyId: 1, userId: 1 },
  { unique: true, name: "unique_user_notification_preferences" },
);
notificationPreferenceSchema.index({ userId: 1 });

export interface BranchRecord {
  companyId: Types.ObjectId;
  name: string;
  code: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const branchSchema = new Schema<BranchRecord>(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 32,
    },
    active: { type: Boolean, required: true, default: true },
  },
  timestamps,
);
branchSchema.index({ companyId: 1, code: 1 }, { unique: true });
branchSchema.index({ companyId: 1, active: 1, name: 1 });

export type CompanyDocument = HydratedDocument<CompanyRecord>;
export type UserDocument = HydratedDocument<UserRecord>;
export type TrackingRequestDocument =
  HydratedDocument<TrackingRequestRecord>;
export type LocationPingDocument = HydratedDocument<LocationPingRecord>;
export type AuditLogDocument = HydratedDocument<AuditLogRecord>;
export type NotificationDocument = HydratedDocument<NotificationRecord>;
export type NotificationPreferenceDocument =
  HydratedDocument<NotificationPreferenceRecord>;
export type BranchDocument = HydratedDocument<BranchRecord>;

export const Company =
  (models.Company as Model<CompanyRecord> | undefined) ??
  model<CompanyRecord>("Company", companySchema);

export const User =
  (models.User as Model<UserRecord> | undefined) ??
  model<UserRecord>("User", userSchema);

export const TrackingRequest =
  (models.TrackingRequest as Model<TrackingRequestRecord> | undefined) ??
  model<TrackingRequestRecord>("TrackingRequest", trackingRequestSchema);

export const LocationPing =
  (models.LocationPing as Model<LocationPingRecord> | undefined) ??
  model<LocationPingRecord>("LocationPing", locationPingSchema);

export const AuditLog =
  (models.AuditLog as Model<AuditLogRecord> | undefined) ??
  model<AuditLogRecord>("AuditLog", auditLogSchema);

export const Notification =
  (models.Notification as Model<NotificationRecord> | undefined) ??
  model<NotificationRecord>("Notification", notificationSchema);

export const NotificationPreference =
  (models.NotificationPreference as
    | Model<NotificationPreferenceRecord>
    | undefined) ??
  model<NotificationPreferenceRecord>(
    "NotificationPreference",
    notificationPreferenceSchema,
  );

export const Branch =
  (models.Branch as Model<BranchRecord> | undefined) ??
  model<BranchRecord>("Branch", branchSchema, "branches");
