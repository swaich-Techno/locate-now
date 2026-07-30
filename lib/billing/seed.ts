import {
  AddOnPack,
  CompanyBillingProfile,
  Coupon,
  Payment,
  Plan,
  PlanPrice,
  Subscription,
  SubscriptionUsage,
} from "../../models/billing";
import { Company, User } from "../../models/core";
import {
  addDays,
  addMonths,
  addYears,
  countryToBillingRegion,
  defaultCurrencyForRegion,
} from "./domain";

const ALL_LANGUAGES = ["en", "es", "hi", "pa", "fr", "ar"];

export const DEFAULT_PLANS = [
  {
    code: "FREE_TRIAL",
    name: "Free Trial",
    description:
      "A 14-day evaluation with 10 secure location-request links and no card required.",
    active: true,
    enterprise: false,
    trialDays: 14,
    limits: {
      monthlyRequests: 10,
      companyAdmins: 1,
      dispatchUsers: 0,
      branches: 1,
      retentionDays: 7,
    },
    languages: ["en", "es"],
    featureFlags: {
      basic_dashboard: true,
      google_maps_links: true,
      email_notifications: false,
      custom_branding: false,
      webhooks: false,
      csv_export: false,
      api_access: false,
      multiple_branches: false,
    },
    overage: {
      enabled: false,
      behavior: "HARD_LIMIT",
      rates: {},
      requiresApproval: true,
    },
    sortOrder: 0,
  },
  {
    code: "STARTER",
    name: "Starter",
    description:
      "Core location-request workflow for one branch and a small dispatch team.",
    active: true,
    enterprise: false,
    trialDays: 0,
    limits: {
      monthlyRequests: 150,
      companyAdmins: 1,
      dispatchUsers: 2,
      branches: 1,
      retentionDays: 7,
    },
    languages: ["en", "es"],
    featureFlags: {
      basic_dashboard: true,
      google_maps_links: true,
      custom_branding: true,
      request_history: true,
      email_notifications: true,
      webhooks: false,
      csv_export: false,
      api_access: false,
      multiple_branches: false,
      priority_support: false,
    },
    overage: {
      enabled: false,
      behavior: "HARD_LIMIT",
      rates: { INR: 4, USD: 0.08, CAD: 0.11 },
      requiresApproval: true,
    },
    sortOrder: 10,
  },
  {
    code: "BUSINESS",
    name: "Business",
    description:
      "Multi-branch operations, integrations, exports, notifications, and response analytics.",
    active: true,
    enterprise: false,
    trialDays: 0,
    limits: {
      monthlyRequests: 1500,
      companyAdmins: 1,
      dispatchUsers: 15,
      branches: 5,
      retentionDays: 30,
    },
    languages: ALL_LANGUAGES,
    featureFlags: {
      basic_dashboard: true,
      google_maps_links: true,
      custom_branding: true,
      request_history: true,
      email_notifications: true,
      telegram_notifications: true,
      webhooks: true,
      csv_export: true,
      multiple_branches: true,
      advanced_analytics: true,
      custom_templates: true,
      branch_reporting: true,
      priority_support: true,
      custom_retention: true,
      api_access: false,
    },
    overage: {
      enabled: true,
      behavior: "HARD_LIMIT",
      rates: { INR: 3, USD: 0.05, CAD: 0.07 },
      requiresApproval: true,
    },
    sortOrder: 20,
  },
  {
    code: "PROFESSIONAL",
    name: "Professional",
    description:
      "Advanced automation, analytics, permissions, integrations, and flexible branding at scale.",
    active: true,
    enterprise: false,
    trialDays: 0,
    limits: {
      monthlyRequests: 7500,
      companyAdmins: 3,
      dispatchUsers: 50,
      branches: 20,
      retentionDays: 365,
    },
    languages: ALL_LANGUAGES,
    featureFlags: {
      basic_dashboard: true,
      google_maps_links: true,
      custom_branding: true,
      request_history: true,
      email_notifications: true,
      telegram_notifications: true,
      webhooks: true,
      csv_export: true,
      multiple_branches: true,
      advanced_analytics: true,
      custom_templates: true,
      branch_reporting: true,
      priority_support: true,
      custom_retention: true,
      api_access: true,
      sms_integration: true,
      whatsapp_integration: true,
      advanced_exports: true,
      role_permissions: true,
      activity_logs: true,
      custom_fields: true,
      white_label: false,
    },
    overage: {
      enabled: true,
      behavior: "SOFT_LIMIT",
      rates: { INR: 2, USD: 0.03, CAD: 0.04 },
      requiresApproval: true,
    },
    sortOrder: 30,
  },
  {
    code: "ENTERPRISE",
    name: "Enterprise",
    description:
      "Contract-defined volume, white label, custom integrations, security, hosting, and service levels.",
    active: true,
    enterprise: true,
    trialDays: 0,
    limits: {
      monthlyRequests: 0,
      companyAdmins: 1,
      dispatchUsers: 0,
      branches: 1,
      retentionDays: 365,
    },
    languages: ALL_LANGUAGES,
    featureFlags: {
      basic_dashboard: true,
      google_maps_links: true,
      custom_branding: true,
      request_history: true,
      email_notifications: true,
      telegram_notifications: true,
      webhooks: true,
      csv_export: true,
      multiple_branches: true,
      advanced_analytics: true,
      custom_templates: true,
      branch_reporting: true,
      priority_support: true,
      custom_retention: true,
      api_access: true,
      sms_integration: true,
      whatsapp_integration: true,
      advanced_exports: true,
      role_permissions: true,
      activity_logs: true,
      custom_fields: true,
      white_label: true,
      custom_domain: true,
      bulk_requests: true,
      crm_integration: true,
      erp_integration: true,
      dispatch_integration: true,
      sso_ready: true,
    },
    overage: {
      enabled: true,
      behavior: "SOFT_LIMIT",
      rates: {},
      requiresApproval: true,
    },
    sortOrder: 40,
  },
] as const;

