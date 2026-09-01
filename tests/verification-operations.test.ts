import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  canApplyAdminVerificationAction,
  serializeAdminVerification,
  serializeCompanyVerification,
} from "../lib/business/service";
import {
  BUSINESS_TYPES,
  type BusinessType,
} from "../lib/business/types";
import { BusinessVerification } from "../models";

function fixture(status = "MANUAL_REVIEW") {
  const now = new Date("2026-07-29T12:00:00.000Z");
  return {
    _id: "507f1f77bcf86cd799439011",
    companyId: "507f1f77bcf86cd799439012",
    country: "US",
    businessType: "MOTOR_CARRIER" as BusinessType,
    legalBusinessName: "Northstar Fleet LLC",
    dbaName: "Northstar Fleet",
    businessEmail: "dispatch@northstar.example",
    businessPhone: "+14155550123",
    normalizedBusinessPhone: "+14155550123",
    website: "https://northstar.example",
    publicBusinessProfile: null,
    registeredBusinessAddress: "100 Industrial Way",
    city: "Oakland",
    stateOrProvince: "CA",
    postalCode: "94601",
    usdotNumber: "1234567",
    normalizedUsdotNumber: "1234567",
    mcNumber: "MC123456",
    mxNumber: null,
    ffNumber: null,
    stateBusinessRegistrationNumber: null,
    stateBusinessRegistrationState: "CA",
    repairFacilityLicenseNumber: null,
    towingLicenseNumber: null,
    taxRegistrationType: null,
    taxRegistrationLastFour: null,
    authorizedRepresentativeName: "Alex Morgan",
    authorizedRepresentativeJobTitle: "Fleet Manager",
    authorizedRepresentativePhone: "+14155550124",
    authorityConfirmed: true,
    verificationDocuments: [
      {
        objectKey: "private/company/document.pdf",
        encryptedMetadata: "ciphertext",
        documentType: "Commercial insurance",
        uploadedAt: now,
      },
    ],
    verificationMethod: "MANUAL",
    verificationStatus: status,
    verificationRiskScore: 18,
    rejectionReason: null,
    reviewMessage: "Manual review is in progress.",
    applicantResponse: null,
    appealReason: null,
    appealedAt: null,
    verificationResult: {
      provider: "MANUAL",
      reason: "Review required",
    },
    internalNotes: "Reviewer-only note",
    reviewedBy: "507f1f77bcf86cd799439013",
    reviewedAt: now,
    submittedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

describe("business verification operations", () => {
  it("redacts normalized identity values and private document metadata from company responses", () => {
    const result = serializeCompanyVerification(fixture() as never);

    expect(result.businessPhone).toBe("+14155550123");
    expect(result.documents).toEqual([
      {
        documentType: "Commercial insurance",
        uploadedAt: "2026-07-29T12:00:00.000Z",
      },
    ]);
    expect(result).not.toHaveProperty("normalizedBusinessPhone");
    expect(result).not.toHaveProperty("normalizedUsdotNumber");
    expect(result).not.toHaveProperty("verifiedCompanyDomain");
    expect(result).not.toHaveProperty("internalNotes");
    expect(result).not.toHaveProperty("verificationResult");
    expect(result.documents[0]).not.toHaveProperty("objectKey");
    expect(result.documents[0]).not.toHaveProperty(
      "encryptedMetadata",
    );
  });

  it("returns admin review fields without leaking storage keys or normalized claims", () => {
    const result = serializeAdminVerification(fixture() as never);

    expect(result.internalNotes).toBe("Reviewer-only note");
    expect(result.verificationResult).toMatchObject({
      provider: "MANUAL",
    });
    expect(result.manualEvidenceReview).toBeNull();
    expect(result).not.toHaveProperty("normalizedBusinessPhone");
    expect(result).not.toHaveProperty("normalizedUsdotNumber");
    expect(result.documents[0]).not.toHaveProperty("objectKey");
  });

  it("serializes manual evidence review metadata for administrators", () => {
    const result = serializeAdminVerification({
      ...fixture(),
      manualEvidenceReview: {
        evidenceReviewedAt: new Date("2026-08-31T12:00:00.000Z"),
        evidenceReviewedBy: "507f1f77bcf86cd799439013",
        reviewSource: "BOTH",
        emailThreadReference: "gmail-thread-123",
        documentCategoriesReviewed: ["Commercial insurance"],
        attestationConfirmedAt: new Date("2026-08-31T12:00:00.000Z"),
      },
    } as never);

    expect(result.manualEvidenceReview).toEqual({
      evidenceReviewedAt: "2026-08-31T12:00:00.000Z",
      evidenceReviewedBy: "507f1f77bcf86cd799439013",
      reviewSource: "BOTH",
      emailThreadReference: "gmail-thread-123",
      documentCategoriesReviewed: ["Commercial insurance"],
      attestationConfirmedAt: "2026-08-31T12:00:00.000Z",
    });
  });

  it("allows only explicit review transitions", () => {
    expect(
      canApplyAdminVerificationAction("MANUAL_REVIEW", "APPROVE"),
    ).toBe(true);
    expect(
      canApplyAdminVerificationAction(
        "MANUAL_REVIEW",
        "REQUEST_MORE_INFORMATION",
      ),
    ).toBe(true);
    expect(
      canApplyAdminVerificationAction("VERIFIED", "SUSPEND"),
    ).toBe(true);
    expect(
      canApplyAdminVerificationAction("DRAFT", "APPROVE"),
    ).toBe(false);
    expect(
      canApplyAdminVerificationAction("VERIFIED", "REJECT"),
    ).toBe(false);
    expect(
      canApplyAdminVerificationAction("SUSPENDED", "APPROVE"),
    ).toBe(false);
    expect(
      canApplyAdminVerificationAction("SUSPENDED", "SAVE_NOTES"),
    ).toBe(true);
  });

  it("keeps sensitive verification fields excluded by default in the database schema", () => {
    for (const field of [
      "normalizedBusinessPhone",
      "normalizedAuthorizedRepresentativePhone",
      "normalizedUsdotNumber",
      "normalizedStateBusinessRegistrationNumber",
      "verifiedCompanyDomain",
      "verificationResult",
      "internalNotes",
    ]) {
      expect(
        BusinessVerification.schema.path(field).options.select,
      ).toBe(false);
    }
    expect(
      BusinessVerification.schema.path(
        "verificationDocuments.encryptedMetadata",
      ).options.select,
    ).toBe(false);
  });

  it("keeps every operational company API behind verified-company authorization", () => {
    const guardedRoutes = [
      "app/api/requests/route.ts",
      "app/api/requests/[id]/route.ts",
      "app/api/requests/[id]/regenerate/route.ts",
      "app/api/requests/export/route.ts",
      "app/api/team/route.ts",
      "app/api/branches/route.ts",
    ];
    for (const route of guardedRoutes) {
      const source = readFileSync(join(process.cwd(), route), "utf8");
      expect(source).toContain("requireVerifiedCompanySession");
      expect(source).not.toMatch(
        /\brequireCompanySession\s*\(\s*request/,
      );
    }

    const billingApi = readFileSync(
      join(process.cwd(), "lib/billing/api.ts"),
      "utf8",
    );
    expect(billingApi).toContain("requireVerifiedCompanySession");
    expect(billingApi).not.toContain("requireCompanySession");
  });

  it("clears manual evidence attestation when more information is requested", () => {
    const serviceSource = readFileSync(
      join(process.cwd(), "lib/business/service.ts"),
      "utf8",
    );
    expect(serviceSource).toContain("manualEvidenceReview: null");
  });

  it("exposes all supported business categories through the review model", () => {
    expect(BUSINESS_TYPES).toHaveLength(8);
    expect(BUSINESS_TYPES).toContain("MOTOR_CARRIER");
    expect(BUSINESS_TYPES).toContain("TRUCK_REPAIR_COMPANY");
    expect(BUSINESS_TYPES).toContain("TOWING_AND_RECOVERY");
  });
});
