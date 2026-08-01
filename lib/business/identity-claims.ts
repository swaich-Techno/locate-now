import { type ClientSession, Types } from "mongoose";
import { HttpError, isMongoDuplicateKey } from "../http";
import { keyedTrialHash } from "../trial/privacy";
import {
  BusinessIdentityClaim,
  type BusinessIdentityClaimState,
  type BusinessIdentityClaimType,
} from "../../models/business-identity-claim";

export type BusinessIdentityClaimCandidate = {
  identityType: BusinessIdentityClaimType;
  identityHash: string;
};

type VerificationIdentitySource = {
  _id: unknown;
  companyId: unknown;
  country: string;
  stateBusinessRegistrationState?: string | null;
  normalizedUsdotNumber?: string | null;
  normalizedStateBusinessRegistrationNumber?: string | null;
  businessPhone: string;
  authorizedRepresentativePhone: string;
};

export function verifiedBusinessPhoneHash(phone: string): string {
  return keyedTrialHash("trial-identity:BUSINESS_PHONE", phone);
}

export function verifiedRepresentativePhoneHash(phone: string): string {
  return keyedTrialHash("trial-identity:REPRESENTATIVE_PHONE", phone);
}

export function businessIdentityClaimCandidates(
  verification: VerificationIdentitySource,
  includeVerifiedPhones: boolean,
): BusinessIdentityClaimCandidate[] {
  const candidates: BusinessIdentityClaimCandidate[] = [];
  if (verification.normalizedUsdotNumber) {
    candidates.push({
      identityType: "USDOT",
      identityHash: keyedTrialHash(
        "business-verification-claim:USDOT",
        verification.normalizedUsdotNumber,
      ),
    });
  }
  if (verification.normalizedStateBusinessRegistrationNumber) {
    candidates.push({
      identityType: "STATE_BUSINESS_REGISTRATION",
      identityHash: keyedTrialHash(
        "business-verification-claim:STATE_BUSINESS_REGISTRATION",
        [
          verification.country,
          verification.stateBusinessRegistrationState ?? "",
          verification.normalizedStateBusinessRegistrationNumber,
        ].join(":"),
      ),
    });
  }
  if (includeVerifiedPhones) {
    candidates.push(
      {
        identityType: "VERIFIED_BUSINESS_PHONE",
        identityHash: verifiedBusinessPhoneHash(
          verification.businessPhone,
        ),
      },
      {
        identityType: "VERIFIED_REPRESENTATIVE_PHONE",
        identityHash: verifiedRepresentativePhoneHash(
          verification.authorizedRepresentativePhone,
        ),
      },
    );
  }
  return candidates;
}

function objectId(value: unknown, field: string): Types.ObjectId {
  const text = String(value);
  if (!Types.ObjectId.isValid(text)) {
    throw new Error(`Invalid ${field} for business identity claim.`);
  }
  return new Types.ObjectId(text);
}

export async function reserveBusinessIdentityClaims(input: {
  verification: VerificationIdentitySource;
  includeVerifiedPhones: boolean;
  claimState: BusinessIdentityClaimState;
  occurredAt: Date;
  session: ClientSession;
}): Promise<BusinessIdentityClaimCandidate[]> {
  const candidates = businessIdentityClaimCandidates(
    input.verification,
    input.includeVerifiedPhones,
  );
  const verificationId = objectId(
    input.verification._id,
    "verification ID",
  );
  const companyId = objectId(input.verification.companyId, "company ID");

  try {
    for (const candidate of candidates) {
      await BusinessIdentityClaim.updateOne(
        {
          verificationId,
          identityType: candidate.identityType,
          identityHash: candidate.identityHash,
        },
        {
          $setOnInsert: {
            companyId,
            verificationId,
            identityType: candidate.identityType,
            identityHash: candidate.identityHash,
            reservedAt: input.occurredAt,
          },
          $set: {
            claimState: input.claimState,
            verifiedAt:
              input.claimState === "VERIFIED" ? input.occurredAt : null,
          },
        },
        {
          upsert: true,
          session: input.session,
        },
      );
    }
  } catch (error) {
    if (!isMongoDuplicateKey(error)) throw error;
    throw new HttpError(
      409,
      "BUSINESS_IDENTITY_IN_USE",
      "These verified business details are already associated with another Locate Now company. Contact support if this is incorrect.",
    );
  }

  return candidates;
}

export async function releaseReservedBusinessIdentityClaims(input: {
  verificationId: string | Types.ObjectId;
  session: ClientSession;
}): Promise<void> {
  await BusinessIdentityClaim.deleteMany(
    {
      verificationId: input.verificationId,
      claimState: "RESERVED",
    },
    { session: input.session },
  );
}
