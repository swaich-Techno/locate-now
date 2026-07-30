import { dbConnect } from "@/lib/db";
import {
  type EntitlementDecision,
  type EntitlementFeatureKey,
  evaluateFeatureEntitlement,
} from "@/lib/entitlements";
import {
  BusinessVerification,
  Company,
  Plan,
  Subscription,
} from "@/models";
import type {
  BillingPeriod,
  SubscriptionStatus,
} from "@/lib/billing/domain";

type SubscriptionSnapshot = {
  planId: unknown;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  trialEnd?: Date | null;
  gracePeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  billingPeriod: BillingPeriod;
};

type PlanSnapshot = {
  code: string;
  featureFlags?: unknown;
  limits?: Record<string, number>;
};

function plainFeatureFlags(value: unknown): Record<string, boolean> {
  if (value instanceof Map) {
    return Object.fromEntries(value.entries()) as Record<string, boolean>;
  }
  if (value && typeof value === "object") {
    return { ...(value as Record<string, boolean>) };
  }
  return {};
}

export async function canUseFeature(input: {
  companyId: string;
  featureKey: EntitlementFeatureKey;
  requestedQuantity?: number;
}): Promise<EntitlementDecision> {
  await dbConnect();
  const [company, verification, rawSubscription] = await Promise.all([
    Company.findById(input.companyId).select("status").lean(),
    BusinessVerification.findOne({
      companyId: input.companyId,
    })
      .select("verificationStatus")
      .lean(),
    Subscription.findOne({ companyId: input.companyId }).lean(),
  ]);
  const subscription =
    rawSubscription as unknown as SubscriptionSnapshot | null;
  const rawPlan = subscription
    ? await Plan.findById(subscription.planId).lean()
    : null;
  const plan = rawPlan as unknown as PlanSnapshot | null;

  return evaluateFeatureEntitlement({
    featureKey: input.featureKey,
    companyActive: company?.status === "ACTIVE",
    businessVerified: verification?.verificationStatus === "VERIFIED",
    planCode: plan?.code,
    lifecycle:
      subscription && plan
        ? {
            status: subscription.status,
            currentPeriodEnd: subscription.currentPeriodEnd,
            trialEnd: subscription.trialEnd,
            gracePeriodEnd: subscription.gracePeriodEnd,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          }
        : null,
    billingPeriod: subscription?.billingPeriod,
    featureFlags: plainFeatureFlags(plan?.featureFlags),
    limits: plan?.limits
      ? {
          monthlyRequests: Number(plan.limits.monthlyRequests ?? 0),
          companyAdmins: Number(plan.limits.companyAdmins ?? 0),
          dispatchUsers: Number(plan.limits.dispatchUsers ?? 0),
          branches: Number(plan.limits.branches ?? 0),
          retentionDays: Number(plan.limits.retentionDays ?? 0),
        }
      : {},
    requestedQuantity: input.requestedQuantity,
  });
}
