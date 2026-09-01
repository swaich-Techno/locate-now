import { Types, type ClientSession } from "mongoose";
import { dbConnect } from "../db";
import { HttpError } from "../http";
import { logStructuredEvent } from "../observability";
import {
  BusinessVerification,
  type BusinessVerificationDocument,
  type BusinessVerificationStatus,
  MANUAL_EVIDENCE_REVIEW_SOURCES,
  type ManualEvidenceReviewRecord,
  type ManualEvidenceReviewSource,
} from "../../models/business-verification";
import {
  AuditLog,
  Company,
  type UserRole,
} from "../../models/core";
import {
  chooseVerifiedCompanyDomain,
  normalizeBusinessRegistration,
  normalizeDocketNumber,
  normalizePhoneNumber,
  normalizeRegion,
  normalizeUsdotNumber,
} from "./normalization";
import {
  configuredBusinessVerificationProvider,
  type BusinessVerificationResult,
} from "./providers";
import {
  isMotorCarrierBusiness,
  type BusinessType,
} from "./types";
import {
  releaseReservedBusinessIdentityClaims,
  reserveBusinessIdentityClaims,
  verifiedBusinessPhoneHash,
  verifiedRepresentativePhoneHash,
} from "./identity-claims";
import { sendVerificationReviewEmail } from "./verification-review-email";

export interface BusinessVerificationDraftInput {
  companyId: Types.ObjectId;
  country: string;
  businessType: BusinessType;
  legalBusinessName: string;
  dbaName?: string;
  businessEmail: string;
  businessPhone: string;
  website?: string;
  publicBusinessProfile?: string;
  registeredBusinessAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  usdotNumber?: string;
  mcNumber?: string;
  mxNumber?: string;
  ffNumber?: string;
  stateBusinessRegistrationNumber?: string;
  stateBusinessRegistrationState?: string;
  authorizedRepresentativeName: string;
  authorizedRepresentativeJobTitle: string;
  authorizedRepresentativePhone: string;
  authorityConfirmed: boolean;
  authorityConfirmedAt: Date;
}

export interface VerificationActor {
  id: string;
  email: string;
  role: UserRole;
  ipAddress?: string;
  userAgent?: string;
}

export interface VerificationDraftUpdate {
  website?: string;
  publicBusinessProfile?: string;
  stateBusinessRegistrationNumber?: string;
  stateBusinessRegistrationState?: string;
  repairFacilityLicenseNumber?: string;
  towingLicenseNumber?: string;
  taxRegistrationType?: string;
  taxRegistrationLastFour?: string;
  applicantResponse?: string;
}

export const ADMIN_VERIFICATION_ACTIONS = [
  "EMAIL_REVIEW_PACKET",
  "APPROVE",
  "REJECT",
  "REQUEST_MORE_INFORMATION",
  "SUSPEND",
  "SAVE_NOTES",
] as const;

export type AdminVerificationAction =
  (typeof ADMIN_VERIFICATION_ACTIONS)[number];

export const MANUAL_EVIDENCE_ATTESTATION_TEXT =
  "I confirm I reviewed the required business documents received through the approved company-verification email channel and the supplied information is sufficient for manual approval.";

export interface ManualEvidenceAttestationInput {
  reviewSource: ManualEvidenceReviewSource;
  documentCategoriesReviewed: string[];
  emailThreadReference?: string;
  attestationConfirmed: boolean;
}

export interface VerificationDocumentSummary {
  id?: string;
  documentType: string;
  uploadedAt: string;
  mimeType?: string;
  sizeBytes?: number;
  scanStatus?: string;
}

export interface CompanyVerificationView {
  id: string;
  companyId: string;
  country: string;
  businessType: BusinessType;
  legalBusinessName: string;
  dbaName: string | null;
  businessEmail: string;
  businessPhone: string;
  website: string | null;
  publicBusinessProfile: string | null;
  registeredBusinessAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  usdotNumber: string | null;
  mcNumber: string | null;
  mxNumber: string | null;
  ffNumber: string | null;
  stateBusinessRegistrationNumber: string | null;
  stateBusinessRegistrationState: string | null;
  repairFacilityLicenseNumber: string | null;
  towingLicenseNumber: string | null;
  taxRegistrationType: string | null;
  taxRegistrationLastFour: string | null;
  authorizedRepresentativeName: string;
  authorizedRepresentativeJobTitle: string;
  authorizedRepresentativePhone: string;
  authorityConfirmed: boolean;
  documents: VerificationDocumentSummary[];
  verificationMethod: "MANUAL" | "FMCSA";
  verificationStatus: BusinessVerificationStatus;
  verificationRiskScore: number;
  rejectionReason: string | null;
  reviewMessage: string | null;
  applicantResponse: string | null;
  appealReason: string | null;
  appealedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canSubmit: boolean;
  canAppeal: boolean;
}

export interface AdminVerificationView extends CompanyVerificationView {
  internalNotes: string | null;
  verificationResult: Record<string, unknown> | null;
  reviewedBy: string | null;
  reviewNotificationSentAt: string | null;
  manualEvidenceReview: {
    evidenceReviewedAt: string;
    evidenceReviewedBy: string;
    reviewSource: ManualEvidenceReviewSource;
    emailThreadReference: string | null;
    documentCategoriesReviewed: string[];
    attestationConfirmedAt: string;
  } | null;
}

