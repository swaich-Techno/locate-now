import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";
import {
  BUSINESS_TYPES,
  type BusinessType,
} from "../lib/business/types";

const { models } = mongoose;

export const BUSINESS_VERIFICATION_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "AUTOMATIC_REVIEW",
  "MANUAL_REVIEW",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
  "EXPIRED",
] as const;

export type BusinessVerificationStatus =
  (typeof BUSINESS_VERIFICATION_STATUSES)[number];

export const BUSINESS_VERIFICATION_METHODS = [
  "MANUAL",
  "FMCSA",
] as const;

export const VERIFICATION_DOCUMENT_SCAN_STATUSES = [
  "PENDING",
  "CLEAN",
  "INFECTED",
  "SCAN_FAILED",
  "DELETING",
] as const;

export type VerificationDocumentScanStatus =
  (typeof VERIFICATION_DOCUMENT_SCAN_STATUSES)[number];

export const MANUAL_EVIDENCE_REVIEW_SOURCES = [
  "EMAIL_CHANNEL",
  "UPLOADED_DOCUMENTS",
  "BOTH",
] as const;

export type ManualEvidenceReviewSource =
  (typeof MANUAL_EVIDENCE_REVIEW_SOURCES)[number];

export interface ManualEvidenceReviewRecord {
  evidenceReviewedAt: Date;
  evidenceReviewedBy: Types.ObjectId;
  reviewSource: ManualEvidenceReviewSource;
  emailThreadReference?: string | null;
  documentCategoriesReviewed: string[];
  attestationConfirmedAt: Date;
}

export interface VerificationDocumentRecord {
  documentId?: string;
  objectKey: string;
  encryptedMetadata?: string | null;
  documentType: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  scanStatus?: VerificationDocumentScanStatus | null;
  scanProvider?: string | null;
  scanReferenceHash?: string | null;
  scannedAt?: Date | null;
  uploadedAt: Date;
}

export interface BusinessVerificationRecord {
  companyId: Types.ObjectId;
  country: string;
  businessType: BusinessType;
  legalBusinessName: string;
  dbaName?: string | null;
  businessEmail: string;
  businessPhone: string;
  normalizedBusinessPhone: string;
  verifiedBusinessPhoneHash?: string | null;
  website?: string | null;
  publicBusinessProfile?: string | null;
  registeredBusinessAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  usdotNumber?: string | null;
  normalizedUsdotNumber?: string | null;
  mcNumber?: string | null;
  normalizedMcNumber?: string | null;
  mxNumber?: string | null;
  normalizedMxNumber?: string | null;
  ffNumber?: string | null;
  normalizedFfNumber?: string | null;
  stateBusinessRegistrationNumber?: string | null;
  normalizedStateBusinessRegistrationNumber?: string | null;
  stateBusinessRegistrationState?: string | null;
  repairFacilityLicenseNumber?: string | null;
  towingLicenseNumber?: string | null;
  taxRegistrationType?: string | null;
  taxRegistrationLastFour?: string | null;
  authorizedRepresentativeName: string;
  authorizedRepresentativeJobTitle: string;
  authorizedRepresentativePhone: string;
  normalizedAuthorizedRepresentativePhone: string;
  verifiedRepresentativePhoneHash?: string | null;
  authorityConfirmed: boolean;
  authorityConfirmedAt: Date;
  verifiedCompanyDomain?: string | null;
  verificationDocuments: VerificationDocumentRecord[];
  verificationMethod: (typeof BUSINESS_VERIFICATION_METHODS)[number];
  verificationStatus: BusinessVerificationStatus;
  verificationRiskScore: number;
  rejectionReason?: string | null;
  reviewMessage?: string | null;
  applicantResponse?: string | null;
  appealReason?: string | null;
  appealedAt?: Date | null;
  verificationResult?: Record<string, unknown> | null;
  internalNotes?: string | null;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  submittedAt?: Date | null;
  reviewNotificationSentAt?: Date | null;
  manualEvidenceReview?: ManualEvidenceReviewRecord | null;
  createdAt: Date;
  updatedAt: Date;
}

