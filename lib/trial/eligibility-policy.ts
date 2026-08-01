import type { TrialIdentityKind } from "../../models/trial";

export const TRIAL_REUSE_MESSAGE =
  "This business or device has already used a Locate Now free trial. Select a paid plan or contact support if you believe this is incorrect.";

export type TrialEligibilitySignalDecision = {
  eligible: boolean;
  riskScore: number;
  matchedPreviousTrial: boolean;
  matchedSignals: TrialIdentityKind[];
  decision:
    | "ELIGIBLE"
    | "BLOCKED_PREVIOUS_TRIAL"
    | "MANUAL_REVIEW"
    | "INELIGIBLE_UNVERIFIED";
  decisionReason: string;
  requiresManualReview: boolean;
};

function uniqueKinds(
  values: TrialIdentityKind[],
): TrialIdentityKind[] {
  return [...new Set(values)];
}

export function decideTrialEligibilityFromSignals(input: {
  strongMatchedSignals: TrialIdentityKind[];
  domainMatched: boolean;
  fingerprintMatched: boolean;
  ipMatched: boolean;
}): TrialEligibilitySignalDecision {
  const strongMatchedSignals = uniqueKinds(input.strongMatchedSignals);
  if (strongMatchedSignals.length > 0) {
    return {
      eligible: false,
      riskScore: 100,
      matchedPreviousTrial: true,
      matchedSignals: uniqueKinds([
        ...strongMatchedSignals,
        ...(input.domainMatched
          ? (["COMPANY_DOMAIN"] as const)
          : []),
        ...(input.fingerprintMatched
          ? (["TRUSTED_DEVICE"] as const)
          : []),
      ]),
      decision: "BLOCKED_PREVIOUS_TRIAL",
      decisionReason: TRIAL_REUSE_MESSAGE,
      requiresManualReview: false,
    };
  }

  const supportingSignalCount = [
    input.domainMatched,
    input.fingerprintMatched,
    input.ipMatched,
  ].filter(Boolean).length;
  if (supportingSignalCount >= 2) {
    return {
      eligible: false,
      riskScore:
        input.domainMatched && input.fingerprintMatched
          ? 65
          : input.fingerprintMatched && input.ipMatched
            ? 50
            : 40,
      matchedPreviousTrial: false,
      matchedSignals: uniqueKinds([
        ...(input.domainMatched
          ? (["COMPANY_DOMAIN"] as const)
          : []),
        ...(input.fingerprintMatched
          ? (["TRUSTED_DEVICE"] as const)
          : []),
      ]),
      decision: "MANUAL_REVIEW",
      decisionReason:
        "This trial request needs manual review because privacy-preserving supporting signals overlap a previous trial.",
      requiresManualReview: true,
    };
  }

  return {
    eligible: true,
    riskScore: input.domainMatched
      ? 25
      : input.fingerprintMatched
        ? 15
        : input.ipMatched
          ? 10
          : 0,
    matchedPreviousTrial: false,
    matchedSignals: input.domainMatched ? ["COMPANY_DOMAIN"] : [],
    decision: "ELIGIBLE",
    decisionReason:
      "No confirmed previous-trial identity matched this verified business and trusted installation.",
    requiresManualReview: false,
  };
}