type VerificationSerializationInput =
  Partial<Record<keyof BusinessVerificationDocument, unknown>> & {
    _id?: unknown;
    companyId?: unknown;
    businessType?: unknown;
    verificationStatus?: unknown;
    verificationMethod?: unknown;
    verificationDocuments?: unknown;
  };

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalStringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function dateValue(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function objectIdValue(value: unknown): string {
  if (
    value &&
    typeof value === "object" &&
    "toString" in value &&
    typeof value.toString === "function"
  ) {
    return value.toString();
  }
  return String(value ?? "");
}

function documentSummaries(value: unknown): VerificationDocumentSummary[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((document) => {
    if (!document || typeof document !== "object") return [];
    const row = document as Record<string, unknown>;
    const documentType = stringValue(row.documentType);
    const uploadedAt = dateValue(row.uploadedAt);
    if (!documentType || !uploadedAt) return [];
    const documentId = stringValue(row.documentId);
    const mimeType = stringValue(row.mimeType);
    const sizeBytes =
      typeof row.sizeBytes === "number" ? row.sizeBytes : undefined;
    const scanStatus = stringValue(row.scanStatus);
    return [
      {
        documentType,
        uploadedAt,
        ...(documentId ? { id: documentId } : {}),
        ...(mimeType ? { mimeType } : {}),
        ...(sizeBytes ? { sizeBytes } : {}),
        ...(scanStatus ? { scanStatus } : {}),
      },
    ];
  });
}

function serializeManualEvidenceReview(
  value: unknown,
): AdminVerificationView["manualEvidenceReview"] {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const reviewSource = stringValue(record.reviewSource);
  if (
    !(MANUAL_EVIDENCE_REVIEW_SOURCES as readonly string[]).includes(
      reviewSource,
    )
  ) {
    return null;
  }
  const evidenceReviewedAt = dateValue(record.evidenceReviewedAt);
  const attestationConfirmedAt = dateValue(record.attestationConfirmedAt);
  const categories = Array.isArray(record.documentCategoriesReviewed)
    ? record.documentCategoriesReviewed.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0,
      )
    : [];
  if (
    !evidenceReviewedAt ||
    !attestationConfirmedAt ||
    categories.length === 0
  ) {
    return null;
  }
  return {
    evidenceReviewedAt,
    evidenceReviewedBy: objectIdValue(record.evidenceReviewedBy),
    reviewSource: reviewSource as ManualEvidenceReviewSource,
    emailThreadReference: optionalStringValue(record.emailThreadReference),
    documentCategoriesReviewed: categories,
    attestationConfirmedAt,
  };
}

export function serializeCompanyVerification(
  record: VerificationSerializationInput,
): CompanyVerificationView {
  const verificationStatus =
    record.verificationStatus as BusinessVerificationStatus;
  return {
    id: objectIdValue(record._id),
    companyId: objectIdValue(record.companyId),
    country: stringValue(record.country),
    businessType: record.businessType as BusinessType,
    legalBusinessName: stringValue(record.legalBusinessName),
    dbaName: optionalStringValue(record.dbaName),
    businessEmail: stringValue(record.businessEmail),
    businessPhone: stringValue(record.businessPhone),
    website: optionalStringValue(record.website),
    publicBusinessProfile: optionalStringValue(
      record.publicBusinessProfile,
    ),
    registeredBusinessAddress: stringValue(
      record.registeredBusinessAddress,
    ),
    city: stringValue(record.city),
    stateOrProvince: stringValue(record.stateOrProvince),
    postalCode: stringValue(record.postalCode),
    usdotNumber: optionalStringValue(record.usdotNumber),
    mcNumber: optionalStringValue(record.mcNumber),
    mxNumber: optionalStringValue(record.mxNumber),
    ffNumber: optionalStringValue(record.ffNumber),
    stateBusinessRegistrationNumber: optionalStringValue(
      record.stateBusinessRegistrationNumber,
    ),
    stateBusinessRegistrationState: optionalStringValue(
      record.stateBusinessRegistrationState,
    ),
    repairFacilityLicenseNumber: optionalStringValue(
      record.repairFacilityLicenseNumber,
    ),
    towingLicenseNumber: optionalStringValue(record.towingLicenseNumber),
    taxRegistrationType: optionalStringValue(record.taxRegistrationType),
    taxRegistrationLastFour: optionalStringValue(
      record.taxRegistrationLastFour,
    ),
    authorizedRepresentativeName: stringValue(
      record.authorizedRepresentativeName,
    ),
    authorizedRepresentativeJobTitle: stringValue(
      record.authorizedRepresentativeJobTitle,
    ),
    authorizedRepresentativePhone: stringValue(
      record.authorizedRepresentativePhone,
    ),
    authorityConfirmed: record.authorityConfirmed === true,
    documents: documentSummaries(record.verificationDocuments),
    verificationMethod:
      record.verificationMethod === "FMCSA" ? "FMCSA" : "MANUAL",
    verificationStatus,
    verificationRiskScore:
      typeof record.verificationRiskScore === "number"
        ? record.verificationRiskScore
        : 0,
    rejectionReason: optionalStringValue(record.rejectionReason),
    reviewMessage: optionalStringValue(record.reviewMessage),
    applicantResponse: optionalStringValue(record.applicantResponse),
    appealReason: optionalStringValue(record.appealReason),
    appealedAt: dateValue(record.appealedAt),
    submittedAt: dateValue(record.submittedAt),
    reviewedAt: dateValue(record.reviewedAt),
    createdAt: dateValue(record.createdAt) ?? new Date(0).toISOString(),
    updatedAt: dateValue(record.updatedAt) ?? new Date(0).toISOString(),
    canEdit: verificationStatus === "DRAFT",
    canSubmit: verificationStatus === "DRAFT",
    canAppeal:
      verificationStatus === "REJECTED" ||
      verificationStatus === "SUSPENDED",
  };
}

