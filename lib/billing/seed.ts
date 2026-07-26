import {
  AddOnPack,
  CompanyBillingProfile,
  Coupon,
  Payment,
  Plan,
  PlanPrice,
  Subscription,
  SubscriptionUsage,
} from "@/models/billing";
import { Company, User } from "@/models/core";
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
      "A 14-day evaluation with 25 secure location-request links and no card required.",
    active: true,
    enterprise: false,
    trialDays: 14,
    limits: {
      monthlyRequests: 25,
      companyAdmins: 1,
      dispatchUsers: 1,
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
      rates: { INR: 8, USD: 0.15 },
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
      rates: { INR: 5, USD: 0.1 },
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
      rates: { INR: 3, USD: 0.06 },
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

const PRICE_MATRIX: Record<
  string,
  Record<
    string,
    { currency: string; monthlyAmount: number; annualAmount: number }
  >
> = {
  STARTER: {
    INDIA: { currency: "INR", monthlyAmount: 999, annualAmount: 9999 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 19,
      annualAmount: 190,
    },
    CANADA: { currency: "CAD", monthlyAmount: 25, annualAmount: 250 },
    UNITED_KINGDOM: {
      currency: "GBP",
      monthlyAmount: 15,
      annualAmount: 150,
    },
    EUROPE: { currency: "EUR", monthlyAmount: 17, annualAmount: 170 },
    MIDDLE_EAST: {
      currency: "AED",
      monthlyAmount: 69,
      annualAmount: 690,
    },
    OTHER: { currency: "USD", monthlyAmount: 19, annualAmount: 190 },
  },
  BUSINESS: {
    INDIA: { currency: "INR", monthlyAmount: 2999, annualAmount: 29999 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 59,
      annualAmount: 590,
    },
    CANADA: { currency: "CAD", monthlyAmount: 79, annualAmount: 790 },
    UNITED_KINGDOM: {
      currency: "GBP",
      monthlyAmount: 47,
      annualAmount: 470,
    },
    EUROPE: { currency: "EUR", monthlyAmount: 54, annualAmount: 540 },
    MIDDLE_EAST: {
      currency: "AED",
      monthlyAmount: 219,
      annualAmount: 2190,
    },
    OTHER: { currency: "USD", monthlyAmount: 59, annualAmount: 590 },
  },
  PROFESSIONAL: {
    INDIA: { currency: "INR", monthlyAmount: 7999, annualAmount: 79999 },
    UNITED_STATES: {
      currency: "USD",
      monthlyAmount: 149,
      annualAmount: 1490,
    },
    CANADA: { currency: "CAD", monthlyAmount: 199, annualAmount: 1990 },
    UNITED_KINGDOM: {
      currency: "GBP",
      monthlyAmount: 119,
      annualAmount: 1190,
    },
    EUROPE: { currency: "EUR", monthlyAmount: 139, annualAmount: 1390 },
    MIDDLE_EAST: {
      currency: "AED",
      monthlyAmount: 549,
      annualAmount: 5490,
    },
    OTHER: { currency: "USD", monthlyAmount: 149, annualAmount: 1490 },
  },
};

export async function seedBillingDefaults(
  options: { includeSamples?: boolean } = {},
) {
  for (const plan of DEFAULT_PLANS) {
    await Plan.updateOne(
      { code: plan.code },
      { $setOnInsert: plan },
      { upsert: true },
    );
  }

  const plans = await Plan.find({
    code: { $in: DEFAULT_PLANS.map((plan) => plan.code) },
  });
  const byCode = new Map(plans.map((plan) => [plan.code, plan]));

  for (const [code, regions] of Object.entries(PRICE_MATRIX)) {
    const plan = byCode.get(code);
    if (!plan) continue;
    for (const [region, price] of Object.entries(regions)) {
      await Plan.updateOne({ _id: plan._id }, { $set: { active: true } });
      await PlanPrice.updateOne(
        { planId: plan._id, region, currency: price.currency },
        {
          $setOnInsert: {
            planId: plan._id,
            region,
            ...price,
            taxInclusive: false,
            active: true,
          },
        },
        { upsert: true },
      );
    }
  }

  const starter = byCode.get("STARTER");
  const business = byCode.get("BUSINESS");
  const professional = byCode.get("PROFESSIONAL");
  const eligiblePlanIds = [starter, business, professional]
    .filter(Boolean)
    .map((plan) => plan!._id);
  const now = new Date();

  await Coupon.updateOne(
    { code: "WELCOME20" },
    {
      $setOnInsert: {
        code: "WELCOME20",
        description: "Twenty percent off the first paid billing cycle.",
        type: "PERCENTAGE",
        eligiblePlanIds,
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

  const packs = [
    {
      name: "100 request pack",
      requests: 100,
      price: 12,
      currency: "USD",
      expiryDays: 90,
    },
    {
      name: "500 request pack",
      requests: 500,
      price: 50,
      currency: "USD",
      expiryDays: 90,
    },
    {
      name: "1,000 request pack",
      requests: 1000,
      price: 90,
      currency: "USD",
      expiryDays: 120,
    },
    {
      name: "5,000 request pack",
      requests: 5000,
      price: 375,
      currency: "USD",
      expiryDays: 180,
    },
    {
      name: "100 request pack",
      requests: 100,
      price: 700,
      currency: "INR",
      expiryDays: 90,
    },
    {
      name: "500 request pack",
      requests: 500,
      price: 3000,
      currency: "INR",
      expiryDays: 90,
    },
    {
      name: "1,000 request pack",
      requests: 1000,
      price: 5500,
      currency: "INR",
      expiryDays: 120,
    },
    {
      name: "5,000 request pack",
      requests: 5000,
      price: 22500,
      currency: "INR",
      expiryDays: 180,
    },
  ];

  for (const pack of packs) {
    await AddOnPack.updateOne(
      { name: pack.name, currency: pack.currency },
      { $setOnInsert: { ...pack, eligiblePlanIds, active: true } },
      { upsert: true },
    );
  }

  if (options.includeSamples && process.env.NODE_ENV !== "production") {
    await seedSampleSubscriptions(byCode);
  }

  return {
    plans: await Plan.countDocuments(),
    prices: await PlanPrice.countDocuments(),
    coupons: await Coupon.countDocuments(),
    addOnPacks: await AddOnPack.countDocuments(),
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
