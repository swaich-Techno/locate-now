import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export const TRUSTED_DEVICE_STATUSES = [
  "PENDING",
  "TRUSTED",
  "REVOKED",
] as const;

export const TRIAL_IDENTITY_KINDS = [
  "COMPANY",
  "BUSINESS_PHONE",
  "USDOT",
  "BUSINESS_REGISTRATION",
  "COMPANY_DOMAIN",
  "REPRESENTATIVE_PHONE",
  "TRUSTED_DEVICE",
] as const;

export type TrialIdentityKind =
  (typeof TRIAL_IDENTITY_KINDS)[number];

export const TRIAL_DECISIONS = [
  "ELIGIBLE",
  "BLOCKED_PREVIOUS_TRIAL",
  "MANUAL_REVIEW",
  "INELIGIBLE_UNVERIFIED",
] as const;

export const TRIAL_APPEAL_STATUSES = [
  "SUBMITTED",
  "APPROVING",
  "APPROVED",
  "DENIED",
] as const;

export type TrialAppealStatus =
  (typeof TRIAL_APPEAL_STATUSES)[number];

export interface TrustedDeviceRecord {
  companyId?: Types.ObjectId | null;
  userId?: Types.ObjectId | null;
  installationIdHash: string;
  deviceFingerprintHash?: string | null;
  trustedCookieHash: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  firstIpHash: string;
  recentIpHashes: string[];
  userAgentFamily: string;
  operatingSystemFamily: string;
  deviceType: string;
  timezone: string;
  locale: string;
  screenSizeBucket: string;
  trustStatus: (typeof TRUSTED_DEVICE_STATUSES)[number];
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const trustedDeviceSchema = new Schema<TrustedDeviceRecord>(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    installationIdHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    deviceFingerprintHash: {
      type: String,
      select: false,
      maxlength: 64,
      default: null,
    },
    trustedCookieHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    firstSeenAt: { type: Date, required: true, default: Date.now },
    lastSeenAt: { type: Date, required: true, default: Date.now },
    firstIpHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    recentIpHashes: {
      type: [String],
      required: true,
      select: false,
      default: [],
    },
    userAgentFamily: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    operatingSystemFamily: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    deviceType: {
      type: String,
      required: true,
      enum: ["MOBILE", "TABLET", "DESKTOP", "UNKNOWN"],
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    locale: {
      type: String,
      required: true,
      trim: true,
      maxlength: 35,
    },
    screenSizeBucket: {
      type: String,
      required: true,
      enum: ["SMALL", "MEDIUM", "LARGE", "XLARGE", "UNKNOWN"],
    },
    trustStatus: {
      type: String,
      enum: TRUSTED_DEVICE_STATUSES,
      required: true,
      default: "PENDING",
    },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
trustedDeviceSchema.index(
  { installationIdHash: 1 },
  { unique: true, name: "unique_trial_installation_hash" },
);
trustedDeviceSchema.index(
  { trustedCookieHash: 1 },
  { unique: true, name: "unique_trial_cookie_hash" },
);
trustedDeviceSchema.index({ companyId: 1, lastSeenAt: -1 });
trustedDeviceSchema.index({ userId: 1, lastSeenAt: -1 });
trustedDeviceSchema.index({ deviceFingerprintHash: 1, lastSeenAt: -1 });

export interface TrialIdentityRecord {
  companyId: Types.ObjectId;
  subscriptionId?: Types.ObjectId | null;
  decisionId: Types.ObjectId;
  kind: TrialIdentityKind;
  valueHash: string;
  claimKey?: string | null;
  firstClaimedAt: Date;
  createdAt: Date;
}

const trialIdentitySchema = new Schema<TrialIdentityRecord>(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: "Subscription",
      default: null,
    },
    decisionId: {
      type: Schema.Types.ObjectId,
      ref: "TrialEligibilityDecision",
      required: true,
    },
    kind: {
      type: String,
      enum: TRIAL_IDENTITY_KINDS,
      required: true,
    },
    valueHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    claimKey: {
      type: String,
      select: false,
      maxlength: 160,
      default: null,
    },
    firstClaimedAt: { type: Date, required: true, default: Date.now },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);
trialIdentitySchema.index(
  { claimKey: 1 },
  {
    unique: true,
    partialFilterExpression: { claimKey: { $type: "string" } },
    name: "unique_strong_trial_identity_claim",
  },
);
trialIdentitySchema.index({ kind: 1, valueHash: 1, createdAt: -1 });
trialIdentitySchema.index({ companyId: 1, createdAt: -1 });
trialIdentitySchema.index(
  { companyId: 1, decisionId: 1, kind: 1, valueHash: 1 },
  { unique: true, name: "unique_trial_identity_per_decision" },
);

export interface TrialEligibilityDecisionRecord {
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  trustedDeviceId: Types.ObjectId;
  idempotencyKey: string;
  eligible: boolean;
  riskScore: number;
  matchedPreviousTrial: boolean;
  matchedSignals: TrialIdentityKind[];
  decision:
    (typeof TRIAL_DECISIONS)[number];
  decisionReason: string;
  requiresManualReview: boolean;
  createdAt: Date;
}

const trialEligibilityDecisionSchema =
  new Schema<TrialEligibilityDecisionRecord>(
    {
      companyId: {
        type: Schema.Types.ObjectId,
        ref: "Company",
        required: true,
      },
      userId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      trustedDeviceId: {
        type: Schema.Types.ObjectId,
        ref: "TrustedDevice",
        required: true,
      },
      idempotencyKey: {
        type: String,
        required: true,
        trim: true,
        maxlength: 200,
      },
      eligible: { type: Boolean, required: true },
      riskScore: {
        type: Number,
        required: true,
        min: 0,
        max: 100,
      },
      matchedPreviousTrial: { type: Boolean, required: true },
      matchedSignals: {
        type: [String],
        enum: TRIAL_IDENTITY_KINDS,
        required: true,
        default: [],
      },
      decision: {
        type: String,
        enum: TRIAL_DECISIONS,
        required: true,
      },
      decisionReason: {
        type: String,
        required: true,
        maxlength: 1_000,
      },
      requiresManualReview: { type: Boolean, required: true },
      createdAt: { type: Date, required: true, default: Date.now },
    },
    { versionKey: false },
  );
trialEligibilityDecisionSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true, name: "unique_trial_activation_idempotency" },
);
trialEligibilityDecisionSchema.index({ companyId: 1, createdAt: -1 });
trialEligibilityDecisionSchema.index({
  eligible: 1,
  requiresManualReview: 1,
  createdAt: -1,
});