export function serializeAdminVerification(
  record: VerificationSerializationInput,
): AdminVerificationView {
  const publicView = serializeCompanyVerification(record);
  const result =
    record.verificationResult &&
    typeof record.verificationResult === "object" &&
    !Array.isArray(record.verificationResult)
      ? (record.verificationResult as Record<string, unknown>)
      : null;
  return {
    ...publicView,
    internalNotes: optionalStringValue(record.internalNotes),
    verificationResult: result,
    reviewedBy: record.reviewedBy
      ? objectIdValue(record.reviewedBy)
      : null,
    reviewNotificationSentAt: dateValue(record.reviewNotificationSentAt),
    manualEvidenceReview: serializeManualEvidenceReview(
      record.manualEvidenceReview,
    ),
  };
}

function assertManualEvidenceAttestation(input: {
  attestation?: ManualEvidenceAttestationInput;
  reviewNotificationSentAt?: Date | null;
  actorId: string;
}): ManualEvidenceReviewRecord {
  const attestation = input.attestation;
  if (!attestation?.attestationConfirmed) {
    throw new HttpError(
      422,
      "VERIFICATION_EVIDENCE_ATTESTATION_REQUIRED",
      "Confirm that you reviewed the required business evidence before approving this company.",
    );
  }
  const documentCategoriesReviewed = [
    ...new Set(
      attestation.documentCategoriesReviewed
        .map((category) => category.trim())
        .filter(Boolean),
    ),
  ];
  if (documentCategoriesReviewed.length === 0) {
    throw new HttpError(
      422,
      "VERIFICATION_DOCUMENT_CATEGORIES_REQUIRED",
      "Select at least one document category you reviewed.",
    );
  }
  if (
    !(MANUAL_EVIDENCE_REVIEW_SOURCES as readonly string[]).includes(
      attestation.reviewSource,
    )
  ) {
    throw new HttpError(
      422,
      "VERIFICATION_EVIDENCE_SOURCE_INVALID",
      "Choose a valid evidence review source.",
    );
  }
  if (
    (attestation.reviewSource === "EMAIL_CHANNEL" ||
      attestation.reviewSource === "BOTH") &&
    !input.reviewNotificationSentAt
  ) {
    throw new HttpError(
      409,
      "VERIFICATION_REVIEW_EMAIL_REQUIRED",
      "Email the administrator review packet before approving evidence received through the email channel.",
    );
  }
  const occurredAt = new Date();
  return {
    evidenceReviewedAt: occurredAt,
    evidenceReviewedBy: new Types.ObjectId(input.actorId),
    reviewSource: attestation.reviewSource,
    emailThreadReference: cleanOptionalInput(
      attestation.emailThreadReference,
    ),
    documentCategoriesReviewed,
    attestationConfirmedAt: occurredAt,
  };
}

export function canApplyAdminVerificationAction(
  status: BusinessVerificationStatus,
  action: AdminVerificationAction,
): boolean {
  if (action === "SAVE_NOTES") return true;
  if (action === "EMAIL_REVIEW_PACKET") {
    return [
      "SUBMITTED",
      "AUTOMATIC_REVIEW",
      "MANUAL_REVIEW",
      "REJECTED",
    ].includes(status);
  }
  if (action === "APPROVE") {
    return [
      "SUBMITTED",
      "AUTOMATIC_REVIEW",
      "MANUAL_REVIEW",
      "REJECTED",
    ].includes(status);
  }
  if (action === "REJECT" || action === "REQUEST_MORE_INFORMATION") {
    return [
      "SUBMITTED",
      "AUTOMATIC_REVIEW",
      "MANUAL_REVIEW",
    ].includes(status);
  }
  return action === "SUSPEND" && status === "VERIFIED";
}

async function writeVerificationAudit(input: {
  verification: BusinessVerificationDocument;
  actor: VerificationActor;
  action: string;
  beforeStatus?: BusinessVerificationStatus;
  metadata?: Record<string, unknown>;
  session?: ClientSession;
}): Promise<void> {
  const record = {
    companyId: input.verification.companyId,
    actorId: input.actor.id,
    actorEmail: input.actor.email,
    actorRole: input.actor.role,
    action: input.action,
    entityType: "BusinessVerification",
    entityId: input.verification._id.toString(),
    ipAddress: input.actor.ipAddress ?? null,
    userAgent: input.actor.userAgent ?? null,
    metadata: {
      ...(input.beforeStatus
        ? { beforeStatus: input.beforeStatus }
        : {}),
      status: input.verification.verificationStatus,
      ...(input.metadata ?? {}),
    },
  };
  if (input.session) {
    await AuditLog.create([record], { session: input.session });
    return;
  }
  await AuditLog.create(record);
}

async function findVerificationForCompany(
  companyId: string,
  includeAdminFields = false,
): Promise<BusinessVerificationDocument> {
  let query = BusinessVerification.findOne({ companyId }).select(
    [
      "+normalizedUsdotNumber",
      "+normalizedMcNumber",
      "+normalizedMxNumber",
      "+normalizedFfNumber",
      "+normalizedStateBusinessRegistrationNumber",
      "+verifiedCompanyDomain",
    ].join(" "),
  );
  if (includeAdminFields) {
    query = query.select("+internalNotes +verificationResult");
  }
  const verification = await query;
  if (!verification) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  return verification;
}

export async function getCompanyVerificationView(
  companyId: string,
): Promise<CompanyVerificationView> {
  const verification = await findVerificationForCompany(companyId);
  return serializeCompanyVerification(
    verification.toObject() as VerificationSerializationInput,
  );
}