export const LAUNCH_PRICE_MATRIX: Record<
  string,
  Record<
    string,
    { currency: string; monthlyAmount: number; annualAmount: number }
  >
> = {
  STARTER: {
    INDIA: { currency: "INR", monthlyAmount: 499, annualAmount: 4990 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 9,
      annualAmount: 90,
    },
    CANADA: { currency: "CAD", monthlyAmount: 12, annualAmount: 120 },
  },
  BUSINESS: {
    INDIA: { currency: "INR", monthlyAmount: 1499, annualAmount: 14990 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 29,
      annualAmount: 290,
    },
    CANADA: { currency: "CAD", monthlyAmount: 39, annualAmount: 390 },
  },
  PROFESSIONAL: {
    INDIA: { currency: "INR", monthlyAmount: 3999, annualAmount: 39990 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 79,
      annualAmount: 790,
    },
    CANADA: { currency: "CAD", monthlyAmount: 109, annualAmount: 1090 },
  },
};

export const DEFAULT_ADD_ON_PACKS = [
  {
    name: "100 request pack",
    requests: 100,
    price: 5,
    currency: "USD",
    expiryDays: 90,
  },
  {
    name: "500 request pack",
    requests: 500,
    price: 19,
    currency: "USD",
    expiryDays: 90,
  },
  {
    name: "1,000 request pack",
    requests: 1000,
    price: 32,
    currency: "USD",
    expiryDays: 120,
  },
  {
    name: "5,000 request pack",
    requests: 5000,
    price: 125,
    currency: "USD",
    expiryDays: 180,
  },
  {
    name: "100 request pack",
    requests: 100,
    price: 299,
    currency: "INR",
    expiryDays: 90,
  },
  {
    name: "500 request pack",
    requests: 500,
    price: 1199,
    currency: "INR",
    expiryDays: 90,
  },
  {
    name: "1,000 request pack",
    requests: 1000,
    price: 1999,
    currency: "INR",
    expiryDays: 120,
  },
  {
    name: "5,000 request pack",
    requests: 5000,
    price: 7999,
    currency: "INR",
    expiryDays: 180,
  },
  {
    name: "100 request pack",
    requests: 100,
    price: 7,
    currency: "CAD",
    expiryDays: 90,
  },
  {
    name: "500 request pack",
    requests: 500,
    price: 26,
    currency: "CAD",
    expiryDays: 90,
  },
  {
    name: "1,000 request pack",
    requests: 1000,
    price: 44,
    currency: "CAD",
    expiryDays: 120,
  },
  {
    name: "5,000 request pack",
    requests: 5000,
    price: 169,
    currency: "CAD",
    expiryDays: 180,
  },
] as const;

