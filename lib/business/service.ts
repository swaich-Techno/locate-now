import { Types, type ClientSession } from "mongoose";
import { HttpError } from "../http";
import {
  BusinessVerification,
  type BusinessVerificationDocument,
  type BusinessVerificationStatus,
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
  "APPROVE",
  "REJECT",
  "REQUEST_MORE_INFORMATION",
  "SUSPEND",
  "SAVE_NOTES",
] as const;

export type AdminVerificationAction =
  (typeof ADMIN_VERIFICATION_ACTIONS)[number];

export interface VerificationDocumentSummary {
  documentType: string;
  uploadedAt: string;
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
    return [{ documentType, uploadedAt }];
  });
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
  };
}

export function canApplyAdminVerificationAction(
  status: BusinessVerificationStatus,
  action: AdminVerificationAction,
): boolean {
  if (action === "SAVE_NOTES") return true;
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
}): Promise<void> {
  await AuditLog.create({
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
  });
}

async function findVerificationForCompany(
  companyId: string,
  includeAdminFields = false,
): Promise<BusinessVerificationDocument> {
  let query = BusinessVerification.findOne({ companyId }).select(
    [
      "+normalizedBusinessPhone",
      "+normalizedAuthorizedRepresentativePhone",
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

async function assertNoConflictingVerification(
  verification: BusinessVerificationDocument,
): Promise<void> {
  const strongMatches: Record<string, string>[] = [];
  if (verification.normalizedUsdotNumber) {
    strongMatches.push({
      normalizedUsdotNumber: verification.normalizedUsdotNumber,
    });
  }
  if (verification.normalizedStateBusinessRegistrationNumber) {
    strongMatches.push({
      normalizedStateBusinessRegistrationNumber:
        verification.normalizedStateBusinessRegistrationNumber,
    });
  }

  if (
    strongMatches.length > 0 &&
    (await BusinessVerification.exists({
      _id: { $ne: verification._id },
      verificationStatus: {
        $in: [
          "SUBMITTED",
          "AUTOMATIC_REVIEW",
          "MANUAL_REVIEW",
          "VERIFIED",
          "SUSPENDED",
        ],
      },
      $or: strongMatches,
    }))
  ) {
    throw new HttpError(
      409,
      "BUSINESS_REGISTRATION_IN_USE",
      "These business registration details are already associated with another verification. Contact support if this is incorrect.",
    );
  }

  if (
    verification.normalizedBusinessPhone &&
    (await BusinessVerification.exists({
      _id: { $ne: verification._id },
      verificationStatus: { $in: ["VERIFIED", "SUSPENDED"] },
      normalizedBusinessPhone: verification.normalizedBusinessPhone,
    }))
  ) {
    throw new HttpError(
      409,
      "VERIFIED_PHONE_IN_USE",
      "This verified business phone is already associated with another Locate Now business. Contact support if this is incorrect.",
    );
  }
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

export async function submitBusinessVerification(
  companyId: string,
  actor: VerificationActor,
): Promise<CompanyVerificationView> {
  const verification = await findVerificationForCompany(companyId, true);
  if (verification.verificationStatus !== "DRAFT") {
    throw new HttpError(
      409,
      "VERIFICATION_ALREADY_SUBMITTED",
      "This verification is not awaiting submission.",
    );
  }
  assertVerificationSubmissionComplete(verification);
  await assertNoConflictingVerification(verification);

  const beforeStatus = verification.verificationStatus;
  verification.verificationStatus = "SUBMITTED";
  verification.submittedAt = new Date();
  verification.rejectionReason = null;
  verification.reviewMessage = null;
  await verification.save();
  await writeVerificationAudit({
    verification,
    actor,
    action: "BUSINESS_VERIFICATION_SUBMITTED",
    beforeStatus,
  });

  let result: BusinessVerificationResult;
  try {
    result = await configuredBusinessVerificationProvider().verify({
      country: verification.country,
      businessType: verification.businessType,
      legalBusinessName: verification.legalBusinessName,
      dbaName: verification.dbaName,
      normalizedUsdotNumber: verification.normalizedUsdotNumber,
      normalizedMcNumber: verification.normalizedMcNumber,
      normalizedMxNumber: verification.normalizedMxNumber,
      normalizedFfNumber: verification.normalizedFfNumber,
      stateOrProvince: verification.stateOrProvince,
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

  verification.verificationMethod = result.provider;
  verification.verificationStatus = result.status;
  verification.verificationRiskScore = Math.max(
    0,
    Math.min(100, result.riskScore),
  );
  verification.verificationResult = providerResultRecord(result);
  if (result.status === "REJECTED") {
    verification.rejectionReason = result.reason;
    verification.reviewMessage = result.reason;
  } else if (result.status === "MANUAL_REVIEW") {
    verification.reviewMessage =
      "Your submission is in the Locate Now manual review queue.";
  }
  await verification.save();
  await writeVerificationAudit({
    verification,
    actor,
    action: `BUSINESS_VERIFICATION_${result.status}`,
    beforeStatus: "SUBMITTED",
    metadata: {
      provider: result.provider,
      matchedFieldCount: result.matchedFields.length,
      mismatchedFieldCount: result.mismatchedFields.length,
    },
  });

  if (verification.verificationStatus === "VERIFIED") {
    await Company.updateOne(
      { _id: verification.companyId },
      { $set: { onboardingComplete: true } },
    );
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
  return serializeCompanyVerification(
    verification.toObject() as VerificationSerializationInput,
  );
}

export async function reviewBusinessVerification(input: {
  verificationId: string;
  action: AdminVerificationAction;
  reason?: string;
  internalNotes?: string;
  actor: VerificationActor;
}): Promise<AdminVerificationView> {
  const verification = await BusinessVerification.findById(
    input.verificationId,
  ).select(
    [
      "+internalNotes",
      "+verificationResult",
      "+normalizedBusinessPhone",
      "+normalizedAuthorizedRepresentativePhone",
      "+normalizedUsdotNumber",
      "+normalizedMcNumber",
      "+normalizedMxNumber",
      "+normalizedFfNumber",
      "+normalizedStateBusinessRegistrationNumber",
      "+verifiedCompanyDomain",
    ].join(" "),
  );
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
  if (input.internalNotes !== undefined) {
    verification.internalNotes = cleanOptionalInput(input.internalNotes);
  }
  if (input.action === "APPROVE") {
    verification.verificationStatus = "VERIFIED";
    verification.rejectionReason = null;
    verification.reviewMessage =
      "Your business is verified. You may now activate an eligible trial or paid plan.";
  } else if (input.action === "REJECT") {
    verification.verificationStatus = "REJECTED";
    verification.rejectionReason = input.reason!.trim();
    verification.reviewMessage = input.reason!.trim();
  } else if (input.action === "REQUEST_MORE_INFORMATION") {
    verification.verificationStatus = "DRAFT";
    verification.rejectionReason = null;
    verification.reviewMessage = input.reason!.trim();
  } else if (input.action === "SUSPEND") {
    verification.verificationStatus = "SUSPENDED";
    verification.reviewMessage = input.reason!.trim();
  }

  if (input.action !== "SAVE_NOTES") {
    verification.reviewedBy = new Types.ObjectId(input.actor.id);
    verification.reviewedAt = new Date();
  }
  await verification.save();
  await Company.updateOne(
    { _id: verification.companyId },
    {
      $set: {
        onboardingComplete:
          verification.verificationStatus === "VERIFIED",
      },
    },
  );
  await writeVerificationAudit({
    verification,
    actor: input.actor,
    action:
      input.action === "SAVE_NOTES"
        ? "BUSINESS_VERIFICATION_INTERNAL_NOTES_UPDATED"
        : `BUSINESS_VERIFICATION_${input.action}`,
    beforeStatus,
    metadata: {
      reasonProvided: Boolean(input.reason?.trim()),
      internalNotesUpdated: input.internalNotes !== undefined,
    },
  });
  return serializeAdminVerification(
    verification.toObject() as VerificationSerializationInput,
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
