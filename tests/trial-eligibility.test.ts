import { describe, expect, it } from "vitest";
import {
  decideTrialEligibilityFromSignals,
  TRIAL_REUSE_MESSAGE,
} from "../lib/trial/eligibility-policy";
import type { TrialIdentityKind } from "../models/trial";

function decision(
  strongMatchedSignals: TrialIdentityKind[] = [],
  supporting: {
    domainMatched?: boolean;
    fingerprintMatched?: boolean;
    ipMatched?: boolean;
  } = {},
) {
  return decideTrialEligibilityFromSignals({
    strongMatchedSignals,
    domainMatched: supporting.domainMatched ?? false,
    fingerprintMatched: supporting.fingerprintMatched ?? false,
    ipMatched: supporting.ipMatched ?? false,
  });
}

describe("server-side free-trial signal decisions", () => {
  it.each([
    "COMPANY",
    "BUSINESS_PHONE",
    "USDOT",
    "BUSINESS_REGISTRATION",
    "REPRESENTATIVE_PHONE",
    "TRUSTED_DEVICE",
  ] satisfies TrialIdentityKind[])(
    "hard-blocks a confirmed previous %s identity despite a different email",
    (signal) => {
      expect(decision([signal])).toMatchObject({
        eligible: false,
        matchedPreviousTrial: true,
        matchedSignals: [signal],
        decision: "BLOCKED_PREVIOUS_TRIAL",
        decisionReason: TRIAL_REUSE_MESSAGE,
        requiresManualReview: false,
      });
    },
  );

  it("treats a recovered secure-cookie installation as a strong device match", () => {
    expect(decision(["TRUSTED_DEVICE"])).toMatchObject({
      eligible: false,
      riskScore: 100,
      matchedSignals: ["TRUSTED_DEVICE"],
    });
  });

  it("does not block unrelated verified businesses on a shared IP", () => {
    expect(decision([], { ipMatched: true })).toMatchObject({
      eligible: true,
      riskScore: 10,
      matchedPreviousTrial: false,
      matchedSignals: [],
    });
  });

  it("keeps coarse fingerprint overlap as risk metadata unless another signal supports it", () => {
    expect(
      decision([], { fingerprintMatched: true }),
    ).toMatchObject({
      eligible: true,
      decision: "ELIGIBLE",
      riskScore: 15,
      matchedPreviousTrial: false,
      requiresManualReview: false,
    });
  });

  it("routes coarse device plus shared-network overlap to review", () => {
    expect(
      decision([], { fingerprintMatched: true, ipMatched: true }),
    ).toMatchObject({
      eligible: false,
      decision: "MANUAL_REVIEW",
      riskScore: 50,
      matchedSignals: ["TRUSTED_DEVICE"],
    });
  });

  it("routes a domain plus coarse device overlap to manual review", () => {
    expect(
      decision([], {
        domainMatched: true,
        fingerprintMatched: true,
      }),
    ).toMatchObject({
      eligible: false,
      decision: "MANUAL_REVIEW",
      riskScore: 65,
      matchedPreviousTrial: false,
      requiresManualReview: true,
      matchedSignals: ["COMPANY_DOMAIN", "TRUSTED_DEVICE"],
    });
  });

  it("routes domain plus shared-network overlap to review", () => {
    expect(
      decision([], { domainMatched: true, ipMatched: true }),
    ).toMatchObject({
      eligible: false,
      decision: "MANUAL_REVIEW",
      riskScore: 40,
      matchedSignals: ["COMPANY_DOMAIN"],
    });
  });
});