export const DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES = [
  "BUSINESS",
  "PROFESSIONAL",
] as const;

export async function seedBillingDefaults(
  options: { includeSamples?: boolean } = {},
) {
  for (const plan of DEFAULT_PLANS) {
    await Plan.updateOne(
      { code: plan.code },
      { $set: plan },
      { upsert: true },
    );
  }

  const plans = await Plan.find({
    code: { $in: DEFAULT_PLANS.map((plan) => plan.code) },
  });
  const byCode = new Map(plans.map((plan) => [plan.code, plan]));
  const freeTrial = byCode.get("FREE_TRIAL");
  let activeTrialsReconciled = 0;
  if (freeTrial) {
    const activeTrialIds = await Subscription.find({
      planId: freeTrial._id,
      status: "TRIALING",
    }).distinct("_id");
    if (activeTrialIds.length > 0) {
      const reconciliation = await SubscriptionUsage.updateMany(
        {
          subscriptionId: { $in: activeTrialIds },
          includedRequests: { $gt: 10 },
        },
        { $set: { includedRequests: 10 } },
      );
      activeTrialsReconciled = reconciliation.modifiedCount;
    }
  }

  const paidDefaultPlanIds = ["STARTER", "BUSINESS", "PROFESSIONAL"]
    .map((code) => byCode.get(code)?._id)
    .filter(Boolean);
  if (paidDefaultPlanIds.length > 0) {
    await PlanPrice.updateMany(
      { planId: { $in: paidDefaultPlanIds } },
      { $set: { active: false } },
    );
  }

  for (const [code, regions] of Object.entries(LAUNCH_PRICE_MATRIX)) {
    const plan = byCode.get(code);
    if (!plan) continue;
    for (const [region, price] of Object.entries(regions)) {
      await Plan.updateOne({ _id: plan._id }, { $set: { active: true } });
      const existingPrice = await PlanPrice.findOne({
        planId: plan._id,
        region,
        currency: price.currency,
      }).select("monthlyAmount annualAmount");
      const providerPriceChanged =
        Boolean(existingPrice) &&
        (Number(existingPrice?.monthlyAmount) !== price.monthlyAmount ||
          Number(existingPrice?.annualAmount) !== price.annualAmount);
      await PlanPrice.updateOne(
        { planId: plan._id, region, currency: price.currency },
        {
          $set: {
            region,
            ...price,
            taxInclusive: false,
            active: true,
          },
          $setOnInsert: { planId: plan._id },
          ...(providerPriceChanged
            ? {
                $unset: {
                  stripePriceIds: "",
                  razorpayPlanIds: "",
                },
              }
            : {}),
        },
        { upsert: true },
      );
    }
  }

  const couponEligiblePlanIds = ["STARTER", "BUSINESS", "PROFESSIONAL"]
    .filter(Boolean)
    .map((code) => byCode.get(code)?._id)
    .filter(Boolean);
  const addOnEligiblePlanIds = DEFAULT_ADD_ON_ELIGIBLE_PLAN_CODES
    .map((code) => byCode.get(code)?._id)
    .filter(Boolean);
  const now = new Date();

  await Coupon.updateOne(
    { code: "WELCOME20" },
    {
      $setOnInsert: {
        code: "WELCOME20",
        description: "Twenty percent off the first paid billing cycle.",
        type: "PERCENTAGE",
        eligiblePlanIds: couponEligiblePlanIds,
        eligibleBillingPeriods: ["MONTHLY", "ANNUAL"],
        discountValue: 20,
        maximumRedemptions: 500,
        redemptionCount: 0,
        startDate: addDays(now, -1),
        expiryDate: addYears(now, 1),
        perCompanyUsageLimit: 1,
        newCustomersOnly: true,
        active: true,
      },
    },
    { upsert: true },
  );

  const defaultPackNames = [
    ...new Set(DEFAULT_ADD_ON_PACKS.map((pack) => pack.name)),
  ];
  await AddOnPack.updateMany(
    {
      name: { $in: defaultPackNames },
      currency: { $nin: ["INR", "USD", "CAD"] },
    },
    { $set: { active: false } },
  );

  for (const pack of DEFAULT_ADD_ON_PACKS) {
    const matchingPacks = await AddOnPack.find({
      name: pack.name,
      currency: pack.currency,
    })
      .select("_id")
      .sort({ createdAt: 1, _id: 1 });
    if (matchingPacks.length === 0) {
      await AddOnPack.create({
        ...pack,
        eligiblePlanIds: addOnEligiblePlanIds,
        active: true,
      });
      continue;
    }
    await AddOnPack.updateOne(
      { _id: matchingPacks[0]!._id },
      {
        $set: {
          ...pack,
          eligiblePlanIds: addOnEligiblePlanIds,
          active: true,
        },
      },
    );
    if (matchingPacks.length > 1) {
      await AddOnPack.updateMany(
        { _id: { $in: matchingPacks.slice(1).map((item) => item._id) } },
        { $set: { active: false } },
      );
    }
  }

  if (options.includeSamples && process.env.NODE_ENV !== "production") {
    await seedSampleSubscriptions(byCode);
  }

  return {
    plans: await Plan.countDocuments(),
    prices: await PlanPrice.countDocuments(),
    activeLaunchPrices: await PlanPrice.countDocuments({
      planId: { $in: paidDefaultPlanIds },
      active: true,
    }),
    coupons: await Coupon.countDocuments(),
    addOnPacks: await AddOnPack.countDocuments(),
    activeDefaultAddOnPacks: await AddOnPack.countDocuments({
      name: { $in: defaultPackNames },
      currency: { $in: ["INR", "USD", "CAD"] },
      active: true,
    }),
    activeTrialsReconciled,
  };
}

