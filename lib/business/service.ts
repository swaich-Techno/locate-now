import type { ClientSession, Types } from "mongoose";
import {
  BusinessVerification,
  type BusinessVerificationDocument,
} from "@/models/business-verification";
import {
  chooseVerifiedCompanyDomain,
  normalizeBusinessRegistration,
  normalizeDocketNumber,
  normalizePhoneNumber,
  normalizeRegion,
  normalizeUsdotNumber,
} from "./normalization";
import type { BusinessType } from "./types";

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
