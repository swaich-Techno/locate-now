import { readFileSync } from "node:fs";
import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  serializeTrialDecisionSummary,
  trialAppealApprovalSafety,
} from "../lib/trial/appeal-policy";
import {
  Subscription,
  TrialAppeal,
  TrialEligibilityDecision,
  TrialIdentity,
  TRIAL_APPEAL_STATUSES,
} from "../models";

describe("free-trial appeal workflow", () => {
  it("stores one appeal per company and decision with private review fields", () => {
    expect(TRIAL_APPEAL_STATUSES).toEqual([
      "SUBMITTED",
      "APPROVING",
      "APPROVED",
      "DENIED",
    ]);
    expect(
      TrialAppeal.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          options.unique === true &&
          options.name === "unique_trial_appeal_company",
      ),
    ).toBe(true);
    expect(
      TrialAppeal.schema.indexes().some(
        ([fields, options]) =>
          fields.decisionId === 1 &&
          options.unique === true &&
          options.name === "unique_trial_appeal_decision",
      ),
    ).toBe(true);
    expect(TrialAppeal.schema.path("internalNotes")?.options.select).toBe(
      false,
    );
    expect(
      TrialAppeal.schema.path("lastActivationErrorCode")?.options.select,
    ).toBe(false);
    expect(
      TrialAppeal.schema.path("approvalAttemptId")?.options.select,
    ).toBe(false);
    expect(TrialAppeal.schema.path("appealReason")?.options).toMatchObject({
      minlength: 40,
      maxlength: 2_000,
    });
  });

  it("keeps activation and identity reservations concurrency-safe", () => {
    expect(Subscription.schema.path("companyId")?.options.unique).toBe(
      true,
    );
    expect(
      TrialIdentity.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          fields.decisionId === 1 &&
          fields.kind === 1 &&
          fields.valueHash === 1 &&
          options.unique === true &&
          options.name === "unique_trial_identity_per_decision",
      ),
    ).toBe(true);
    expect(TrialAppeal.schema.path("status")?.options.enum).toEqual(
      TRIAL_APPEAL_STATUSES,
    );
  });

  it("allows supporting-signal manual review but never overrides a strong collision", () => {
    expect(
      trialAppealApprovalSafety({
        originalDecision: "MANUAL_REVIEW",
        originalMatchedPreviousTrial: false,
        reevaluatedDecision: "MANUAL_REVIEW",
        reevaluatedMatchedPreviousTrial: false,
        candidateCount: 6,
      }),
    ).toEqual({ safe: true, code: null });
    expect(
      trialAppealApprovalSafety({
        originalDecision: "BLOCKED_PREVIOUS_TRIAL",
        originalMatchedPreviousTrial: true,
        reevaluatedDecision: "ELIGIBLE",
        reevaluatedMatchedPreviousTrial: false,
        candidateCount: 6,
      }),
    ).toEqual({
      safe: false,
      code: "TRIAL_STRONG_IDENTITY_COLLISION",
    });
    expect(
      trialAppealApprovalSafety({
        originalDecision: "MANUAL_REVIEW",
        originalMatchedPreviousTrial: false,
        reevaluatedDecision: "BLOCKED_PREVIOUS_TRIAL",
        reevaluatedMatchedPreviousTrial: true,
        candidateCount: 6,
      }),
    ).toEqual({
      safe: false,
      code: "TRIAL_STRONG_IDENTITY_COLLISION",
    });
  });

  it("serializes only redacted eligibility facts", () => {
    const summary = serializeTrialDecisionSummary({
      _id: new Types.ObjectId(),
      decision: "MANUAL_REVIEW",
      decisionReason: "Supporting privacy-preserving evidence overlaps.",
      riskScore: 55,
      matchedPreviousTrial: false,
      matchedSignals: ["COMPANY_DOMAIN", "TRUSTED_DEVICE"],
      requiresManualReview: true,
      createdAt: new Date("2026-07-29T12:00:00.000Z"),
      userId: new Types.ObjectId(),
      trustedDeviceId: new Types.ObjectId(),
      idempotencyKey: "private-idempotency-key",
    } as never);

    expect(summary).toMatchObject({
      decision: "MANUAL_REVIEW",
      riskLevel: "MEDIUM",
      matchedPreviousTrial: false,
      matchedSignalCount: 2,
      requiresManualReview: true,
    });
    expect(summary).not.toHaveProperty("riskScore");
    expect(summary).not.toHaveProperty("matchedSignals");
    expect(summary).not.toHaveProperty("userId");
    expect(summary).not.toHaveProperty("trustedDeviceId");
    expect(summary).not.toHaveProperty("idempotencyKey");
  });

  it("protects every mutation and never rewrites original eligibility facts", () => {
    const companyRoute = readFileSync(
      new URL("../app/api/trial/appeal/route.ts", import.meta.url),
      "utf8",
    );
    const adminRoute = readFileSync(
      new URL(
        "../app/api/admin/trial-reviews/[id]/route.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const service = readFileSync(
      new URL("../lib/trial/appeal-service.ts", import.meta.url),
      "utf8",
    );
    const activationService = readFileSync(
      new URL("../lib/trial/service.ts", import.meta.url),
      "utf8",
    );

    expect(companyRoute).toContain("assertSameOrigin(request)");
    expect(companyRoute).toContain("requireVerifiedCompanySession");
    expect(companyRoute).toContain("assertRateLimit");
    expect(companyRoute).toContain("assertDurableAuthRateLimit");
    expect(adminRoute).toContain("assertSameOrigin(request)");
    expect(adminRoute).toContain('["SUPER_ADMIN"]');
    expect(adminRoute).toContain("assertRateLimit");
    expect(adminRoute).toContain("assertDurableAuthRateLimit");
    expect(service).toContain("session.withTransaction");
    expect(service).toContain("approvalAttemptId: input.attemptId");
    expect(service).toContain("APPROVAL_LEASE_MS");
    expect(service).toContain("companyId: input.companyId");
    expect(service).not.toMatch(
      /TrialEligibilityDecision\.(?:update|updateOne|updateMany|findOneAndUpdate)/,
    );
    expect(activationService).toContain(
      "const existingAppeal = await TrialAppeal.findOne",
    );
    expect(
      TrialEligibilityDecision.schema.path("appealReason"),
    ).toBeUndefined();
    expect(
      TrialEligibilityDecision.schema.path("reviewReason"),
    ).toBeUndefined();
  });
});
