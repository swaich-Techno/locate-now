import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES,
  DEFAULT_ADD_ON_PACKS,
  DEFAULT_PLANS,
  LAUNCH_PRICE_MATRIX,
} from "../lib/billing/seed";

describe("Locate Now launch billing catalog", () => {
  it("gives new free trials ten location-request links", () => {
    const trial = DEFAULT_PLANS.find((plan) => plan.code === "FREE_TRIAL");

    expect(trial?.trialDays).toBe(14);
    expect(trial?.limits.monthlyRequests).toBe(10);
    expect(trial?.description).toContain("10 secure");
  });

  it("publishes prices only for India, Canada, and the United States", () => {
    for (const prices of Object.values(LAUNCH_PRICE_MATRIX)) {
      expect(Object.keys(prices).sort()).toEqual([
        "CANADA",
        "INDIA",
        "UNITED_STATES",
      ]);
    }

    expect(LAUNCH_PRICE_MATRIX.STARTER).toEqual({
      INDIA: {
        currency: "INR",
        monthlyAmount: 499,
        annualAmount: 4_990,
      },
      UNITED_STATES: {
        currency: "USD",
        monthlyAmount: 9,
        annualAmount: 90,
      },
      CANADA: {
        currency: "CAD",
        monthlyAmount: 12,
        annualAmount: 120,
      },
    });
  });

  it("provides every request pack in INR, USD, and CAD", () => {
    const currencies = ["CAD", "INR", "USD"];
    const requestSizes = [100, 500, 1_000, 5_000];

    expect(
      [...new Set(DEFAULT_ADD_ON_PACKS.map((pack) => pack.currency))].sort(),
    ).toEqual(currencies);

    for (const currency of currencies) {
      expect(
        DEFAULT_ADD_ON_PACKS.filter(
          (pack) => pack.currency === currency,
        ).map((pack) => pack.requests),
      ).toEqual(requestSizes);
    }
  });

  it("excludes Free Trial and Starter from default add-on eligibility", () => {
    expect(DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES).toEqual([
      "BUSINESS",
      "PROFESSIONAL",
    ]);
    expect(DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES).not.toContain("FREE_TRIAL");
    expect(DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES).not.toContain("STARTER");
  });

  it("keeps CAD overage metadata available for every paid tier", () => {
    const paidPlans = DEFAULT_PLANS.filter(
      (plan) =>
        !plan.enterprise &&
        plan.code !== "FREE_TRIAL",
    );

    for (const plan of paidPlans) {
      expect(plan.overage.rates).toHaveProperty("CAD");
    }
  });
});