function cleanOptionalInput(value: string | undefined): string | null {
  return value?.trim() || null;
}

export async function updateBusinessVerificationDraft(
  companyId: string,
  input: VerificationDraftUpdate,
  actor: VerificationActor,
): Promise<CompanyVerificationView> {
  const verification = await findVerificationForCompany(companyId);
  if (verification.verificationStatus !== "DRAFT") {
    throw new HttpError(
      409,
      "VERIFICATION_NOT_EDITABLE",
      "Verification details can be edited only while more information is requested or before submission.",
    );
  }

  try {
    if (input.website !== undefined) {
      verification.website = cleanOptionalInput(input.website);
    }
    if (input.publicBusinessProfile !== undefined) {
      verification.publicBusinessProfile = cleanOptionalInput(
        input.publicBusinessProfile,
      );
    }
    if (input.stateBusinessRegistrationNumber !== undefined) {
      verification.stateBusinessRegistrationNumber = cleanOptionalInput(
        input.stateBusinessRegistrationNumber,
      );
      verification.normalizedStateBusinessRegistrationNumber =
        verification.stateBusinessRegistrationNumber
          ? normalizeBusinessRegistration(
              verification.stateBusinessRegistrationNumber,
            )
          : null;
    }
    if (input.stateBusinessRegistrationState !== undefined) {
      verification.stateBusinessRegistrationState = input
        .stateBusinessRegistrationState
        ? normalizeRegion(input.stateBusinessRegistrationState)
        : null;
    }
  } catch (error) {
    throw new HttpError(
      422,
      "INVALID_VERIFICATION_DETAILS",
      error instanceof Error
        ? error.message
        : "Check the business verification details.",
    );
  }

  if (input.repairFacilityLicenseNumber !== undefined) {
    verification.repairFacilityLicenseNumber = cleanOptionalInput(
      input.repairFacilityLicenseNumber,
    );
  }
  if (input.towingLicenseNumber !== undefined) {
    verification.towingLicenseNumber = cleanOptionalInput(
      input.towingLicenseNumber,
    );
  }
  if (input.taxRegistrationType !== undefined) {
    verification.taxRegistrationType = cleanOptionalInput(
      input.taxRegistrationType,
    );
  }
  if (input.taxRegistrationLastFour !== undefined) {
    verification.taxRegistrationLastFour = cleanOptionalInput(
      input.taxRegistrationLastFour,
    );
  }
  if (input.applicantResponse !== undefined) {
    verification.applicantResponse = cleanOptionalInput(
      input.applicantResponse,
    );
  }
  verification.verifiedCompanyDomain = chooseVerifiedCompanyDomain({
    businessEmail: verification.businessEmail,
    website: verification.website,
  });
  await verification.save();
  await writeVerificationAudit({
    verification,
    actor,
    action: "BUSINESS_VERIFICATION_DRAFT_UPDATED",
    metadata: { changedFields: Object.keys(input).sort() },
  });
  return serializeCompanyVerification(
    verification.toObject() as VerificationSerializationInput,
  );
}

function assertVerificationSubmissionComplete(
  verification: BusinessVerificationDocument,
): void {
  if (!verification.authorityConfirmed) {
    throw new HttpError(
      422,
      "AUTHORITY_CONFIRMATION_REQUIRED",
      "Confirm that you are authorized to act for this business.",
    );
  }
  if (
    verification.country === "US" &&
    isMotorCarrierBusiness(verification.businessType) &&
    !verification.normalizedUsdotNumber
  ) {
    throw new HttpError(
      422,
      "USDOT_REQUIRED",
      "A USDOT number is required for US motor carriers and private fleets.",
    );
  }
  if (
    !isMotorCarrierBusiness(verification.businessType) &&
    (!verification.normalizedStateBusinessRegistrationNumber ||
      (!verification.website &&
        !verification.publicBusinessProfile))
  ) {
    throw new HttpError(
      422,
      "REPAIR_BUSINESS_EVIDENCE_REQUIRED",
      "Repair and roadside businesses require a registration number plus a website or public business profile.",
    );
  }
  if (
    !isMotorCarrierBusiness(verification.businessType) &&
    !verification.verificationDocuments.some(
      (document) => document.scanStatus === "CLEAN",
    )
  ) {
    throw new HttpError(
      422,
      "CLEAN_SUPPORTING_DOCUMENT_REQUIRED",
      "Repair, roadside, towing, and maintenance businesses must attach at least one supporting document that passes the security scan.",
    );
  }
}

function providerResultRecord(
  result: BusinessVerificationResult,
): Record<string, unknown> {
  return {
    provider: result.provider,
    status: result.status,
    riskScore: result.riskScore,
    matchedFields: [...result.matchedFields],
    mismatchedFields: [...result.mismatchedFields],
    reason: result.reason,
    providerReference: result.providerReference ?? null,
    checkedAt: new Date().toISOString(),
  };
}

const PRIVATE_VERIFICATION_IDENTITY_FIELDS = [
  "+normalizedUsdotNumber",
  "+normalizedMcNumber",
  "+normalizedMxNumber",
  "+normalizedFfNumber",
  "+normalizedStateBusinessRegistrationNumber",
  "+verifiedBusinessPhoneHash",
  "+verifiedRepresentativePhoneHash",
  "+verifiedCompanyDomain",
  "+internalNotes",
  "+verificationResult",
].join(" ");