export interface TrialAppealRecord {
  companyId: Types.ObjectId;
  decisionId: Types.ObjectId;
  submittedById: Types.ObjectId;
  appealReason: string;
  status: TrialAppealStatus;
  reviewReason?: string | null;
  internalNotes?: string | null;
  reviewedById?: Types.ObjectId | null;
  approvalAttemptId?: Types.ObjectId | null;
  approvalStartedAt?: Date | null;
  reviewedAt?: Date | null;
  approvedSubscriptionId?: Types.ObjectId | null;
  lastActivationErrorCode?: string | null;
  submittedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const trialAppealSchema = new Schema<TrialAppealRecord>(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    decisionId: {
      type: Schema.Types.ObjectId,
      ref: "TrialEligibilityDecision",
      required: true,
    },
    submittedById: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    appealReason: {
      type: String,
      required: true,
      trim: true,
      minlength: 40,
      maxlength: 2_000,
    },
    status: {
      type: String,
      enum: TRIAL_APPEAL_STATUSES,
      required: true,
      default: "SUBMITTED",
    },
    reviewReason: {
      type: String,
      trim: true,
      maxlength: 2_000,
      default: null,
    },
    internalNotes: {
      type: String,
      trim: true,
      select: false,
      maxlength: 5_000,
      default: null,
    },
    reviewedById: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvalAttemptId: {
      type: Schema.Types.ObjectId,
      select: false,
      default: null,
    },
    approvalStartedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    approvedSubscriptionId: {
      type: Schema.Types.ObjectId,
      ref: "Subscription",
      default: null,
    },
    lastActivationErrorCode: {
      type: String,
      select: false,
      trim: true,
      maxlength: 100,
      default: null,
    },
    submittedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, versionKey: false },
);
trialAppealSchema.index(
  { companyId: 1 },
  { unique: true, name: "unique_trial_appeal_company" },
);
trialAppealSchema.index(
  { decisionId: 1 },
  { unique: true, name: "unique_trial_appeal_decision" },
);
trialAppealSchema.index({ status: 1, submittedAt: 1, _id: 1 });

