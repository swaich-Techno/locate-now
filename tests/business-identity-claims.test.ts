import { readFileSync } from "node:fs";
import {
  type ClientSession,
  Types,
} from "mongoose";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  businessIdentityClaimCandidates,
  reserveBusinessIdentityClaims,
  verifiedBusinessPhoneHash,
  verifiedRepresentativePhoneHash,
} from "../lib/business/identity-claims";
import { keyedTrialHash } from "../lib/trial/privacy";
import { BusinessIdentityClaim } from "../models/business-identity-claim";
import { BusinessVerification } from "../models/business-verification";

const serviceSource = readFileSync(
  new URL("../lib/business/service.ts", import.meta.url),
  "utf8",
);
const trialServiceSource = readFileSync(
  new URL("../lib/trial/service.ts", import.meta.url),
  "utf8",
);
const migrationSource = readFileSync(
  new URL(
    "../scripts/backfill-business-identity-claims.ts",
    import.meta.url,
  ),
  "utf8",
);

function verificationFixture() {
  return {
    _id: new Types.ObjectId(),
    companyId: new Types.ObjectId(),
    country: "US",
    stateBusinessRegistrationState: "CA",
    normalizedUsdotNumber: "1234567",
    normalizedStateBusinessRegistrationNumber: "CA202600199",
    businessPhone: "+14155550123",
    authorizedRepresentativePhone: "+14155550124",
  };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv(
    "TRIAL_IDENTITY_HMAC_SECRET",
    "business-identity-test-key-with-more-than-thirty-two-characters",
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("business verification identity privacy", () => {
  it("builds only purpose-separated HMAC claims, never plaintext identity keys", () => {
    const fixture = verificationFixture();
    const registrationClaims = businessIdentityClaimCandidates(
      fixture,
      false,
    );
    const verifiedClaims = businessIdentityClaimCandidates(fixture, true);

    expect(registrationClaims.map((claim) => claim.identityType)).toEqual([
      "USDOT",
      "STATE_BUSINESS_REGISTRATION",
    ]);
    expect(verifiedClaims.map((claim) => claim.identityType)).toEqual([
      "USDOT",
      "STATE_BUSINESS_REGISTRATION",
      "VERIFIED_BUSINESS_PHONE",
      "VERIFIED_REPRESENTATIVE_PHONE",
    ]);
    for (const claim of verifiedClaims) {
      expect(claim.identityHash).toMatch(/^[a-f0-9]{64}$/);
    }
    const serialized = JSON.stringify(verifiedClaims);
    expect(serialized).not.toContain(fixture.normalizedUsdotNumber);
    expect(serialized).not.toContain(
      fixture.normalizedStateBusinessRegistrationNumber,
    );
    expect(serialized).not.toContain(fixture.businessPhone);
    expect(serialized).not.toContain(
      fixture.authorizedRepresentativePhone,
    );
  });

  it("stores phone hashes in the same purpose-separated form used by trial matching", () => {
    expect(verifiedBusinessPhoneHash("+14155550123")).toBe(
      keyedTrialHash(
        "trial-identity:BUSINESS_PHONE",
        "+14155550123",
      ),
    );
    expect(verifiedRepresentativePhoneHash("+14155550124")).toBe(
      keyedTrialHash(
        "trial-identity:REPRESENTATIVE_PHONE",
        "+14155550124",
      ),
    );
    expect(verifiedBusinessPhoneHash("+14155550123")).not.toBe(
      verifiedRepresentativePhoneHash("+14155550123"),
    );
  });

  it("keeps claim values and verified phone hashes excluded by default", () => {
    expect(
      BusinessIdentityClaim.schema.path("identityHash").options.select,
    ).toBe(false);
    expect(
      BusinessVerification.schema.path("verifiedBusinessPhoneHash")
        .options.select,
    ).toBe(false);
    expect(
      BusinessVerification.schema.path(
        "verifiedRepresentativePhoneHash",
      ).options.select,
    ).toBe(false);
  });

  it("uses unique claim indexes and no normalized plaintext-phone index", () => {
    const claimIndexes = BusinessIdentityClaim.schema.indexes();
    expect(
      claimIndexes.some(
        ([fields, options]) =>
          fields.identityType === 1 &&
          fields.identityHash === 1 &&
          options.unique === true,
      ),
    ).toBe(true);
    expect(
      claimIndexes.some(
        ([fields, options]) =>
          fields.verificationId === 1 &&
          fields.identityType === 1 &&
          options.unique === true,
      ),
    ).toBe(true);

    const verificationIndexes = BusinessVerification.schema.indexes();
    expect(
      verificationIndexes.some(
        ([fields]) => fields.verifiedBusinessPhoneHash === 1,
      ),
    ).toBe(true);
    expect(
      verificationIndexes.some(
        ([fields]) => fields.verifiedRepresentativePhoneHash === 1,
      ),
    ).toBe(true);
    expect(
      verificationIndexes.some(
        ([fields]) => fields.normalizedBusinessPhone === 1,
      ),
    ).toBe(false);
  });

  it("maps a unique-index race to a clean identity conflict", async () => {
    vi.spyOn(BusinessIdentityClaim, "updateOne").mockRejectedValueOnce({
      code: 11000,
      keyPattern: { identityType: 1, identityHash: 1 },
    } as never);

    await expect(
      reserveBusinessIdentityClaims({
        verification: verificationFixture(),
        includeVerifiedPhones: false,
        claimState: "RESERVED",
        occurredAt: new Date("2026-07-30T00:00:00.000Z"),
        session: {} as ClientSession,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "BUSINESS_IDENTITY_IN_USE",
    });
  });
});

describe("business verification identity transaction contracts", () => {
  it("atomically reserves submission claims, transitions, and writes the audit", () => {
    const submitStart = serviceSource.indexOf(
      "export async function submitBusinessVerification",
    );
    const providerCall = serviceSource.indexOf(
      "configuredBusinessVerificationProvider().verify",
      submitStart,
    );
    const submitTransaction = serviceSource.slice(
      submitStart,
      providerCall,
    );

    expect(submitTransaction).toContain("session.withTransaction");
    expect(submitTransaction).toContain(
      "reserveBusinessIdentityClaims",
    );
    expect(submitTransaction).toContain(
      "includeVerifiedPhones: false",
    );
    expect(submitTransaction).toContain(
      'verificationStatus: "DRAFT"',
    );
    expect(submitTransaction).toContain(
      "BUSINESS_VERIFICATION_SUBMITTED",
    );
    expect(submitTransaction).toContain("session,");
  });

  it("keeps the provider call outside the reservation transaction and applies it with CAS", () => {
    const applyStart = serviceSource.indexOf(
      "async function applyAutomaticVerificationResult",
    );
    const submitStart = serviceSource.indexOf(
      "export async function submitBusinessVerification",
    );
    const providerCall = serviceSource.indexOf(
      "configuredBusinessVerificationProvider().verify",
      submitStart,
    );
    const automaticApplyCall = serviceSource.indexOf(
      "await applyAutomaticVerificationResult",
      providerCall,
    );
    const applySource = serviceSource.slice(applyStart, submitStart);

    expect(providerCall).toBeGreaterThan(submitStart);
    expect(automaticApplyCall).toBeGreaterThan(providerCall);
    expect(applySource).toContain(
      'current.verificationStatus !== "SUBMITTED"',
    );
    expect(applySource).toContain(
      "current.submittedAt?.getTime() !== input.submittedAt.getTime()",
    );
    expect(applySource).toContain(
      'verificationStatus: "SUBMITTED"',
    );
    expect(applySource).toContain("submittedAt: input.submittedAt");
  });

  it("commits automatic and manual VERIFIED state with onboarding and audit", () => {
    expect(serviceSource).toContain(
      'input.result.status === "VERIFIED"',
    );
    expect(serviceSource).toContain(
      "includeVerifiedPhones: true",
    );
    expect(serviceSource).toContain(
      "{ $set: { onboardingComplete: true } }",
    );
    expect(serviceSource).toContain(
      "onboardingComplete: nextStatus === \"VERIFIED\"",
    );
    expect(serviceSource).toContain(
      "companyUpdate.matchedCount !== 1",
    );
    expect(serviceSource).toContain("writeVerificationAudit({");
    expect(serviceSource).toContain("session,");
  });

  it("revalidates approval and releases only unverified reservations on rejection or rework", () => {
    const reviewStart = serviceSource.indexOf(
      "export async function reviewBusinessVerification",
    );
    const reviewSource = serviceSource.slice(reviewStart);
    expect(reviewSource).toContain(
      "assertVerificationSubmissionComplete(verification)",
    );
    expect(reviewSource).toContain(
      "reserveBusinessIdentityClaims",
    );
    expect(reviewSource).toContain(
      "releaseReservedBusinessIdentityClaims",
    );
    expect(reviewSource).toContain("session.withTransaction");
  });

  it("does not query normalized plaintext phone identity fields", () => {
    expect(serviceSource).not.toContain(
      "normalizedBusinessPhone: verification.normalizedBusinessPhone",
    );
    expect(serviceSource).not.toContain(
      "BusinessVerification.exists",
    );
    expect(serviceSource).not.toContain(
      '"+normalizedBusinessPhone"',
    );
    expect(serviceSource).not.toContain(
      '"+normalizedAuthorizedRepresentativePhone"',
    );
    expect(trialServiceSource).toContain(
      "+verifiedBusinessPhoneHash +verifiedRepresentativePhoneHash",
    );
    expect(trialServiceSource).not.toContain(
      "+normalizedBusinessPhone",
    );
    expect(trialServiceSource).not.toContain(
      "+normalizedAuthorizedRepresentativePhone",
    );
  });

  it("provides an explicit dry-run migration before dropping the legacy phone index", () => {
    expect(migrationSource).toContain(
      'process.argv.includes("--apply")',
    );
    expect(migrationSource).toContain("Dry run:");
    expect(migrationSource).toContain("session.withTransaction");
    expect(migrationSource).toContain(
      "BusinessIdentityClaim.createIndexes()",
    );
    expect(migrationSource).toContain(
      '"normalizedBusinessPhone"',
    );
    expect(migrationSource).toContain(
      "BusinessVerification.collection.dropIndex",
    );
    expect(migrationSource).not.toContain(
      "console.log(verification.",
    );
  });
});