export async function emailBusinessVerificationReviewPacket(input: {
  verificationId: string;
  actor: VerificationActor;
}): Promise<AdminVerificationView> {
  const connection = await dbConnect();
  const verification = await BusinessVerification.findById(
    input.verificationId,
  ).select(PRIVATE_VERIFICATION_IDENTITY_FIELDS);
  if (!verification) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  if (
    !canApplyAdminVerificationAction(
      verification.verificationStatus,
      "EMAIL_REVIEW_PACKET",
    )
  ) {
    throw new HttpError(
      409,
      "VERIFICATION_REVIEW_EMAIL_UNAVAILABLE",
      "A review email is not available for this verification state.",
    );
  }

  const submittedAt = verification.submittedAt ?? verification.updatedAt;
  const delivery = await sendVerificationReviewEmail({
    verificationId: verification._id.toString(),
    legalBusinessName: verification.legalBusinessName,
    businessEmail: verification.businessEmail,
    submittedAt,
    documents: documentSummaries(verification.verificationDocuments),
  });
  if (delivery !== "SENT") {
    throw new HttpError(
      503,
      "VERIFICATION_REVIEW_EMAIL_NOT_CONFIGURED",
      "Administrator review email is not configured.",
    );
  }

  const session = await connection.startSession();
  const committed: { verification: BusinessVerificationDocument | null } = {
    verification: null,
  };
  try {
    await session.withTransaction(async () => {
      const sentAt = new Date();
      const updated = await BusinessVerification.findOneAndUpdate(
        {
          _id: verification._id,
          verificationStatus: verification.verificationStatus,
        },
        { $set: { reviewNotificationSentAt: sentAt } },
        { new: true, session },
      ).select(PRIVATE_VERIFICATION_IDENTITY_FIELDS);
      if (!updated) {
        throw new HttpError(
          409,
          "VERIFICATION_STATE_CHANGED",
          "The verification changed while the review email was being recorded.",
        );
      }
      await writeVerificationAudit({
        verification: updated,
        actor: input.actor,
        action: "BUSINESS_VERIFICATION_REVIEW_EMAIL_SENT",
        beforeStatus: verification.verificationStatus,
        metadata: { documentCount: updated.verificationDocuments.length },
        session,
      });
      committed.verification = updated;
    });
  } finally {
    await session.endSession();
  }

  if (!committed.verification) {
    throw new HttpError(
      409,
      "VERIFICATION_STATE_CHANGED",
      "The review email could not be recorded.",
    );
  }
  return serializeAdminVerification(
    committed.verification.toObject() as VerificationSerializationInput,
  );
}

function verifiedPhoneHashFields(
  verification: Pick<
    BusinessVerificationDocument,
    "businessPhone" | "authorizedRepresentativePhone"
  >,
) {
  return {
    verifiedBusinessPhoneHash: verifiedBusinessPhoneHash(
      verification.businessPhone,
    ),
    verifiedRepresentativePhoneHash:
      verifiedRepresentativePhoneHash(
        verification.authorizedRepresentativePhone,
      ),
  };
}

async function applyAutomaticVerificationResult(input: {
  verificationId: string;
  submittedAt: Date;
  result: BusinessVerificationResult;
  actor: VerificationActor;
}): Promise<BusinessVerificationDocument> {
  const connection = await dbConnect();
  const session = await connection.startSession();
  const committed: { verification: BusinessVerificationDocument | null } = {
    verification: null,
  };

  try {
    await session.withTransaction(async () => {
      const current = await BusinessVerification.findById(
        input.verificationId,
      )
        .select(PRIVATE_VERIFICATION_IDENTITY_FIELDS)
        .session(session);
      if (!current) {
        throw new HttpError(
          404,
          "BUSINESS_VERIFICATION_NOT_FOUND",
          "Business verification was not found.",
        );
      }

      if (
        current.verificationStatus !== "SUBMITTED" ||
        current.submittedAt?.getTime() !== input.submittedAt.getTime()
      ) {
        committed.verification = current;
        return;
      }

      const occurredAt = new Date();
      if (input.result.status === "VERIFIED") {
        await reserveBusinessIdentityClaims({
          verification: current,
          includeVerifiedPhones: true,
          claimState: "VERIFIED",
          occurredAt,
          session,
        });
      } else if (input.result.status === "REJECTED") {
        await releaseReservedBusinessIdentityClaims({
          verificationId: current._id,
          session,
        });
      }

      const statusFields: Record<string, unknown> = {
        verificationMethod: input.result.provider,
        verificationStatus: input.result.status,
        verificationRiskScore: Math.max(
          0,
          Math.min(100, input.result.riskScore),
        ),
        verificationResult: providerResultRecord(input.result),
        rejectionReason:
          input.result.status === "REJECTED"
            ? input.result.reason
            : null,
        reviewMessage:
          input.result.status === "REJECTED"
            ? input.result.reason
            : input.result.status === "MANUAL_REVIEW"
              ? "Your submission is in the Locate Now manual review queue."
              : "Your business is verified. You may now activate an eligible trial or paid plan.",
        ...(input.result.status === "VERIFIED"
          ? verifiedPhoneHashFields(current)
          : {}),
      };
      const updated = await BusinessVerification.findOneAndUpdate(
        {
          _id: current._id,
          verificationStatus: "SUBMITTED",
          submittedAt: input.submittedAt,
        },
        { $set: statusFields },
        { new: true, session },
      ).select(PRIVATE_VERIFICATION_IDENTITY_FIELDS);
      if (!updated) {
        throw new HttpError(
          409,
          "VERIFICATION_STATE_CHANGED",
          "The verification changed while the provider result was being applied.",
        );
      }

      if (input.result.status === "VERIFIED") {
        const companyUpdate = await Company.updateOne(
          { _id: updated.companyId },
          { $set: { onboardingComplete: true } },
          { session },
        );
        if (companyUpdate.matchedCount !== 1) {
          throw new HttpError(
            409,
            "COMPANY_NOT_FOUND",
            "The company record is unavailable for verification.",
          );
        }
      }
      await writeVerificationAudit({
        verification: updated,
        actor: input.actor,
        action: `BUSINESS_VERIFICATION_${input.result.status}`,
        beforeStatus: "SUBMITTED",
        metadata: {
          provider: input.result.provider,
          matchedFieldCount: input.result.matchedFields.length,
          mismatchedFieldCount: input.result.mismatchedFields.length,
        },
        session,
      });
      committed.verification = updated;
    });
  } finally {
    await session.endSession();
  }

  if (!committed.verification) {
    throw new HttpError(
      409,
      "VERIFICATION_STATE_CHANGED",
      "The verification changed while the provider result was being applied.",
    );
  }
  return committed.verification;
}