async function seedSampleSubscriptions(
  byCode: Map<string, InstanceType<typeof Plan>>,
) {
  const companies = await Company.find({}).sort({ createdAt: 1 }).limit(3);
  const statuses = ["TRIALING", "ACTIVE", "PAYMENT_FAILED"] as const;
  const codes = ["FREE_TRIAL", "BUSINESS", "STARTER"] as const;

  for (let index = 0; index < companies.length; index += 1) {
    const company = companies[index];
    const plan = byCode.get(codes[index]!);
    if (!company || !plan || (await Subscription.exists({ companyId: company._id }))) {
      continue;
    }
    const owner = await User.findOne({
      companyId: company._id,
      role: "COMPANY_ADMIN",
    });
    if (!owner) continue;

    const region = countryToBillingRegion(company.countryCode);
    const currency = defaultCurrencyForRegion(region);
    await CompanyBillingProfile.updateOne(
      { companyId: company._id },
      {
        $setOnInsert: {
          companyId: company._id,
          assignedRegion: region,
          assignedCurrency: currency,
        },
      },
      { upsert: true },
    );

    const start = addDays(new Date(), -index * 3);
    const end = index === 0 ? addDays(start, 14) : addMonths(start, 1);
    const status = statuses[index]!;
    const subscription = await Subscription.create({
      companyId: company._id,
      planId: plan._id,
      billingPeriod: index === 0 ? "TRIAL" : "MONTHLY",
      currency,
      basePrice: index === 0 ? 0 : index === 1 ? 59 : 19,
      discount: 0,
      tax: 0,
      finalPayableAmount: index === 0 ? 0 : index === 1 ? 59 : 19,
      currentPeriodStart: start,
      currentPeriodEnd: end,
      trialStart: index === 0 ? start : undefined,
      trialEnd: index === 0 ? end : undefined,
      renewalDate: end,
      gracePeriodEnd:
        index === 2 ? addDays(new Date(), 7) : undefined,
      status,
      provider: index === 0 ? "MANUAL" : "TEST",
      assignedRegion: region,
      paymentStatus: status === "PAYMENT_FAILED" ? "FAILED" : "TEST",
    });
    await SubscriptionUsage.create({
      companyId: company._id,
      subscriptionId: subscription._id,
      billingCycleStart: start,
      billingCycleEnd: end,
      includedRequests: plan.limits.monthlyRequests,
      requestsUsed: index === 0 ? 7 : index === 1 ? 1200 : 80,
    });
    if (index === 2) {
      await Payment.create({
        customerId: owner._id,
        companyId: company._id,
        subscriptionId: subscription._id,
        purpose: "SUBSCRIPTION",
        method: "TEST",
        provider: "TEST",
        transactionReference: `TEST-FAILED-${Date.now()}`,
        idempotencyKey: `sample-failed-${company._id.toString()}`,
        amount: 19,
        currency,
        isTest: true,
        status: "FAILED",
      });
    }
  }
}