const manualEvidenceReviewSchema = new Schema<ManualEvidenceReviewRecord>(
  {
    evidenceReviewedAt: { type: Date, required: true },
    evidenceReviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reviewSource: {
      type: String,
      enum: MANUAL_EVIDENCE_REVIEW_SOURCES,
      required: true,
    },
    emailThreadReference: {
      type: String,
      trim: true,
      maxlength: 200,
      default: null,
    },
    documentCategoriesReviewed: {
      type: [String],
      required: true,
      default: [],
      validate: {
        validator(value: string[]) {
          return (
            Array.isArray(value) &&
            value.length > 0 &&
            value.every(
              (item) =>
                typeof item === "string" &&
                item.trim().length > 0 &&
                item.length <= 80,
            )
          );
        },
        message: "At least one reviewed document category is required.",
      },
    },
    attestationConfirmedAt: { type: Date, required: true },
  },
  { _id: false },
);

const verificationDocumentSchema = new Schema<VerificationDocumentRecord>(
  {
    documentId: {
      type: String,
      trim: true,
      maxlength: 64,
    },
    objectKey: {
      type: String,
      required: true,
      trim: true,
      select: false,
      maxlength: 500,
    },
    encryptedMetadata: {
      type: String,
      select: false,
      maxlength: 4_096,
      default: null,
    },
    documentType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    mimeType: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    sizeBytes: {
      type: Number,
      min: 1,
      max: 10 * 1_024 * 1_024,
      default: null,
    },
    scanStatus: {
      type: String,
      enum: VERIFICATION_DOCUMENT_SCAN_STATUSES,
      default: "PENDING",
    },
    scanProvider: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null,
    },
    scanReferenceHash: {
      type: String,
      trim: true,
      select: false,
      maxlength: 64,
      default: null,
    },
    scannedAt: { type: Date, default: null },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const businessVerificationSchema =
  new Schema<BusinessVerificationRecord>(
    {
      companyId: {
        type: Schema.Types.ObjectId,
        ref: "Company",
        required: true,
      },
      country: {
        type: String,
        required: true,
        trim: true,
        uppercase: true,
        minlength: 2,
        maxlength: 2,
      },
      businessType: {
        type: String,
        enum: BUSINESS_TYPES,
        required: true,
      },
      legalBusinessName: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 160,
      },
      dbaName: { type: String, trim: true, maxlength: 160, default: null },
      businessEmail: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
        maxlength: 254,
      },
      businessPhone: {
        type: String,
        required: true,
        trim: true,
        maxlength: 32,
      },
      normalizedBusinessPhone: {
        type: String,
        required: true,
        select: false,
        maxlength: 20,
      },
      verifiedBusinessPhoneHash: {
        type: String,
        trim: true,
        select: false,
        minlength: 64,
        maxlength: 64,
        default: null,
      },
      website: { type: String, trim: true, maxlength: 500, default: null },
      publicBusinessProfile: {
        type: String,
        trim: true,
        maxlength: 500,
        default: null,
      },
      registeredBusinessAddress: {
        type: String,
        required: true,
        trim: true,
        maxlength: 500,
      },
      city: { type: String, required: true, trim: true, maxlength: 120 },
      stateOrProvince: {
        type: String,
        required: true,
        trim: true,
        maxlength: 80,
      },
      postalCode: {
        type: String,
        required: true,
        trim: true,
        maxlength: 24,
      },
      usdotNumber: { type: String, trim: true, maxlength: 24, default: null },
      normalizedUsdotNumber: {
        type: String,
        trim: true,
        select: false,
        maxlength: 12,
        default: null,
      },
      mcNumber: { type: String, trim: true, maxlength: 24, default: null },
      normalizedMcNumber: {
        type: String,
        trim: true,
        select: false,
        maxlength: 14,
        default: null,
      },
      mxNumber: { type: String, trim: true, maxlength: 24, default: null },
      normalizedMxNumber: {
        type: String,
        trim: true,
        select: false,
        maxlength: 14,
        default: null,
      },
      ffNumber: { type: String, trim: true, maxlength: 24, default: null },
      normalizedFfNumber: {
        type: String,
        trim: true,
        select: false,
        maxlength: 14,
        default: null,
      },
      stateBusinessRegistrationNumber: {
        type: String,
        trim: true,
        maxlength: 80,
        default: null,
      },
      normalizedStateBusinessRegistrationNumber: {
        type: String,
        trim: true,
        select: false,
        maxlength: 40,
        default: null,
      },
      stateBusinessRegistrationState: {
        type: String,
        trim: true,
        maxlength: 80,
        default: null,
      },
      repairFacilityLicenseNumber: {
        type: String,
        trim: true,
        maxlength: 120,
        default: null,
      },
      towingLicenseNumber: {
        type: String,
        trim: true,
        maxlength: 120,
        default: null,
      },
      taxRegistrationType: {
        type: String,
        trim: true,
        maxlength: 40,
        default: null,
      },
      taxRegistrationLastFour: {
        type: String,
        trim: true,
        maxlength: 4,
        default: null,
      },
      authorizedRepresentativeName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
      authorizedRepresentativeJobTitle: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
      authorizedRepresentativePhone: {
        type: String,
        required: true,
        trim: true,
        maxlength: 32,
      },
      normalizedAuthorizedRepresentativePhone: {
        type: String,
        required: true,
        select: false,
        maxlength: 20,
      },
      verifiedRepresentativePhoneHash: {
        type: String,
        trim: true,
        select: false,
        minlength: 64,
        maxlength: 64,
        default: null,
      },
      authorityConfirmed: {
        type: Boolean,
        required: true,
        default: false,
      },
      authorityConfirmedAt: { type: Date, required: true },
      verifiedCompanyDomain: {
        type: String,
        trim: true,
        lowercase: true,
        select: false,
        maxlength: 253,
        default: null,
      },
      verificationDocuments: {
        type: [verificationDocumentSchema],
        required: true,
        default: [],
      },
      verificationMethod: {
        type: String,
        enum: BUSINESS_VERIFICATION_METHODS,
        required: true,
        default: "MANUAL",
      },
      verificationStatus: {
        type: String,
        enum: BUSINESS_VERIFICATION_STATUSES,
        required: true,
        default: "DRAFT",
      },
      verificationRiskScore: {
        type: Number,
        required: true,
        min: 0,
        max: 100,
        default: 0,
      },
      rejectionReason: {
        type: String,
        trim: true,
        maxlength: 1_000,
        default: null,
      },
      reviewMessage: {
        type: String,
        trim: true,
        maxlength: 2_000,
        default: null,
      },
      applicantResponse: {
        type: String,
        trim: true,
        maxlength: 2_000,
        default: null,
      },
      appealReason: {
        type: String,
        trim: true,
        maxlength: 2_000,
        default: null,
      },
      appealedAt: { type: Date, default: null },
      verificationResult: {
        type: Schema.Types.Mixed,
        select: false,
        default: null,
      },
      internalNotes: {
        type: String,
        trim: true,
        select: false,
        maxlength: 5_000,
        default: null,
      },
      reviewedBy: {
        type: Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      reviewedAt: { type: Date, default: null },
      submittedAt: { type: Date, default: null },
      reviewNotificationSentAt: { type: Date, default: null },
      manualEvidenceReview: {
        type: manualEvidenceReviewSchema,
        default: null,
      },
    },
    { timestamps: true, versionKey: false },
  );

businessVerificationSchema.index(
  { companyId: 1 },
  { unique: true, name: "unique_company_business_verification" },
);
businessVerificationSchema.index({
  verificationStatus: 1,
  createdAt: 1,
});
businessVerificationSchema.index({
  normalizedUsdotNumber: 1,
  verificationStatus: 1,
});
businessVerificationSchema.index({
  country: 1,
  stateBusinessRegistrationState: 1,
  normalizedStateBusinessRegistrationNumber: 1,
  verificationStatus: 1,
});
businessVerificationSchema.index({
  verifiedBusinessPhoneHash: 1,
  verificationStatus: 1,
});
businessVerificationSchema.index({
  verifiedRepresentativePhoneHash: 1,
  verificationStatus: 1,
});

export type BusinessVerificationDocument =
  HydratedDocument<BusinessVerificationRecord>;

export const BusinessVerification =
  (models.BusinessVerification as
    | Model<BusinessVerificationRecord>
    | undefined) ??
  model<BusinessVerificationRecord>(
    "BusinessVerification",
    businessVerificationSchema,
  );
