import type { SubscriptionLifecycle } from "./billing/domain";
import { subscriptionHasAccess } from "./billing/domain";

export const ENTITLEMENT_FEATURE_KEYS = [
  "BASIC_LOCATION_REQUEST",
  "ONE_TIME_LOCATION",
  "CONTINUOUS_LOCATION",
  "TEAM_MEMBERS",
  "MULTIPLE_BRANCHES",
  "CUSTOM_BRANDING",
  "ADVANCED_NOTIFICATIONS",
  "LOCATION_HISTORY",
  "ROUTE_TRAIL",
  "CSV_EXPORT",
  "PDF_AUDIT_EXPORT",
  "API_ACCESS",
  "WEBHOOK_ACCESS",
  "BULK_REQUESTS",
  "COORDINATE_SEARCH",
  "COORDINATE_EXPORT",
  "LINK_REGENERATION",
  "WHATSAPP_AUTOMATION",
  "SMS_AUTOMATION",
  "CUSTOM_RETENTION",
  "PRIORITY_SUPPORT",
  "WHITE_LABEL_DOMAIN",
  "ADVANCED_SECURITY",
  "SSO",
  "ADD_ON_PURCHASE",
  "ADD_ON_CONSUMPTION",
] as const;

export type EntitlementFeatureKey =
  (typeof ENTITLEMENT_FEATURE_KEYS)[number];

export type EntitlementDenialCode =
  | "VERIFICATION_REQUIRED"
  | "COMPANY_SUSPENDED"
  | "SUBSCRIPTION_NOT_ACTIVATED"
  | "SUBSCRIPTION_INACTIVE"
  | "FEATURE_NOT_INCLUDED"
  | "LIMIT_EXCEEDED"
  | "PAID_PLAN_REQUIRED";

export type EntitlementDecision = {
  allowed: boolean;
  featureKey: EntitlementFeatureKey;
  code?: EntitlementDenialCode;
  message: string;
  limit?: number;
};

type EntitlementContext = {
  featureKey: EntitlementFeatureKey;
  companyActive: boolean;
  businessVerified: boolean;
  planCode?: string | null;
  lifecycle?: SubscriptionLifecycle | null;
  billingPeriod?: string | null;
  featureFlags?: Record<string, boolean>;
  limits?: Record<string, number>;
  requestedQuantity?: number;
  now?: Date;
};

const BASIC_ACTIVE_FEATURES = new Set<EntitlementFeatureKey>([
  "BASIC_LOCATION_REQUEST",
  "ONE_TIME_LOCATION",
  "CONTINUOUS_LOCATION",
  "COORDINATE_SEARCH",
  "LINK_REGENERATION",
]);

const PLAN_FLAG_BY_FEATURE: Partial<
  Record<EntitlementFeatureKey, string>
> = {
  MULTIPLE_BRANCHES: "multiple_branches",
  CUSTOM_BRANDING: "custom_branding",
  ADVANCED_NOTIFICATIONS: "email_notifications",
  LOCATION_HISTORY: "request_history",
  CSV_EXPORT: "csv_export",
  PDF_AUDIT_EXPORT: "advanced_exports",
  API_ACCESS: "api_access",
  WEBHOOK_ACCESS: "webhooks",
  BULK_REQUESTS: "bulk_requests",
  COORDINATE_EXPORT: "csv_export",
  WHATSAPP_AUTOMATION: "whatsapp_integration",
  SMS_AUTOMATION: "sms_integration",
  CUSTOM_RETENTION: "custom_retention",
  PRIORITY_SUPPORT: "priority_support",
  WHITE_LABEL_DOMAIN: "custom_domain",
  SSO: "sso_ready",
};

const PLAN_RANK: Record<string, number> = {
  FREE_TRIAL: 0,
  STARTER: 10,
  BUSINESS: 20,
  PROFESSIONAL: 30,
  ENTERPRISE: 40,
};

function denied(
  input: EntitlementContext,
  code: EntitlementDenialCode,
  message: string,
  limit?: number,
): EntitlementDecision {
  return {
    allowed: false,
    featureKey: input.featureKey,
    code,
    message,
    ...(limit === undefined ? {} : { limit }),
  };
}