export interface TrialRiskEventRecord {
  companyId?: Types.ObjectId | null;
  userId?: Types.ObjectId | null;
  trustedDeviceId?: Types.ObjectId | null;
  decisionId?: Types.ObjectId | null;
  type: string;
  severity: "INFO" | "WARNING" | "HIGH";
  signalTypes: TrialIdentityKind[];
  ipHash?: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const trialRiskEventSchema = new Schema<TrialRiskEventRecord>(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    trustedDeviceId: {
      type: Schema.Types.ObjectId,
      ref: "TrustedDevice",
      default: null,
    },
    decisionId: {
      type: Schema.Types.ObjectId,
      ref: "TrialEligibilityDecision",
      default: null,
    },
    type: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 100,
    },
    severity: {
      type: String,
      enum: ["INFO", "WARNING", "HIGH"],
      required: true,
    },
    signalTypes: {
      type: [String],
      enum: TRIAL_IDENTITY_KINDS,
      required: true,
      default: [],
    },
    ipHash: {
      type: String,
      select: false,
      maxlength: 64,
      default: null,
    },
    metadata: {
      type: Schema.Types.Mixed,
      required: true,
      default: {},
    },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);
trialRiskEventSchema.index({ companyId: 1, createdAt: -1 });
trialRiskEventSchema.index({ type: 1, createdAt: -1 });
trialRiskEventSchema.index(
  { decisionId: 1, type: 1 },
  {
    unique: true,
    partialFilterExpression: { decisionId: { $type: "objectId" } },
    name: "unique_trial_risk_decision_event",
  },
);

export type TrustedDeviceDocument =
  HydratedDocument<TrustedDeviceRecord>;
export type TrialIdentityDocument =
  HydratedDocument<TrialIdentityRecord>;
export type TrialEligibilityDecisionDocument =
  HydratedDocument<TrialEligibilityDecisionRecord>;
export type TrialAppealDocument =
  HydratedDocument<TrialAppealRecord>;
export type TrialRiskEventDocument =
  HydratedDocument<TrialRiskEventRecord>;

export const TrustedDevice =
  (models.TrustedDevice as Model<TrustedDeviceRecord> | undefined) ??
  model<TrustedDeviceRecord>("TrustedDevice", trustedDeviceSchema);

export const TrialIdentity =
  (models.TrialIdentity as Model<TrialIdentityRecord> | undefined) ??
  model<TrialIdentityRecord>("TrialIdentity", trialIdentitySchema);

export const TrialEligibilityDecision =
  (models.TrialEligibilityDecision as
    | Model<TrialEligibilityDecisionRecord>
    | undefined) ??
  model<TrialEligibilityDecisionRecord>(
    "TrialEligibilityDecision",
    trialEligibilityDecisionSchema,
  );

export const TrialAppeal =
  (models.TrialAppeal as Model<TrialAppealRecord> | undefined) ??
  model<TrialAppealRecord>("TrialAppeal", trialAppealSchema);

export const TrialRiskEvent =
  (models.TrialRiskEvent as
    | Model<TrialRiskEventRecord>
    | undefined) ??
  model<TrialRiskEventRecord>("TrialRiskEvent", trialRiskEventSchema);
