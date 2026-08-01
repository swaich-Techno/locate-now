export type TrialDecisionSummary = {
  id: string;
  decision: string;
  decisionReason: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  matchedPreviousTrial: boolean;
  matchedSignalCount: number;
  requiresManualReview: boolean;
  createdAt: string;
};

type TrialDecisionRedactionSource = {
  _id: { toString(): string };
  decision: string;
  decisionReason: string;
  riskScore: number;
  matchedPreviousTrial: boolean;
  matchedSignals: readonly unknown[];
  requiresManualReview: boolean;
  createdAt: Date | string;
};

export function trialRiskLevel(
  score: number,
): TrialDecisionSummary["riskLevel"] {
  if (score >= 70) return "HIGH";
  if (score >= 30) return "MEDIUM";
  return "LOW";
}

export function serializeTrialDecisionSummary(
  decision: TrialDecisionRedactionSource | null,
): TrialDecisionSummary | null {
  if (!decision) return null;
  const createdAt =
    decision.createdAt instanceof Date
      ? decision.createdAt
      : new Date(decision.createdAt);
  return {
    id: decision._id.toString(),
    decision: decision.decision,
    decisionReason: decision.decisionReason,
    riskLevel: trialRiskLevel(decision.riskScore),
    matchedPreviousTrial: decision.matchedPreviousTrial,
    matchedSignalCount: decision.matchedSignals.length,
    requiresManualReview: decision.requiresManualReview,
    createdAt: Number.isNaN(createdAt.getTime())
      ? new Date(0).toISOString()
      : createdAt.toISOString(),
  };
}

export function trialAppealApprovalSafety(input: {
  originalDecision: string;
  originalMatchedPreviousTrial: boolean;
  reevaluatedDecision: string;
  reevaluatedMatchedPreviousTrial: boolean;
  candidateCount: number;
}) {
  if (
    input.originalDecision === "BLOCKED_PREVIOUS_TRIAL" ||
    input.originalMatchedPreviousTrial ||
    input.reevaluatedDecision === "BLOCKED_PREVIOUS_TRIAL" ||
    input.reevaluatedMatchedPreviousTrial
  ) {
    return {
      safe: false,
      code: "TRIAL_STRONG_IDENTITY_COLLISION",
    } as const;
  }
  if (
    input.originalDecision !== "MANUAL_REVIEW" ||
    !["ELIGIBLE", "MANUAL_REVIEW"].includes(
      input.reevaluatedDecision,
    ) ||
    input.candidateCount === 0
  ) {
    return {
      safe: false,
      code: "TRIAL_APPROVAL_NOT_SAFE",
    } as const;
  }
  return { safe: true, code: null } as const;
}