export function evaluateFeatureEntitlement(
  input: EntitlementContext,
): EntitlementDecision {
  if (!input.companyActive) {
    return denied(
      input,
      "COMPANY_SUSPENDED",
      "This company account is suspended.",
    );
  }
  if (!input.businessVerified) {
    return denied(
      input,
      "VERIFICATION_REQUIRED",
      "Business verification must be approved before using this feature.",
    );
  }
  if (!input.lifecycle || !input.planCode) {
    return denied(
      input,
      "SUBSCRIPTION_NOT_ACTIVATED",
      "Activate an eligible free trial or paid base plan first.",
    );
  }
  if (!subscriptionHasAccess(input.lifecycle, input.now)) {
    return denied(
      input,
      "SUBSCRIPTION_INACTIVE",
      "The current subscription does not allow this feature.",
    );
  }

  const planCode = input.planCode.trim().toUpperCase();
  const planRank = PLAN_RANK[planCode] ?? -1;
  const featureFlags = input.featureFlags ?? {};
  const limits = input.limits ?? {};

  if (
    input.featureKey === "ADD_ON_PURCHASE" ||
    input.featureKey === "ADD_ON_CONSUMPTION"
  ) {
    if (
      input.billingPeriod === "TRIAL" ||
      planCode === "FREE_TRIAL" ||
      planCode === "STARTER" ||
      planRank < PLAN_RANK.BUSINESS
    ) {
      return denied(
        input,
        "PAID_PLAN_REQUIRED",
        "Add-ons are available on Business or higher and cannot be used on Free Trial or Starter.",
      );
    }
  } else if (BASIC_ACTIVE_FEATURES.has(input.featureKey)) {
    return {
      allowed: true,
      featureKey: input.featureKey,
      message: "This feature is included in the active subscription.",
    };
  }

  if (input.featureKey === "TEAM_MEMBERS") {
    const limit = Number(limits.dispatchUsers ?? 0);
    if (planCode === "FREE_TRIAL" || limit <= 0) {
      return denied(
        input,
        "FEATURE_NOT_INCLUDED",
        "The free trial is limited to one verified company administrator.",
        limit,
      );
    }
    if (
      input.requestedQuantity !== undefined &&
      input.requestedQuantity > limit
    ) {
      return denied(
        input,
        "LIMIT_EXCEEDED",
        "The requested team size exceeds this plan limit.",
        limit,
      );
    }
    return {
      allowed: true,
      featureKey: input.featureKey,
      message: "Team members are included within the plan limit.",
      limit,
    };
  }

  if (input.featureKey === "ROUTE_TRAIL") {
    if (planRank < PLAN_RANK.BUSINESS) {
      return denied(
        input,
        "FEATURE_NOT_INCLUDED",
        "Route trail is available on Business or higher.",
      );
    }
    return {
      allowed: true,
      featureKey: input.featureKey,
      message: "Route trail is included.",
    };
  }

  if (input.featureKey === "ADVANCED_SECURITY") {
    if (planRank < PLAN_RANK.PROFESSIONAL) {
      return denied(
        input,
        "FEATURE_NOT_INCLUDED",
        "Advanced security is available on Professional or Enterprise.",
      );
    }
    return {
      allowed: true,
      featureKey: input.featureKey,
      message: "Advanced security is included.",
    };
  }

  const flag = PLAN_FLAG_BY_FEATURE[input.featureKey];
  if (flag && featureFlags[flag] !== true) {
    return denied(
      input,
      "FEATURE_NOT_INCLUDED",
      `The current plan does not include ${input.featureKey
        .toLowerCase()
        .replaceAll("_", " ")}.`,
    );
  }

  return {
    allowed: true,
    featureKey: input.featureKey,
    message: "This feature is included in the active subscription.",
  };
}

const LEGACY_FEATURE_KEYS: Record<string, EntitlementFeatureKey> = {
  basic_dashboard: "BASIC_LOCATION_REQUEST",
  google_maps_links: "COORDINATE_SEARCH",
  request_history: "LOCATION_HISTORY",
  multiple_branches: "MULTIPLE_BRANCHES",
  custom_branding: "CUSTOM_BRANDING",
  email_notifications: "ADVANCED_NOTIFICATIONS",
  csv_export: "CSV_EXPORT",
  advanced_exports: "PDF_AUDIT_EXPORT",
  api_access: "API_ACCESS",
  webhooks: "WEBHOOK_ACCESS",
  bulk_requests: "BULK_REQUESTS",
  whatsapp_integration: "WHATSAPP_AUTOMATION",
  sms_integration: "SMS_AUTOMATION",
  custom_retention: "CUSTOM_RETENTION",
  priority_support: "PRIORITY_SUPPORT",
  custom_domain: "WHITE_LABEL_DOMAIN",
  sso_ready: "SSO",
};

export function normalizeFeatureKey(
  value: string,
): EntitlementFeatureKey | null {
  const normalized = value.trim();
  if (
    (ENTITLEMENT_FEATURE_KEYS as readonly string[]).includes(
      normalized.toUpperCase(),
    )
  ) {
    return normalized.toUpperCase() as EntitlementFeatureKey;
  }
  return LEGACY_FEATURE_KEYS[normalized.toLowerCase()] ?? null;
}
