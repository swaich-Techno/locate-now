import { describe, expect, it } from "vitest";
import {
  evaluateFeatureEntitlement,
  normalizeFeatureKey,
} from "../lib/entitlements";

const active = {
  status: "ACTIVE" as const,
  currentPeriodEnd: new Date("2027-01-01T00:00:00.000Z"),
};

describe("central feature entitlements", () => {
  it.each(["FREE_TRIAL", "STARTER"])(
    "blocks add-on purchase and consumption on %s",
    (planCode) => {
      for (const featureKey of [
        "ADD_ON_PURCHASE",
        "ADD_ON_CONSUMPTION",
      ] as const) {
        expect(
          evaluateFeatureEntitlement({
            featureKey,
            companyActive: true,
            businessVerified: true,
            planCode,
            lifecycle:
              planCode === "FREE_TRIAL"
                ? {
                    status: "TRIALING",
                    currentPeriodEnd: new Date("2027-01-01"),
                    trialEnd: new Date("2027-01-01"),
                  }
                : active,
            billingPeriod:
              planCode === "FREE_TRIAL" ? "TRIAL" : "MONTHLY",
            now: new Date("2026-08-01T00:00:00.000Z"),
          }),
        ).toMatchObject({
          allowed: false,
          code: "PAID_PLAN_REQUIRED",
        });
      }
    },
  );

  it("keeps the free trial owner-only", () => {
    expect(
      evaluateFeatureEntitlement({
        featureKey: "TEAM_MEMBERS",
        companyActive: true,
        businessVerified: true,
        planCode: "FREE_TRIAL",
        lifecycle: {
          status: "TRIALING",
          currentPeriodEnd: new Date("2027-01-01"),
          trialEnd: new Date("2027-01-01"),
        },
        billingPeriod: "TRIAL",
        limits: { dispatchUsers: 0 },
        now: new Date("2026-08-01"),
      }),
    ).toMatchObject({
      allowed: false,
      code: "FEATURE_NOT_INCLUDED",
      limit: 0,
    });
  });

  it("blocks every operational feature before verification", () => {
    expect(
      evaluateFeatureEntitlement({
        featureKey: "BASIC_LOCATION_REQUEST",
        companyActive: true,
        businessVerified: false,
        planCode: "BUSINESS",
        lifecycle: active,
      }),
    ).toMatchObject({
      allowed: false,
      code: "VERIFICATION_REQUIRED",
    });
  });

  it("maps legacy feature flags to canonical feature keys", () => {
    expect(normalizeFeatureKey("csv_export")).toBe("CSV_EXPORT");
    expect(normalizeFeatureKey("WEBHOOK_ACCESS")).toBe("WEBHOOK_ACCESS");
    expect(normalizeFeatureKey("unknown")).toBeNull();
  });
});
