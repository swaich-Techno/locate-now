import { dbConnect } from "@/lib/db";
import {
  businessIdentityClaimCandidates,
  reserveBusinessIdentityClaims,
  verifiedBusinessPhoneHash,
  verifiedRepresentativePhoneHash,
} from "@/lib/business/identity-claims";
import { BusinessIdentityClaim } from "@/models/business-identity-claim";
import { BusinessVerification } from "@/models/business-verification";

const CLAIMED_STATUSES = [
  "SUBMITTED",
  "AUTOMATIC_REVIEW",
  "MANUAL_REVIEW",
  "VERIFIED",
  "SUSPENDED",
] as const;

const PRIVATE_MIGRATION_FIELDS = [
  "+normalizedUsdotNumber",
  "+normalizedStateBusinessRegistrationNumber",
  "+verifiedBusinessPhoneHash",
  "+verifiedRepresentativePhoneHash",
].join(" ");

async function main() {
  const apply = process.argv.includes("--apply");
  const connection = await dbConnect();
  try {
    const verifications = await BusinessVerification.find({
      verificationStatus: { $in: CLAIMED_STATUSES },
    }).select(PRIVATE_MIGRATION_FIELDS);
    const seen = new Map<string, string>();
    let claimCount = 0;

    for (const verification of verifications) {
      const includeVerifiedPhones = ["VERIFIED", "SUSPENDED"].includes(
        verification.verificationStatus,
      );
      for (const candidate of businessIdentityClaimCandidates(
        verification,
        includeVerifiedPhones,
      )) {
        claimCount += 1;
        const key = `${candidate.identityType}:${candidate.identityHash}`;
        const priorVerificationId = seen.get(key);
        if (
          priorVerificationId &&
          priorVerificationId !== verification._id.toString()
        ) {
          throw new Error(
            `Existing ${candidate.identityType.toLowerCase().replaceAll("_", " ")} claims conflict. Resolve duplicate active verifications before applying this migration.`,
          );
        }
        seen.set(key, verification._id.toString());
      }
    }

    const currentIndexes =
      await BusinessVerification.collection.indexes();
    const plaintextPhoneIndexes = currentIndexes.filter((index) =>
      Object.prototype.hasOwnProperty.call(
        index.key,
        "normalizedBusinessPhone",
      ),
    );

    if (!apply) {
      console.log(
        `Dry run: ${verifications.length} active verifications, ${claimCount} HMAC claims, and ${plaintextPhoneIndexes.length} legacy plaintext-phone indexes. Re-run with --apply after reviewing the backup and deployment window.`,
      );
      return;
    }

    await BusinessIdentityClaim.createIndexes();
    const session = await connection.startSession();
    try {
      await session.withTransaction(async () => {
        for (const verification of verifications) {
          const verified = ["VERIFIED", "SUSPENDED"].includes(
            verification.verificationStatus,
          );
          await reserveBusinessIdentityClaims({
            verification,
            includeVerifiedPhones: verified,
            claimState: verified ? "VERIFIED" : "RESERVED",
            occurredAt:
              verification.reviewedAt ??
              verification.submittedAt ??
              verification.updatedAt,
            session,
          });
          if (verified) {
            await BusinessVerification.updateOne(
              { _id: verification._id },
              {
                $set: {
                  verifiedBusinessPhoneHash:
                    verifiedBusinessPhoneHash(
                      verification.businessPhone,
                    ),
                  verifiedRepresentativePhoneHash:
                    verifiedRepresentativePhoneHash(
                      verification.authorizedRepresentativePhone,
                    ),
                },
              },
              { session },
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }

    await BusinessVerification.createIndexes();
    for (const index of plaintextPhoneIndexes) {
      if (index.name) {
        await BusinessVerification.collection.dropIndex(index.name);
      }
    }

    console.log(
      `Applied ${claimCount} HMAC identity claims and removed ${plaintextPhoneIndexes.length} legacy plaintext-phone indexes.`,
    );
  } finally {
    await connection.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Business identity migration failed.",
  );
  process.exitCode = 1;
});