export async function submitBusinessVerification(
  companyId: string,
  actor: VerificationActor,
): Promise<CompanyVerificationView> {
  const connection = await dbConnect();
  const session = await connection.startSession();
  const submitted: {
    verification: BusinessVerificationDocument | null;
    submittedAt: Date | null;
  } = { verification: null, submittedAt: null };

  try {
    await session.withTransaction(async () => {
      const verification = await BusinessVerification.findOne({
        companyId,
      })
        .select(PRIVATE_VERIFICATION_IDENTITY_FIELDS)
        .session(session);
      if (!verification) {
        throw new HttpError(
          404,
          "BUSINESS_VERIFICATION_NOT_FOUND",
          "Business verification was not found.",
        );
      }
      if (verification.verificationStatus !== "DRAFT") {
        throw new HttpError(
          409,
          "VERIFICATION_ALREADY_SUBMITTED",
          "This verification is not awaiting submission.",
        );
      }
      assertVerificationSubmissionComplete(verification);

      const submittedAt = new Date();
      await reserveBusinessIdentityClaims({
        verification,
        includeVerifiedPhones: false,
        claimState: "RESERVED",
        occurredAt: submittedAt,
        session,
      });
      const updated = await BusinessVerification.findOneAndUpdate(
        {
          _id: verification._id,
          companyId,
          verificationStatus: "DRAFT",
        },
        {
          $set: {
            verificationStatus: "SUBMITTED",
            submittedAt,
            reviewNotificationSentAt: null,
            rejectionReason: null,
            reviewMessage: null,
          },
        },
        { new: true, session },
      ).select(PRIVATE_VERIFICATION_IDENTITY_FIELDS);
      if (!updated) {
        throw new HttpError(
          409,
          "VERIFICATION_STATE_CHANGED",
          "The verification changed before it could be submitted.",
        );
      }
      await writeVerificationAudit({
        verification: updated,
        actor,
        action: "BUSINESS_VERIFICATION_SUBMITTED",
        beforeStatus: "DRAFT",
        session,
      });
      submitted.verification = updated;
      submitted.submittedAt = submittedAt;
    });
  } finally {
    await session.endSession();
  }

  const submittedVerification = submitted.verification;
  const submittedAt = submitted.submittedAt;
  if (!submittedVerification || !submittedAt) {
    throw new HttpError(
      409,
      "VERIFICATION_STATE_CHANGED",
      "The verification changed before it could be submitted.",
    );
  }

  let result: BusinessVerificationResult;
  try {
    result = await configuredBusinessVerificationProvider().verify({
      country: submittedVerification.country,
      businessType: submittedVerification.businessType,
      legalBusinessName: submittedVerification.legalBusinessName,
      dbaName: submittedVerification.dbaName,
      normalizedUsdotNumber:
        submittedVerification.normalizedUsdotNumber,
      normalizedMcNumber: submittedVerification.normalizedMcNumber,
      normalizedMxNumber: submittedVerification.normalizedMxNumber,
      normalizedFfNumber: submittedVerification.normalizedFfNumber,
      stateOrProvince: submittedVerification.stateOrProvince,
    });
  } catch {
    result = {
      provider: "MANUAL",
      status: "MANUAL_REVIEW",
      riskScore: 10,
      matchedFields: [],
      mismatchedFields: [],
      reason:
        "The automatic provider was unavailable. This submission was safely routed to manual review.",
    };
  }

  let verification: BusinessVerificationDocument;
  try {
    verification = await applyAutomaticVerificationResult({
      verificationId: submittedVerification._id.toString(),
      submittedAt,
      result,
      actor,
    });
  } catch (error) {
    if (
      !(error instanceof HttpError) ||
      error.code !== "BUSINESS_IDENTITY_IN_USE" ||
      result.status !== "VERIFIED"
    ) {
      throw error;
    }
    verification = await applyAutomaticVerificationResult({
      verificationId: submittedVerification._id.toString(),
      submittedAt,
      result: {
        provider: result.provider,
        status: "MANUAL_REVIEW",
        riskScore: Math.max(50, result.riskScore),
        matchedFields: [],
        mismatchedFields: ["protected_business_identity"],
        reason:
          "A protected business identity requires manual conflict review.",
        providerReference: result.providerReference,
      },
      actor,
    });
  }

  if (
    canApplyAdminVerificationAction(
      verification.verificationStatus,
      "EMAIL_REVIEW_PACKET",
    )
  ) {
    try {
      await emailBusinessVerificationReviewPacket({
        verificationId: verification._id.toString(),
        actor,
      });
    } catch (error) {
      logStructuredEvent({
        level: "warn",
        event: "verification_review_email_not_sent",
        code:
          error instanceof HttpError
            ? error.code
            : "VERIFICATION_REVIEW_EMAIL_FAILED",
        status: error instanceof HttpError ? error.status : 500,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }

  return serializeCompanyVerification(
    verification.toObject() as VerificationSerializationInput,
  );
}

export async function appealBusinessVerification(
  companyId: string,
  reason: string,
  actor: VerificationActor,
): Promise<CompanyVerificationView> {
  const verification = await findVerificationForCompany(companyId);
  if (
    verification.verificationStatus !== "REJECTED" &&
    verification.verificationStatus !== "SUSPENDED"
  ) {
    throw new HttpError(
      409,
      "VERIFICATION_APPEAL_UNAVAILABLE",
      "An appeal is available only for a rejected or suspended verification.",
    );
  }
  const beforeStatus = verification.verificationStatus;
  verification.verificationStatus = "MANUAL_REVIEW";
  verification.appealReason = reason.trim();
  verification.appealedAt = new Date();
  verification.reviewMessage =
    "Your appeal is in the Locate Now manual review queue.";
  await verification.save();
  await writeVerificationAudit({
    verification,
    actor,
    action: "BUSINESS_VERIFICATION_APPEALED",
    beforeStatus,
    metadata: { appealSubmitted: true },
  });
  try {
    await emailBusinessVerificationReviewPacket({
      verificationId: verification._id.toString(),
      actor,
    });
  } catch (error) {
    logStructuredEvent({
      level: "warn",
      event: "verification_review_email_not_sent",
      code:
        error instanceof HttpError
          ? error.code
          : "VERIFICATION_REVIEW_EMAIL_FAILED",
      status: error instanceof HttpError ? error.status : 500,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
  return serializeCompanyVerification(
    verification.toObject() as VerificationSerializationInput,
  );
}

export async function reviewBusinessVerification(input: {
  verificationId: string;
  action: AdminVerificationAction;
  reason?: string;
  internalNotes?: string;
  attestation?: ManualEvidenceAttestationInput;
  actor: VerificationActor;
}): Promise<AdminVerificationView> {
  if (input.action === "EMAIL_REVIEW_PACKET") {
    return emailBusinessVerificationReviewPacket({
      verificationId: input.verificationId,
      actor: input.actor,
    });
  }
  const connection = await dbConnect();
  const session = await connection.startSession();
  const committed: { verification: BusinessVerificationDocument | null } = {
    verification: null,
  };

  try {
    await session.withTransaction(async () => {
      const verification = await BusinessVerification.findById(
        input.verificationId,
      )
        .select(PRIVATE_VERIFICATION_IDENTITY_FIELDS)
        .session(session);
      if (!verification) {
        throw new HttpError(
          404,
          "BUSINESS_VERIFICATION_NOT_FOUND",
          "Business verification was not found.",
        );
      }
      if (
        !canApplyAdminVerificationAction(
          verification.verificationStatus,
          input.action,
        )
      ) {
        throw new HttpError(
          409,
          "INVALID_VERIFICATION_TRANSITION",
          `${input.action.replaceAll("_", " ").toLowerCase()} is not available from ${verification.verificationStatus.replaceAll("_", " ").toLowerCase()}.`,
        );
      }
      if (
        ["REJECT", "REQUEST_MORE_INFORMATION", "SUSPEND"].includes(
          input.action,
        ) &&
        !input.reason?.trim()
      ) {
        throw new HttpError(
          422,
          "VERIFICATION_REASON_REQUIRED",
          "Enter a clear reason for this action.",
        );
      }

      const beforeStatus = verification.verificationStatus;
      const occurredAt = new Date();
      const fields: Record<string, unknown> = {};
      if (input.internalNotes !== undefined) {
        fields.internalNotes = cleanOptionalInput(input.internalNotes);
      }

      let nextStatus = beforeStatus;
      let approvalEvidenceReview: ManualEvidenceReviewRecord | null = null;
      if (input.action === "APPROVE") {
        approvalEvidenceReview = assertManualEvidenceAttestation({
          attestation: input.attestation,
          reviewNotificationSentAt: verification.reviewNotificationSentAt,
          actorId: input.actor.id,
        });
        assertVerificationSubmissionComplete(verification);
        await reserveBusinessIdentityClaims({
          verification,
          includeVerifiedPhones: true,
          claimState: "VERIFIED",
          occurredAt,
          session,
        });
        nextStatus = "VERIFIED";
        Object.assign(fields, {
          verificationStatus: nextStatus,
          rejectionReason: null,
          reviewMessage:
            "Your business is verified. You may now activate an eligible trial or paid plan.",
          manualEvidenceReview: approvalEvidenceReview,
          ...verifiedPhoneHashFields(verification),
        });
      } else if (input.action === "REJECT") {
        await releaseReservedBusinessIdentityClaims({
          verificationId: verification._id,
          session,
        });
        nextStatus = "REJECTED";
        Object.assign(fields, {
          verificationStatus: nextStatus,
          rejectionReason: input.reason!.trim(),
          reviewMessage: input.reason!.trim(),
        });
      } else if (input.action === "REQUEST_MORE_INFORMATION") {
        await releaseReservedBusinessIdentityClaims({
          verificationId: verification._id,
          session,
        });
        nextStatus = "DRAFT";
        Object.assign(fields, {
          verificationStatus: nextStatus,
          reviewNotificationSentAt: null,
          manualEvidenceReview: null,
          rejectionReason: null,
          reviewMessage: input.reason!.trim(),
        });
      } else if (input.action === "SUSPEND") {
        nextStatus = "SUSPENDED";
        Object.assign(fields, {
          verificationStatus: nextStatus,
          reviewMessage: input.reason!.trim(),
        });
      }

      if (input.action !== "SAVE_NOTES") {
        fields.reviewedBy = new Types.ObjectId(input.actor.id);
        fields.reviewedAt = occurredAt;
      }
      const updated = await BusinessVerification.findOneAndUpdate(
        {
          _id: verification._id,
          verificationStatus: beforeStatus,
        },
        { $set: fields },
        { new: true, session },
      ).select(PRIVATE_VERIFICATION_IDENTITY_FIELDS);
      if (!updated) {
        throw new HttpError(
          409,
          "VERIFICATION_STATE_CHANGED",
          "The verification changed before the review action was applied.",
        );
      }

      if (input.action !== "SAVE_NOTES") {
        const companyUpdate = await Company.updateOne(
          { _id: updated.companyId },
          {
            $set: {
              onboardingComplete: nextStatus === "VERIFIED",
            },
          },
          { session },
        );
        if (companyUpdate.matchedCount !== 1) {
          throw new HttpError(
            409,
            "COMPANY_NOT_FOUND",
            "The company record is unavailable for verification.",
          );
        }
      }
      await writeVerificationAudit({
        verification: updated,
        actor: input.actor,
        action:
          input.action === "SAVE_NOTES"
            ? "BUSINESS_VERIFICATION_INTERNAL_NOTES_UPDATED"
            : `BUSINESS_VERIFICATION_${input.action}`,
        beforeStatus,
        metadata: {
          reasonProvided: Boolean(input.reason?.trim()),
          internalNotesUpdated: input.internalNotes !== undefined,
          ...(approvalEvidenceReview
            ? {
                emailEvidenceReviewed: true,
                evidenceSource: approvalEvidenceReview.reviewSource,
                documentCategoriesReviewed:
                  approvalEvidenceReview.documentCategoriesReviewed,
                ...(approvalEvidenceReview.emailThreadReference
                  ? {
                      emailThreadReference:
                        approvalEvidenceReview.emailThreadReference,
                    }
                  : {}),
              }
            : {}),
        },
        session,
      });
      committed.verification = updated;
    });
  } finally {
    await session.endSession();
  }

  if (!committed.verification) {
    throw new HttpError(
      409,
      "VERIFICATION_STATE_CHANGED",
      "The verification changed before the review action was applied.",
    );
  }
  return serializeAdminVerification(
    committed.verification.toObject() as VerificationSerializationInput,
  );
}

function optionalNormalized(
  value: string | undefined,
  normalize: (input: string) => string,
): string | null {
  return value?.trim() ? normalize(value) : null;
}

export async function createBusinessVerificationDraft(
  input: BusinessVerificationDraftInput,
  session?: ClientSession,
): Promise<BusinessVerificationDocument> {
  const normalizedState = normalizeRegion(
    input.stateBusinessRegistrationState ?? input.stateOrProvince,
  );
  const businessPhone = normalizePhoneNumber(input.businessPhone);
  const representativePhone = normalizePhoneNumber(
    input.authorizedRepresentativePhone,
  );
  const verification = new BusinessVerification({
    companyId: input.companyId,
    country: input.country,
    businessType: input.businessType,
    legalBusinessName: input.legalBusinessName,
    dbaName: input.dbaName?.trim() || null,
    businessEmail: input.businessEmail,
    businessPhone,
    normalizedBusinessPhone: businessPhone,
    website: input.website?.trim() || null,
    publicBusinessProfile: input.publicBusinessProfile?.trim() || null,
    registeredBusinessAddress: input.registeredBusinessAddress,
    city: input.city,
    stateOrProvince: normalizeRegion(input.stateOrProvince),
    postalCode: input.postalCode,
    usdotNumber: input.usdotNumber?.trim() || null,
    normalizedUsdotNumber: optionalNormalized(
      input.usdotNumber,
      normalizeUsdotNumber,
    ),
    mcNumber: input.mcNumber?.trim() || null,
    normalizedMcNumber: optionalNormalized(input.mcNumber, (value) =>
      normalizeDocketNumber(value, "MC"),
    ),
    mxNumber: input.mxNumber?.trim() || null,
    normalizedMxNumber: optionalNormalized(input.mxNumber, (value) =>
      normalizeDocketNumber(value, "MX"),
    ),
    ffNumber: input.ffNumber?.trim() || null,
    normalizedFfNumber: optionalNormalized(input.ffNumber, (value) =>
      normalizeDocketNumber(value, "FF"),
    ),
    stateBusinessRegistrationNumber:
      input.stateBusinessRegistrationNumber?.trim() || null,
    normalizedStateBusinessRegistrationNumber: optionalNormalized(
      input.stateBusinessRegistrationNumber,
      normalizeBusinessRegistration,
    ),
    stateBusinessRegistrationState: normalizedState,
    authorizedRepresentativeName: input.authorizedRepresentativeName,
    authorizedRepresentativeJobTitle:
      input.authorizedRepresentativeJobTitle,
    authorizedRepresentativePhone: representativePhone,
    normalizedAuthorizedRepresentativePhone: representativePhone,
    authorityConfirmed: input.authorityConfirmed,
    authorityConfirmedAt: input.authorityConfirmedAt,
    verifiedCompanyDomain: chooseVerifiedCompanyDomain({
      businessEmail: input.businessEmail,
      website: input.website,
    }),
    verificationDocuments: [],
    verificationMethod: "MANUAL",
    verificationStatus: "DRAFT",
    verificationRiskScore: 0,
  });
  await verification.save({ session });
  return verification;
}
