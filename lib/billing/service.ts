/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from "node:crypto";
import type { ClientSession } from "mongoose";
import {
  getCountryName,
  getLaunchMarket,
  isLaunchMarket,
} from "@/lib/countries";
import { dbConnect } from "@/lib/db";
import { canUseFeature } from "@/lib/entitlement-service";
import { normalizeFeatureKey } from "@/lib/entitlements";
import {
  AddOnPack,
  BillingEvent,
  CompanyBillingProfile,
  Coupon,
  CouponRedemption,
  Invoice,
  InvoiceItem,
  InvoiceSequence,
  ManualPayment,
  Payment,
  Plan,
  PlanPrice,
  PurchasedAddOn,
  Refund,
  Subscription,
  SubscriptionChange,
  SubscriptionUsage,
} from "@/models/billing";
import { Branch, Company, Notification, User } from "@/models/core";
import { BusinessVerification } from "@/models/business-verification";
import {
  addDays,
  billingPeriodEnd,
  calculateInvoiceTotals,
  calculateCouponDiscount,
  canTransitionInvoiceStatus,
  canConsumeRequest,
  countryToBillingRegion,
  defaultCurrencyForRegion,
  downgradeCapacityBlockers,
  evaluateAddOnEligibility,
  featureEntitled,
  formatInvoiceNumber,
  getOverageRequestsFromUsage,
  getRemainingRequestsFromUsage,
  lifecycleStatus,
  proratedUpgradeAmount,
  subscriptionHasAccess,
  usagePercentage,
  usageWarningThreshold,
  usageWindow,
  type BillingPeriod,
  type InvoiceLineItemInput,
  type InvoiceStatus,
} from "./domain";
import { sendBillingEmail } from "./email";
import { BillingError, isDuplicateKeyError } from "./errors";
import {
  defaultProviderForRegion,
  gatewayFor,
  type PaymentProviderName,
} from "./providers";
import { seedBillingDefaults } from "./seed";

type AnyDocument = Record<string, any>;

export type InvoiceDraftInput = {
  companyId: string;
  currency: "USD" | "CAD" | "INR";
  billingCompanyName: string;
  billingEmail: string;
  countryCode: string;
  issueDate: Date;
  dueDate: Date;
  lineItems: InvoiceLineItemInput[];
  taxAmount: number;
  paymentMethod: "MANUAL" | "STRIPE" | "RAZORPAY" | "TEST";
  paymentInstructions?: string;
  paymentReference?: string;
  notes?: string;
};

export type InvoiceDraftEditInput = Omit<InvoiceDraftInput, "companyId">;

export type ProviderBillingEventContext = {
  eventId: string;
  eventType: string;
  occurredAt: Date;
  periodStart?: Date;
  periodEnd?: Date;
};

function positiveIntegerEnvironment(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function asPlainMap(
  value: unknown,
): Record<string, boolean | number> {
  if (value instanceof Map) return Object.fromEntries(value.entries());
  if (value && typeof value === "object") {
    return { ...(value as Record<string, boolean | number>) };
  }
  return {};
}

function identifier(value: unknown): string {
  if (
    value &&
    typeof value === "object" &&
    "toString" in value &&
    typeof value.toString === "function"
  ) {
    return value.toString();
  }
  return String(value ?? "");
}

function maskedSensitiveIdentifier(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }
  const normalized = value.trim();
  const suffix = normalized.slice(-4);
  return `••••${suffix}`;
}

export function publicPlan(plan: AnyDocument) {
  const source = typeof plan.toObject === "function" ? plan.toObject() : plan;
  return {
    ...source,
    _id: identifier(source._id),
    featureFlags: asPlainMap(source.featureFlags),
    overage: {
      ...source.overage,
      rates: asPlainMap(source.overage?.rates),
    },
  };
}

export async function ensureBillingCatalog(): Promise<void> {
  await dbConnect();
  if (!(await Plan.exists({ code: "FREE_TRIAL" }))) {
    await seedBillingDefaults();
  }
}

async function companyContext(
  companyId: string,
  session?: ClientSession,
) {
  await dbConnect();
  const companyQuery = Company.findById(companyId);
  if (session) companyQuery.session(session);
  const company = await companyQuery;
  if (!company) {
    throw new BillingError(
      404,
      "COMPANY_NOT_FOUND",
      "Company billing account not found.",
    );
  }
  if (company.isTest) {
    throw new BillingError(
      409,
      "TEST_COMPANY_BILLING_UNAVAILABLE",
      "Billing operations are unavailable for the isolated tracking test workspace.",
    );
  }
  if (company.status !== "ACTIVE") {
    throw new BillingError(
      403,
      "COMPANY_SUSPENDED",
      "This company cannot use billing while its account is suspended.",
    );
  }
  const verifiedQuery = BusinessVerification.exists({
    companyId: company._id,
    verificationStatus: "VERIFIED",
  });
  if (session) verifiedQuery.session(session);
  const verified = await verifiedQuery;
  if (!verified) {
    throw new BillingError(
      403,
      "VERIFICATION_REQUIRED",
      "Business verification must be approved before activating billing or a free trial.",
    );
  }

  const assignedRegion = countryToBillingRegion(company.countryCode);
  const assignedCurrency = defaultCurrencyForRegion(assignedRegion);
  const profileQuery = CompanyBillingProfile.findOne({ companyId });
  if (session) profileQuery.session(session);
  let profile = await profileQuery;
  if (!profile) {
    profile = await CompanyBillingProfile.findOneAndUpdate(
      { companyId: company._id },
      {
        $setOnInsert: {
          companyId: company._id,
          assignedRegion,
          assignedCurrency,
          regionOverridden: false,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
        ...(session ? { session } : {}),
      },
    );
  } else if (
    !profile.regionOverridden &&
    (profile.assignedRegion !== assignedRegion ||
      profile.assignedCurrency !== assignedCurrency)
  ) {
    const subscriptionQuery = Subscription.findOne({
      companyId: company._id,
    });
    const pendingPaymentQuery = Payment.exists({
      companyId: company._id,
      status: { $in: ["PENDING", "TEST_PENDING", "PROCESSING"] },
    });
    if (session) {
      subscriptionQuery.session(session);
      pendingPaymentQuery.session(session);
    }
    const [subscription, pendingPayment] = await Promise.all([
      subscriptionQuery,
      pendingPaymentQuery,
    ]);
    if (!pendingPayment && (!subscription || subscription.billingPeriod === "TRIAL")) {
      profile = await CompanyBillingProfile.findOneAndUpdate(
        { companyId: company._id },
        {
          $set: {
            assignedRegion,
            assignedCurrency,
            regionOverridden: false,
          },
        },
        {
          new: true,
          runValidators: true,
          ...(session ? { session } : {}),
        },
      );
      if (subscription?.billingPeriod === "TRIAL") {
        subscription.currency = assignedCurrency;
        subscription.assignedRegion = assignedRegion;
        await subscription.save(session ? { session } : undefined);
      }
    }
  }
  return { company, profile };
}

async function notifyCompany(
  companyId: string,
  eventType: string,
  title: string,
  message: string,
  subscriptionId?: string,
  metadata: Record<string, unknown> = {},
  session?: ClientSession,
) {
  const userQuery = User.find({
    companyId,
    role: "COMPANY_ADMIN",
    status: "ACTIVE",
  })
    .select("_id email")
    .lean();
  if (session) userQuery.session(session);
  const users = await userQuery;

  if (users.length > 0) {
    const notifications = users.map((user) => ({
        companyId,
        userId: user._id,
        type: "BILLING",
        severity:
          eventType.includes("FAILED") ||
          eventType.includes("EXPIRED") ||
          eventType.includes("SUSPENDED")
            ? "ERROR"
            : eventType.includes("ENDING") || eventType.startsWith("USAGE_")
              ? "WARNING"
              : "INFO",
        title,
        message,
        actionUrl: "/dashboard/billing",
        metadata: { billingEventType: eventType, ...metadata },
      }));
    if (session) {
      await Notification.insertMany(notifications, { session });
    } else {
      await Notification.insertMany(notifications);
    }
  }

  if (!session) {
    await Promise.allSettled(
      users.map((user) => sendBillingEmail(user.email, title, message)),
    );
  }
  await new BillingEvent({
    companyId,
    subscriptionId,
    type: eventType,
    metadata,
  }).save(session ? { session } : undefined);
}

export async function startTrialSubscription(
  companyId: string,
  actorId?: string,
  session?: ClientSession,
) {
  await ensureBillingCatalog();
  const existingQuery = Subscription.findOne({ companyId });
  if (session) existingQuery.session(session);
  const existing = await existingQuery;
  if (existing && existing.status !== "PENDING_PAYMENT") return existing;

  const { company, profile } = await companyContext(companyId, session);
  const planQuery = Plan.findOne({ code: "FREE_TRIAL", active: true });
  if (session) planQuery.session(session);
  const plan = await planQuery;
  if (!plan) throw new Error("The Free Trial plan is unavailable.");

  const start = new Date();
  const end = billingPeriodEnd(start, "TRIAL", plan.trialDays || 14);
  let subscription = existing;
  if (subscription) {
    subscription.planId = plan._id;
    subscription.billingPeriod = "TRIAL";
    subscription.currency = profile.assignedCurrency;
    subscription.basePrice = 0;
    subscription.discount = 0;
    subscription.tax = 0;
    subscription.finalPayableAmount = 0;
    subscription.currentPeriodStart = start;
    subscription.currentPeriodEnd = end;
    subscription.trialStart = start;
    subscription.trialEnd = end;
    subscription.renewalDate = end;
    subscription.status = "TRIALING";
    subscription.provider = "MANUAL";
    subscription.assignedRegion = profile.assignedRegion;
    subscription.paymentStatus = "NOT_REQUIRED";
    await subscription.save(session ? { session } : undefined);
  } else {
    try {
      subscription = new Subscription({
        companyId: company._id,
        planId: plan._id,
        billingPeriod: "TRIAL",
        currency: profile.assignedCurrency,
        basePrice: 0,
        discount: 0,
        tax: 0,
        finalPayableAmount: 0,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        trialStart: start,
        trialEnd: end,
        renewalDate: end,
        status: "TRIALING",
        provider: "MANUAL",
        assignedRegion: profile.assignedRegion,
        paymentStatus: "NOT_REQUIRED",
      });
      await subscription.save(session ? { session } : undefined);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const concurrentQuery = Subscription.findOne({ companyId });
        if (session) concurrentQuery.session(session);
        const concurrent = await concurrentQuery;
        if (concurrent) return concurrent;
      }
      throw error;
    }
  }

  await SubscriptionUsage.findOneAndUpdate(
    {
      subscriptionId: subscription._id,
      billingCycleStart: start,
    },
    {
      $setOnInsert: {
        companyId: company._id,
        subscriptionId: subscription._id,
        billingCycleStart: start,
        billingCycleEnd: end,
        includedRequests: plan.limits.monthlyRequests,
        requestsUsed: 0,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
      ...(session ? { session } : {}),
    },
  );
  company.dataRetentionDays = plan.limits.retentionDays;
  await company.save(session ? { session } : undefined);
  await notifyCompany(
    companyId,
    "TRIAL_STARTED",
    "Your free trial has started",
    `Your ${plan.trialDays}-day trial includes ${plan.limits.monthlyRequests} secure location-request links.`,
    subscription._id.toString(),
    { actorId },
    session,
  );
  return subscription;
}

export async function synchronizeSubscriptionState(
  subscription: AnyDocument,
  now = new Date(),
  session?: ClientSession,
) {
  const nextStatus = lifecycleStatus(
    {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      trialEnd: subscription.trialEnd,
      gracePeriodEnd: subscription.gracePeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    },
    now,
  );
  if (nextStatus === subscription.status) return subscription;

  const previous = subscription.status;
  subscription.status = nextStatus;
  if (nextStatus === "EXPIRED" || nextStatus === "SUSPENDED") {
    subscription.renewalDate = undefined;
  }
  await subscription.save(session ? { session } : undefined);
  const type =
    nextStatus === "EXPIRED" && previous === "TRIALING"
      ? "TRIAL_EXPIRED"
      : `SUBSCRIPTION_${nextStatus}`;
  await notifyCompany(
    identifier(subscription.companyId),
    type,
    nextStatus === "SUSPENDED"
      ? "Billing access suspended"
      : "Subscription status changed",
    nextStatus === "SUSPENDED"
      ? "The payment grace period ended. New location requests are now restricted."
      : `Your subscription is now ${nextStatus.toLowerCase().replaceAll("_", " ")}.`,
    identifier(subscription._id),
    {},
    session,
  );
  return subscription;
}

async function subscriptionWithPlan(
  companyId: string,
  session?: ClientSession,
) {
  await ensureBillingCatalog();
  const subscriptionQuery = Subscription.findOne({ companyId });
  if (session) subscriptionQuery.session(session);
  const subscription = await subscriptionQuery;
  if (!subscription) {
    throw new BillingError(
      409,
      "SUBSCRIPTION_NOT_ACTIVATED",
      "Activate an eligible free trial or choose a paid base plan before using subscription features.",
    );
  }
  await synchronizeSubscriptionState(subscription, new Date(), session);
  const planQuery = Plan.findById(subscription.planId);
  if (session) planQuery.session(session);
  const plan = await planQuery;
  if (!plan) {
    throw new BillingError(
      409,
      "PLAN_UNAVAILABLE",
      "The assigned subscription plan is unavailable.",
    );
  }
  return { subscription, plan };
}

function effectiveLimit(
  subscription: AnyDocument,
  plan: AnyDocument,
  key: string,
): number {
  const overrideKey: Record<string, string> = {
    monthlyRequests: "requestLimit",
    companyAdmins: "companyAdminLimit",
    dispatchUsers: "dispatchUserLimit",
    branches: "branchLimit",
  };
  const mappedKey = overrideKey[key];
  const override = mappedKey
    ? subscription.manualOverrides?.[mappedKey]
    : undefined;
  return typeof override === "number"
    ? override
    : Number(plan.limits?.[key] ?? 0);
}

function addOnEligibility(
  subscription: AnyDocument,
  plan: AnyDocument,
  now = new Date(),
) {
  return evaluateAddOnEligibility({
    lifecycle: {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      trialEnd: subscription.trialEnd,
      gracePeriodEnd: subscription.gracePeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    },
    planCode: String(plan.code ?? ""),
    billingPeriod: subscription.billingPeriod as BillingPeriod,
    now,
  });
}

function requireAddOnEligibility(
  subscription: AnyDocument,
  plan: AnyDocument,
  now = new Date(),
) {
  const decision = addOnEligibility(subscription, plan, now);
  if (!decision.allowed) {
    throw new BillingError(
      409,
      decision.code ?? "ADD_ON_NOT_ALLOWED",
      decision.message,
    );
  }
  return decision;
}

function requirePackEligibility(pack: AnyDocument, plan: AnyDocument): void {
  if (
    pack.eligiblePlanIds.length > 0 &&
    !pack.eligiblePlanIds.some(
      (planId: AnyDocument) => identifier(planId) === identifier(plan._id),
    )
  ) {
    throw new BillingError(
      409,
      "ADD_ON_PLAN_INELIGIBLE",
      "This request pack is not available for the current plan.",
    );
  }
}

async function activeAddOnRemaining(
  companyId: string,
  subscriptionId: string,
  now = new Date(),
  session?: ClientSession,
) {
  const query = PurchasedAddOn.find({
    companyId,
    subscriptionId,
    status: "ACTIVE",
    expiresAt: { $gt: now },
  }).sort({ expiresAt: 1 });
  if (session) query.session(session);
  const items = await query;
  return {
    items,
    remaining: items.reduce(
      (sum, item) =>
        sum + Math.max(0, item.requestsPurchased - item.requestsUsed),
      0,
    ),
  };
}

export async function getOrCreateCurrentUsage(
  subscription: AnyDocument,
  plan: AnyDocument,
  now = new Date(),
  session?: ClientSession,
) {
  const window = usageWindow(
    new Date(subscription.currentPeriodStart),
    new Date(subscription.currentPeriodEnd),
    subscription.billingPeriod as BillingPeriod,
    now,
    Boolean(plan.limits.yearlyPooledRequests),
  );
  const usageQuery = SubscriptionUsage.findOne({
    subscriptionId: subscription._id,
    billingCycleStart: window.start,
  }).select("+consumptionKeys");
  if (session) usageQuery.session(session);
  let usage = await usageQuery;
  const addOnBaseEligible = addOnEligibility(subscription, plan, now).allowed;
  const addOns = addOnBaseEligible
    ? await activeAddOnRemaining(
        identifier(subscription.companyId),
        identifier(subscription._id),
        now,
        session,
      )
    : { items: [], remaining: 0 };
  const addOnEntitlement = addOnBaseEligible
    ? addOns.remaining + Number(usage?.addOnRequestsUsed ?? 0)
    : 0;
  if (!usage) {
    usage = await SubscriptionUsage.findOneAndUpdate(
      {
        subscriptionId: subscription._id,
        billingCycleStart: window.start,
      },
      {
        $setOnInsert: {
          companyId: subscription.companyId,
          subscriptionId: subscription._id,
          billingCycleStart: window.start,
          billingCycleEnd: window.end,
          includedRequests: effectiveLimit(
            subscription,
            plan,
            "monthlyRequests",
          ),
          requestsUsed: 0,
          addOnRequests: addOnEntitlement,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
        ...(session ? { session } : {}),
      },
    ).select("+consumptionKeys");
  } else if (
    usage.addOnRequests !==
      (addOnBaseEligible
        ? addOns.remaining + usage.addOnRequestsUsed
        : 0)
  ) {
    usage.addOnRequests =
      addOnBaseEligible
        ? addOns.remaining + usage.addOnRequestsUsed
        : 0;
    await usage.save(session ? { session } : undefined);
  }
  return usage;
}

export async function isSubscriptionActive(
  companyId: string,
): Promise<boolean> {
  const { subscription } = await subscriptionWithPlan(companyId);
  return subscriptionHasAccess(subscription);
}

export async function getRemainingRequests(
  companyId: string,
): Promise<number> {
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  const usage = await getOrCreateCurrentUsage(subscription, plan);
  return getRemainingRequestsFromUsage(usage);
}

export async function hasFeature(
  companyId: string,
  feature: string,
): Promise<boolean> {
  const canonicalFeature = normalizeFeatureKey(feature);
  if (canonicalFeature) {
    return (
      await canUseFeature({
        companyId,
        featureKey: canonicalFeature,
      })
    ).allowed;
  }
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  return featureEntitled({
    lifecycle: subscription,
    featureFlags: asPlainMap(plan.featureFlags) as Record<string, boolean>,
    manualFeatures: subscription.manualOverrides?.enabledFeatures,
    feature,
  });
}

export async function requireFeature(
  companyId: string,
  feature: string,
): Promise<void> {
  if (!(await hasFeature(companyId, feature))) {
    throw new BillingError(
      403,
      "FEATURE_NOT_INCLUDED",
      `Your subscription does not include ${feature.replaceAll("_", " ")}.`,
    );
  }
}

export async function canAddUser(
  companyId: string,
  role: "COMPANY_ADMIN" | "DISPATCH",
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  if (!subscriptionHasAccess(subscription)) {
    return { allowed: false, used: 0, limit: 0 };
  }
  const limit = effectiveLimit(
    subscription,
    plan,
    role === "COMPANY_ADMIN" ? "companyAdmins" : "dispatchUsers",
  );
  const used = await User.countDocuments({
    companyId,
    role,
    status: "ACTIVE",
  });
  return { allowed: used < limit, used, limit };
}

export async function canAddBranch(
  companyId: string,
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  if (!subscriptionHasAccess(subscription)) {
    return { allowed: false, used: 0, limit: 0 };
  }
  const limit = effectiveLimit(subscription, plan, "branches");
  const used = await Branch.countDocuments({ companyId, active: true });
  return { allowed: used < limit, used, limit };
}

export async function getRetentionDays(companyId: string): Promise<number> {
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  if (!subscriptionHasAccess(subscription)) {
    return Number(plan.limits.retentionDays);
  }
  return Number(plan.limits.retentionDays);
}

export async function canCreateLocationRequest(
  companyId: string,
  session?: ClientSession,
) {
  const { subscription, plan } = await subscriptionWithPlan(
    companyId,
    session,
  );
  const usage = await getOrCreateCurrentUsage(
    subscription,
    plan,
    new Date(),
    session,
  );
  const result = canConsumeRequest({
    lifecycle: subscription,
    usage,
    overageEnabled: Boolean(plan.overage?.enabled),
    overageBehavior: plan.overage?.behavior ?? "HARD_LIMIT",
    overageApproved: Boolean(subscription.overageApproved),
  });
  return {
    ...result,
    code: result.reason,
    reason:
      result.reason === "REQUEST_LIMIT_REACHED"
        ? "Monthly request limit reached. Upgrade your plan or contact support."
        : result.reason === "SUBSCRIPTION_INACTIVE"
          ? "Your subscription does not currently allow new location requests."
          : undefined,
    usage,
    subscription,
    plan,
    remaining: getRemainingRequestsFromUsage(usage),
  };
}

export async function consumeLocationRequest(
  companyId: string,
  idempotencyKey: string,
  metadata: Record<string, unknown> = {},
  session?: ClientSession,
) {
  if (!idempotencyKey || idempotencyKey.length > 200) {
    throw new BillingError(
      422,
      "IDEMPOTENCY_KEY_REQUIRED",
      "A valid request idempotency key is required.",
    );
  }
  const check = await canCreateLocationRequest(companyId, session);
  if (!check.allowed) {
    throw new BillingError(
      409,
      check.code ?? "REQUEST_NOT_ALLOWED",
      check.reason ??
        "Your subscription does not currently allow new location requests.",
    );
  }

  const entitlement =
    check.usage.includedRequests +
    check.usage.addOnRequests +
    check.usage.manualAdjustment;
  const filter: AnyDocument = {
    _id: check.usage._id,
    consumptionKeys: { $ne: idempotencyKey },
  };
  if (!check.overage) filter.requestsUsed = { $lt: entitlement };
  const previousUsed = check.usage.requestsUsed;
  const usage = await SubscriptionUsage.findOneAndUpdate(
    filter,
    {
      $inc: { requestsUsed: 1 },
      $addToSet: { consumptionKeys: idempotencyKey },
    },
    { new: true, ...(session ? { session } : {}) },
  ).select("+consumptionKeys");

  if (!usage) {
    const duplicateQuery = SubscriptionUsage.findOne({
      _id: check.usage._id,
      consumptionKeys: idempotencyKey,
    }).select("+consumptionKeys");
    if (session) duplicateQuery.session(session);
    const duplicate = await duplicateQuery;
    if (duplicate) {
      return {
        usage: duplicate,
        duplicate: true,
        remaining: getRemainingRequestsFromUsage(duplicate),
      };
    }
    throw new BillingError(
      409,
      "REQUEST_LIMIT_REACHED",
      "Monthly request limit reached. Upgrade your plan or contact support.",
    );
  }

  const addOnUsed = Math.min(
    Math.max(
      usage.requestsUsed -
        usage.includedRequests -
        usage.manualAdjustment,
      0,
    ),
    usage.addOnRequests,
  );
  const overageRequests = getOverageRequestsFromUsage(usage);
  usage.addOnRequestsUsed = addOnUsed;
  usage.overageRequests = overageRequests;
  await usage.save(session ? { session } : undefined);

  if (addOnUsed > check.usage.addOnRequestsUsed) {
    const addOns = await activeAddOnRemaining(
      companyId,
      identifier(check.subscription._id),
      new Date(),
      session,
    );
    const item = addOns.items.find(
      (candidate) => candidate.requestsUsed < candidate.requestsPurchased,
    );
    if (item) {
      item.requestsUsed += 1;
      if (item.requestsUsed >= item.requestsPurchased) {
        item.status = "EXHAUSTED";
      }
      await item.save(session ? { session } : undefined);
    }
  }

  await new BillingEvent({
    companyId,
    subscriptionId: check.subscription._id,
    type: "REQUEST_LINK_CREATED",
    idempotencyKey,
    metadata: { ...metadata, overage: overageRequests > 0 },
  }).save(session ? { session } : undefined);

  const beforeThreshold = usageWarningThreshold(
    usagePercentage({ ...usage.toObject(), requestsUsed: previousUsed }),
  );
  const afterThreshold = usageWarningThreshold(usagePercentage(usage));
  if (afterThreshold > beforeThreshold) {
    await notifyCompany(
      companyId,
      `USAGE_${afterThreshold}`,
      `${afterThreshold}% of request allowance used`,
      afterThreshold === 100
        ? "Your included request allowance is exhausted."
        : `Your company has used ${afterThreshold}% of this billing cycle's request allowance.`,
      identifier(check.subscription._id),
      {},
      session,
    );
  }

  if (
    check.subscription.status === "TRIALING" &&
    usage.requestsUsed >= usage.includedRequests
  ) {
    check.subscription.status = "EXPIRED";
    await check.subscription.save(session ? { session } : undefined);
    await notifyCompany(
      companyId,
      "TRIAL_EXPIRED",
      "Your free trial request allowance is exhausted",
      "Upgrade to create more location requests. Existing records remain visible under your retention policy.",
      identifier(check.subscription._id),
      {},
      session,
    );
  }
  return {
    usage,
    duplicate: false,
    remaining: getRemainingRequestsFromUsage(usage),
  };
}

export async function validateCouponForCompany(input: {
  companyId: string;
  code: string;
  planId: string;
  billingPeriod: "MONTHLY" | "ANNUAL";
  currency: string;
  subtotal: number;
}) {
  await dbConnect();
  const now = new Date();
  const coupon = await Coupon.findOne({
    code: input.code.trim().toUpperCase(),
    active: true,
    startDate: { $lte: now },
    expiryDate: { $gt: now },
  });
  if (!coupon) {
    throw new BillingError(
      422,
      "COUPON_INVALID",
      "This promotional code is invalid or expired.",
    );
  }
  if (
    coupon.maximumRedemptions &&
    coupon.redemptionCount >= coupon.maximumRedemptions
  ) {
    throw new BillingError(
      422,
      "COUPON_REDEMPTION_LIMIT",
      "This promotional code has reached its redemption limit.",
    );
  }
  if (
    coupon.eligiblePlanIds.length > 0 &&
    !coupon.eligiblePlanIds.some(
      (planId: AnyDocument) => identifier(planId) === input.planId,
    )
  ) {
    throw new BillingError(
      422,
      "COUPON_PLAN_INELIGIBLE",
      "This promotional code is not valid for the selected plan.",
    );
  }
  if (
    coupon.eligibleBillingPeriods.length > 0 &&
    !coupon.eligibleBillingPeriods.includes(input.billingPeriod)
  ) {
    throw new BillingError(
      422,
      "COUPON_PERIOD_INELIGIBLE",
      "This promotional code is not valid for the selected billing period.",
    );
  }
  if (coupon.currency && coupon.currency !== input.currency) {
    throw new BillingError(
      422,
      "COUPON_CURRENCY_INELIGIBLE",
      "This promotional code is not valid for the selected currency.",
    );
  }
  const companyRedemptions = await CouponRedemption.countDocuments({
    couponId: coupon._id,
    companyId: input.companyId,
  });
  if (companyRedemptions >= coupon.perCompanyUsageLimit) {
    throw new BillingError(
      422,
      "COUPON_COMPANY_LIMIT",
      "This company has already used this promotional code.",
    );
  }
  if (
    coupon.newCustomersOnly &&
    (await Payment.exists({
      companyId: input.companyId,
      status: "COMPLETED",
    }))
  ) {
    throw new BillingError(
      422,
      "COUPON_NEW_CUSTOMERS_ONLY",
      "This promotional code is for new customers only.",
    );
  }
  return {
    coupon,
    benefit: calculateCouponDiscount(
      coupon,
      input.subtotal,
      input.currency,
    ),
  };
}

export async function createCheckout(input: {
  companyId: string;
  customerId: string;
  customerEmail: string;
  planId: string;
  billingPeriod: "MONTHLY" | "ANNUAL";
  couponCode?: string;
  idempotencyKey: string;
  appUrl: string;
}) {
  await ensureBillingCatalog();
  const existing = await Payment.findOne({
    companyId: input.companyId,
    idempotencyKey: input.idempotencyKey,
  });
  if (existing) {
    const checkoutUrl = String(existing.metadata?.checkoutUrl ?? "");
    if (!checkoutUrl) {
      throw new BillingError(
        409,
        "CHECKOUT_IN_PROGRESS",
        "This checkout is already being prepared. Try again shortly.",
      );
    }
    const existingPlan = await Plan.findById(existing.targetPlanId);
    if (!existingPlan) {
      throw new BillingError(
        409,
        "PLAN_UNAVAILABLE",
        "The checkout plan is no longer available.",
      );
    }
    return {
      checkout: {
        provider: existing.provider,
        checkoutId: existing.providerCheckoutId,
        providerSubscriptionId: existing.providerSubscriptionId,
        checkoutUrl,
        isTest: existing.isTest,
      },
      payment: existing,
      plan: publicPlan(existingPlan),
      amount: existing.amount,
      currency: existing.currency,
      duplicate: true,
    };
  }

  const { company, profile } = await companyContext(input.companyId);
  if (!isLaunchMarket(company.countryCode)) {
    throw new BillingError(
      409,
      "MARKET_NOT_LAUNCHED",
      "Paid plans are currently available only in India, Canada, and the United States.",
    );
  }
  let subscription = await Subscription.findOne({
    companyId: input.companyId,
  });
  const currentPlan = subscription
    ? await Plan.findById(subscription.planId)
    : null;
  const plan = await Plan.findOne({ _id: input.planId, active: true });
  if (!plan) {
    throw new BillingError(
      404,
      "PLAN_NOT_FOUND",
      "Subscription plan not found.",
    );
  }
  if (plan.enterprise) {
    throw new BillingError(
      409,
      "ENTERPRISE_APPROVAL_REQUIRED",
      "Enterprise plans require Locate Now platform-admin approval.",
    );
  }
  const hasCurrentPlanAccess = Boolean(
    subscription &&
      currentPlan &&
      subscription.status !== "PENDING_PAYMENT" &&
      subscriptionHasAccess(subscription),
  );
  if (hasCurrentPlanAccess && plan.sortOrder < currentPlan!.sortOrder) {
    throw new BillingError(
      409,
      "USE_DOWNGRADE_FLOW",
      "Lower plans must be scheduled through the downgrade flow.",
    );
  }

  const price = await PlanPrice.findOne({
    planId: plan._id,
    region: profile.assignedRegion,
    currency: profile.assignedCurrency,
    active: true,
  });
  if (!price) {
    throw new BillingError(
      409,
      "REGIONAL_PRICE_UNAVAILABLE",
      "No active price is configured for this company billing region.",
    );
  }
  const fullPrice =
    input.billingPeriod === "ANNUAL"
      ? price.annualAmount
      : price.monthlyAmount;
  const upgrading =
    hasCurrentPlanAccess && plan.sortOrder > currentPlan!.sortOrder;
  const subtotal = upgrading
    ? proratedUpgradeAmount({
        currentAmount: subscription.basePrice,
        newAmount: fullPrice,
        periodStart: new Date(subscription.currentPeriodStart),
        periodEnd: new Date(subscription.currentPeriodEnd),
      })
    : fullPrice;

  let coupon: AnyDocument | undefined;
  let discount = 0;
  let requestCredits = 0;
  let trialDays = 0;
  if (input.couponCode) {
    const validated = await validateCouponForCompany({
      companyId: input.companyId,
      code: input.couponCode,
      planId: identifier(plan._id),
      billingPeriod: input.billingPeriod,
      currency: price.currency,
      subtotal,
    });
    coupon = validated.coupon;
    ({ discount, requestCredits, trialDays } = validated.benefit);
  }
  const amount = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const provider = defaultProviderForRegion(
    profile.assignedRegion,
  ) as PaymentProviderName;

  if (!subscription) {
    const pendingStart = new Date();
    try {
      subscription = await Subscription.create({
        companyId: company._id,
        planId: plan._id,
        billingPeriod: input.billingPeriod,
        currency: price.currency,
        basePrice: fullPrice,
        discount,
        tax: 0,
        finalPayableAmount: amount,
        currentPeriodStart: pendingStart,
        currentPeriodEnd: billingPeriodEnd(
          pendingStart,
          input.billingPeriod,
        ),
        status: "PENDING_PAYMENT",
        provider,
        assignedRegion: profile.assignedRegion,
        paymentStatus: "PENDING",
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const concurrent = await Subscription.findOne({
        companyId: input.companyId,
      });
      if (
        !concurrent ||
        !["PENDING_PAYMENT", "TRIALING"].includes(concurrent.status)
      ) {
        throw new BillingError(
          409,
          "SUBSCRIPTION_CHANGED",
          "The subscription changed while checkout was starting. Review billing and try again.",
        );
      }
      subscription = concurrent;
    }
  }

  if (provider !== "TEST" && (upgrading || discount > 0)) {
    throw new BillingError(
      409,
      "LIVE_ADJUSTMENT_NOT_CONFIGURED",
      "Live prorated or discounted recurring checkout requires provider-side configuration. Use test mode or contact support.",
    );
  }

  let payment;
  try {
    payment = await Payment.create({
      customerId: input.customerId,
      companyId: company._id,
      subscriptionId: subscription._id,
      purpose: upgrading ? "UPGRADE" : "SUBSCRIPTION",
      targetPlanId: plan._id,
      targetBillingPeriod: input.billingPeriod,
      couponId: coupon?._id,
      method: provider === "TEST" ? "TEST" : "CARD",
      provider,
      transactionReference: `PENDING-${randomBytes(8).toString("hex").toUpperCase()}`,
      idempotencyKey: input.idempotencyKey,
      amount,
      currency: price.currency,
      isTest: provider === "TEST",
      status: provider === "TEST" ? "TEST_PENDING" : "PENDING",
      metadata: {
        fullPrice,
        subtotal,
        discount,
        requestCredits,
        trialDays,
        region: profile.assignedRegion,
        billingCountry: company.countryCode,
      },
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const concurrent = await Payment.findOne({
        companyId: input.companyId,
        idempotencyKey: input.idempotencyKey,
      });
      if (concurrent) {
        throw new BillingError(
          409,
          "CHECKOUT_IN_PROGRESS",
          "This checkout is already being prepared. Try again shortly.",
        );
      }
    }
    throw error;
  }

  try {
    const providerPriceId =
      provider === "STRIPE"
        ? price.stripePriceIds?.[input.billingPeriod.toLowerCase()]
        : provider === "RAZORPAY"
          ? price.razorpayPlanIds?.[input.billingPeriod.toLowerCase()]
          : undefined;
    const checkout = await gatewayFor(provider).createCheckout({
      provider,
      companyId: input.companyId,
      subscriptionId: identifier(subscription._id),
      customerEmail: input.customerEmail,
      currency: price.currency,
      amount,
      billingPeriod: input.billingPeriod,
      description: `${plan.name} ${input.billingPeriod.toLowerCase()} subscription`,
      providerPriceId,
      successUrl: `${input.appUrl}/dashboard/billing?checkout=success`,
      cancelUrl: `${input.appUrl}/dashboard/billing?checkout=cancelled`,
      idempotencyKey: input.idempotencyKey,
    });
    payment.providerCheckoutId = checkout.checkoutId;
    payment.providerSubscriptionId = checkout.providerSubscriptionId;
    payment.isTest = checkout.isTest;
    payment.transactionReference = checkout.checkoutId;
    payment.metadata = {
      ...payment.metadata,
      checkoutUrl: checkout.checkoutUrl,
    };
    await payment.save();
    await BillingEvent.create({
      companyId: company._id,
      subscriptionId: subscription._id,
      type: "CHECKOUT_CREATED",
      idempotencyKey: `checkout:${input.idempotencyKey}`,
      amount,
      currency: price.currency,
      metadata: {
        provider,
        paymentId: identifier(payment._id),
        targetPlanId: identifier(plan._id),
        isTest: checkout.isTest,
      },
    });
    return {
      checkout,
      payment,
      plan: publicPlan(plan),
      amount,
      currency: price.currency,
      duplicate: false,
    };
  } catch (error) {
    payment.status = "FAILED";
    payment.metadata = {
      ...payment.metadata,
      checkoutError:
        error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
    };
    await payment.save();
    throw error;
  }
}

export async function nextInvoiceNumber(
  session?: ClientSession,
  now = new Date(),
) {
  await InvoiceSequence.init();
  const year = now.getUTCFullYear();
  const sequence = await InvoiceSequence.findOneAndUpdate(
    { year },
    { $inc: { value: 1 } },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      ...(session ? { session } : {}),
    },
  );
  if (!sequence) {
    throw new BillingError(
      500,
      "INVOICE_NUMBER_UNAVAILABLE",
      "An invoice number could not be reserved.",
    );
  }
  return formatInvoiceNumber(year, Number(sequence.value));
}

async function createInvoiceForPayment(
  payment: AnyDocument,
  subscription: AnyDocument,
  plan: AnyDocument,
  options: {
    session?: ClientSession;
    company?: AnyDocument;
    profile?: AnyDocument;
  } = {},
) {
  const { session } = options;
  if (payment.invoiceId) {
    const existingQuery = Invoice.findById(payment.invoiceId);
    if (session) existingQuery.session(session);
    const existing = await existingQuery;
    if (existing) return existing;
  }
  const context =
    options.company && options.profile
      ? { company: options.company, profile: options.profile }
      : await companyContext(identifier(payment.companyId));
  const { company, profile } = context;
  const isAddOn = payment.purpose === "ADD_ON";
  const isOverage = payment.purpose === "OVERAGE";
  const baseAmount =
    isAddOn || isOverage
      ? 0
      : Number(payment.metadata?.subtotal ?? payment.amount ?? 0);
  const discount = Number(payment.metadata?.discount ?? 0);
  const createdAt = new Date();
  const taxAmount = Number(payment.metadata?.tax ?? 0);
  const [invoice] = await Invoice.create([{
    invoiceNumber: await nextInvoiceNumber(session),
    paymentId: payment._id,
    companyId: company._id,
    subscriptionId: subscription._id,
    companyName: company.name,
    billingCompanyName: company.name,
    billingEmail: company.billingEmail,
    countryCode: company.countryCode,
    billingAddress: profile.billingAddress ?? "",
    taxIdentificationNumber: profile.taxIdentificationNumber,
    planName: plan.name,
    billingPeriodStart: subscription.currentPeriodStart,
    billingPeriodEnd: subscription.currentPeriodEnd,
    baseAmount,
    discount,
    overageCharges: isOverage ? payment.amount : 0,
    addOnCharges: isAddOn ? payment.amount : 0,
    tax: taxAmount,
    total: payment.amount,
    currency: payment.currency,
    status: "PAID",
    issueDate: createdAt,
    dueDate: createdAt,
    subtotal: Math.max(0, Number(payment.amount ?? 0) - taxAmount),
    taxAmount,
    paymentMethod: payment.provider,
    issuedAt: createdAt,
    paidAt: createdAt,
    createdById: payment.customerId,
    paymentStatus: "PAID",
    paymentDate: createdAt,
    paymentReference: payment.transactionReference,
    taxConfigurationReviewed: profile.taxConfigurationReviewed,
    isTest: payment.isTest,
  }], session ? { session } : undefined);

  const invoiceItems = [{
      invoiceId: invoice._id,
      companyId: company._id,
      type: isAddOn ? "ADD_ON" : isOverage ? "OVERAGE" : "PLAN",
      description: isAddOn
        ? String(payment.metadata?.packName ?? "Additional request pack")
        : isOverage
          ? "Usage overage"
          : `${plan.name} subscription`,
      quantity: 1,
      unitAmount: isAddOn || isOverage ? payment.amount : baseAmount,
      amount: isAddOn || isOverage ? payment.amount : baseAmount,
    }];
  if (discount > 0) {
    invoiceItems.push({
      invoiceId: invoice._id,
      companyId: company._id,
      type: "DISCOUNT",
      description: "Promotional discount",
      quantity: 1,
      unitAmount: -discount,
      amount: -discount,
    });
  }
  if (session) {
    await InvoiceItem.insertMany(invoiceItems, { session });
  } else {
    await InvoiceItem.insertMany(invoiceItems);
  }
  payment.invoiceId = invoice._id;
  await payment.save(session ? { session } : undefined);
  return invoice;
}

async function redeemPaymentCoupon(
  payment: AnyDocument,
  subscription: AnyDocument,
  invoice: AnyDocument,
  session?: ClientSession,
) {
  if (!payment.couponId) return;
  const coupon = await Coupon.findOneAndUpdate(
    {
      _id: payment.couponId,
      active: true,
      $expr: {
        $or: [
          { $eq: [{ $type: "$maximumRedemptions" }, "missing"] },
          { $lt: ["$redemptionCount", "$maximumRedemptions"] },
        ],
      },
    },
    { $inc: { redemptionCount: 1 } },
    { new: true, ...(session ? { session } : {}) },
  );
  if (!coupon) {
    throw new BillingError(
      409,
      "COUPON_REDEMPTION_LIMIT",
      "The promotional code became unavailable before payment completed.",
    );
  }
  await new CouponRedemption({
    couponId: coupon._id,
    paymentId: payment._id,
    companyId: payment.companyId,
    subscriptionId: subscription._id,
    invoiceId: invoice._id,
    discountAmount: Number(payment.metadata?.discount ?? 0),
    requestCredits: Number(payment.metadata?.requestCredits ?? 0),
    trialDaysAdded: Number(payment.metadata?.trialDays ?? 0),
  }).save(session ? { session } : undefined);
}

async function completedPaymentResult(payment: AnyDocument) {
  const [subscription, invoice, purchased] = await Promise.all([
    Subscription.findById(payment.subscriptionId),
    payment.invoiceId
      ? Invoice.findById(payment.invoiceId)
      : Invoice.findOne({ paymentId: payment._id }),
    payment.purpose === "ADD_ON"
      ? PurchasedAddOn.findOne({ paymentId: payment._id })
      : Promise.resolve(null),
  ]);
  return {
    payment,
    subscription,
    invoice,
    ...(purchased ? { purchased } : {}),
    duplicate: true,
  };
}

export async function completePayment(
  suppliedPayment: AnyDocument,
  providerReference?: string,
  providerSubscriptionId?: string,
  providerEvent?: ProviderBillingEventContext,
) {
  const database = await dbConnect();
  await Promise.all([
    Payment.init(),
    Invoice.init(),
    InvoiceSequence.init(),
    CouponRedemption.init(),
    PurchasedAddOn.init(),
    SubscriptionChange.init(),
  ]);
  const suppliedId = suppliedPayment?._id;
  if (!suppliedId) {
    throw new BillingError(
      404,
      "PAYMENT_NOT_FOUND",
      "Payment could not be completed.",
    );
  }

  const existing = await Payment.findById(suppliedId);
  if (!existing) {
    throw new BillingError(
      404,
      "PAYMENT_NOT_FOUND",
      "Payment could not be completed.",
    );
  }
  if (existing.status === "COMPLETED") {
    return completedPaymentResult(existing);
  }

  const leaseId = randomBytes(24).toString("base64url");
  const processingStartedAt = new Date();
  const staleLeaseAt = new Date(
    processingStartedAt.getTime() - 5 * 60 * 1_000,
  );
  const payment = await Payment.findOneAndUpdate(
    {
      _id: existing._id,
      $or: [
        { status: { $in: ["PENDING", "TEST_PENDING", "FAILED"] } },
        { status: "PROCESSING", processingStartedAt: { $lt: staleLeaseAt } },
      ],
    },
    {
      $set: {
        status: "PROCESSING",
        processingStartedAt,
        processingLeaseId: leaseId,
        ...(providerReference ? { providerPaymentId: providerReference } : {}),
        ...(providerSubscriptionId
          ? { providerSubscriptionId }
          : {}),
        ...(providerEvent
          ? {
              providerEventId: providerEvent.eventId,
              providerEventType: providerEvent.eventType,
              providerEventOccurredAt: providerEvent.occurredAt,
              providerPeriodStart: providerEvent.periodStart,
              providerPeriodEnd: providerEvent.periodEnd,
            }
          : {}),
      },
      $unset: { failedAt: "" },
      ...(providerEvent ? { $inc: { providerEventVersion: 1 } } : {}),
    },
    { new: true },
  ).select("+processingLeaseId");

  if (!payment) {
    const current = await Payment.findById(existing._id);
    if (current?.status === "COMPLETED") {
      return completedPaymentResult(current);
    }
    throw new BillingError(
      409,
      "PAYMENT_PROCESSING",
      "This payment is already being finalized. A verified webhook retry will recover it safely.",
    );
  }

  const { company: billingCompany, profile: billingProfile } =
    await companyContext(identifier(payment.companyId));
  const checkoutRegion = String(payment.metadata?.region ?? "");
  const checkoutCountry = String(
    payment.metadata?.billingCountry ?? "",
  ).toUpperCase();
  const billingAssignmentChanged =
    payment.currency !== billingProfile.assignedCurrency ||
    (checkoutRegion !== "" &&
      checkoutRegion !== billingProfile.assignedRegion) ||
    (checkoutCountry !== "" &&
      checkoutCountry !== billingCompany.countryCode);

  let result: AnyDocument | null = null;
  let committedTitle = "";
  let committedMessage = "";
  let assignmentMismatch = false;
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const claimedPayment = await Payment.findOne({
        _id: payment._id,
        status: "PROCESSING",
        processingLeaseId: leaseId,
      })
        .select("+processingLeaseId")
        .session(transaction);
      if (!claimedPayment) {
        throw new BillingError(
          409,
          "PAYMENT_PROCESSING_LEASE_LOST",
          "Payment finalization was safely taken over by another verified event.",
        );
      }
      const subscription = await Subscription.findOne({
        _id: claimedPayment.subscriptionId,
        companyId: claimedPayment.companyId,
      }).session(transaction);
      if (!subscription) {
        throw new BillingError(
          409,
          "SUBSCRIPTION_NOT_FOUND",
          "Payment subscription is unavailable.",
        );
      }
      if (subscription.status === "CANCELLED") {
        throw new BillingError(
          409,
          "SUBSCRIPTION_CANCELLED",
          "A completed cancellation cannot be reactivated by a late payment event.",
        );
      }
      if (
        providerEvent &&
        subscription.providerLifecycleEventAt &&
        new Date(subscription.providerLifecycleEventAt).getTime() >
          providerEvent.occurredAt.getTime()
      ) {
        throw new BillingError(
          409,
          "STALE_PROVIDER_EVENT",
          "An older payment event cannot overwrite newer subscription state.",
        );
      }

      if (billingAssignmentChanged) {
        claimedPayment.status = "FAILED";
        claimedPayment.failedAt = new Date();
        claimedPayment.processingLeaseId = undefined;
        claimedPayment.processingStartedAt = undefined;
        claimedPayment.metadata = {
          ...claimedPayment.metadata,
          manualReviewRequired: true,
          completionFailure: "BILLING_ASSIGNMENT_CHANGED",
          currentCountry: billingCompany.countryCode,
          currentRegion: billingProfile.assignedRegion,
          currentCurrency: billingProfile.assignedCurrency,
        };
        await claimedPayment.save({ session: transaction });
        await new BillingEvent({
          companyId: claimedPayment.companyId,
          subscriptionId: subscription._id,
          type: "PAYMENT_BILLING_ASSIGNMENT_MISMATCH",
          amount: claimedPayment.amount,
          currency: claimedPayment.currency,
          metadata: {
            paymentId: identifier(claimedPayment._id),
            providerReference,
            manualReviewRequired: true,
          },
        }).save({ session: transaction });
        assignmentMismatch = true;
        return;
      }

      const now = new Date();
      if (claimedPayment.purpose === "ADD_ON") {
        const plan = await Plan.findById(subscription.planId).session(
          transaction,
        );
        if (!plan) {
          throw new BillingError(
            409,
            "PLAN_UNAVAILABLE",
            "The assigned subscription plan is unavailable.",
          );
        }
        requireAddOnEligibility(subscription, plan);
        const pack = await AddOnPack.findOne({
          _id: claimedPayment.targetAddOnPackId,
          active: true,
          currency: claimedPayment.currency,
        }).session(transaction);
        if (!pack) {
          throw new BillingError(
            409,
            "ADD_ON_NOT_FOUND",
            "Request pack is unavailable.",
          );
        }
        requirePackEligibility(pack, plan);
        const [purchased] = await PurchasedAddOn.create(
          [
            {
              companyId: claimedPayment.companyId,
              subscriptionId: subscription._id,
              addOnPackId: pack._id,
              requestsPurchased: pack.requests,
              requestsUsed: 0,
              price: claimedPayment.amount,
              currency: claimedPayment.currency,
              purchasedAt: now,
              expiresAt: addDays(now, pack.expiryDays),
              status: "ACTIVE",
              paymentId: claimedPayment._id,
              isTest: claimedPayment.isTest,
            },
          ],
          { session: transaction },
        );
        await getOrCreateCurrentUsage(
          subscription,
          plan,
          now,
          transaction,
        );
        claimedPayment.status = "COMPLETED";
        claimedPayment.completedAt = now;
        claimedPayment.processingLeaseId = undefined;
        claimedPayment.processingStartedAt = undefined;
        await claimedPayment.save({ session: transaction });
        const invoice = await createInvoiceForPayment(
          claimedPayment,
          subscription,
          plan,
          {
            session: transaction,
            company: billingCompany,
            profile: billingProfile,
          },
        );
        committedTitle = "Additional request pack activated";
        committedMessage = `${pack.requests.toLocaleString()} additional requests are now available until ${new Date(purchased.expiresAt).toLocaleDateString()}.`;
        await notifyCompany(
          identifier(claimedPayment.companyId),
          "ADD_ON_PURCHASED",
          committedTitle,
          committedMessage,
          identifier(subscription._id),
          { isTest: claimedPayment.isTest },
          transaction,
        );
        result = {
          payment: claimedPayment,
          subscription,
          invoice,
          purchased,
          duplicate: false,
        };
        return;
      }

      const plan = await Plan.findById(
        claimedPayment.targetPlanId,
      ).session(transaction);
      if (!plan) {
        throw new BillingError(
          409,
          "PLAN_NOT_FOUND",
          "The paid subscription plan is unavailable.",
        );
      }
      const wasPaidUpgrade =
        claimedPayment.purpose === "UPGRADE" &&
        subscription.status !== "TRIALING" &&
        new Date(subscription.currentPeriodEnd).getTime() > now.getTime();
      const period = claimedPayment.targetBillingPeriod as
        | "MONTHLY"
        | "ANNUAL";
      const previousPlanId = subscription.planId;

      subscription.planId = plan._id;
      subscription.billingPeriod = period;
      subscription.currency = claimedPayment.currency;
      subscription.assignedRegion = String(
        claimedPayment.metadata?.region ?? subscription.assignedRegion,
      );
      subscription.basePrice = Number(
        claimedPayment.metadata?.fullPrice ?? claimedPayment.amount,
      );
      subscription.discount = Number(claimedPayment.metadata?.discount ?? 0);
      subscription.tax = Number(claimedPayment.metadata?.tax ?? 0);
      subscription.finalPayableAmount = claimedPayment.amount;
      subscription.currentPeriodStart = wasPaidUpgrade
        ? subscription.currentPeriodStart
        : now;
      subscription.currentPeriodEnd = wasPaidUpgrade
        ? subscription.currentPeriodEnd
        : billingPeriodEnd(now, period);
      subscription.renewalDate = subscription.currentPeriodEnd;
      subscription.trialStart = undefined;
      subscription.trialEnd = undefined;
      subscription.status = "ACTIVE";
      subscription.provider = claimedPayment.provider;
      subscription.providerSubscriptionId =
        providerSubscriptionId ??
        claimedPayment.providerSubscriptionId ??
        subscription.providerSubscriptionId;
      subscription.paymentStatus = "PAID";
      subscription.couponId = claimedPayment.couponId;
      subscription.cancelAtPeriodEnd = false;
      subscription.cancellationDate = undefined;
      subscription.gracePeriodEnd = undefined;
      if (providerEvent) {
        subscription.providerLifecycleEventId = providerEvent.eventId;
        subscription.providerLifecycleEventType = providerEvent.eventType;
        subscription.providerLifecycleEventAt = providerEvent.occurredAt;
        subscription.providerLifecycleVersion =
          Number(subscription.providerLifecycleVersion ?? 0) + 1;
        subscription.providerPeriodStart = providerEvent.periodStart;
        subscription.providerPeriodEnd = providerEvent.periodEnd;
      }
      await subscription.save({ session: transaction });

      const usage = await getOrCreateCurrentUsage(
        subscription,
        plan,
        now,
        transaction,
      );
      usage.includedRequests = effectiveLimit(
        subscription,
        plan,
        "monthlyRequests",
      );
      usage.manualAdjustment += Number(
        claimedPayment.metadata?.requestCredits ?? 0,
      );
      await usage.save({ session: transaction });
      await Company.updateOne(
        { _id: claimedPayment.companyId },
        { $set: { dataRetentionDays: plan.limits.retentionDays } },
        { session: transaction },
      );

      claimedPayment.status = "COMPLETED";
      claimedPayment.completedAt = now;
      claimedPayment.processingLeaseId = undefined;
      claimedPayment.processingStartedAt = undefined;
      await claimedPayment.save({ session: transaction });
      const invoice = await createInvoiceForPayment(
        claimedPayment,
        subscription,
        plan,
        {
          session: transaction,
          company: billingCompany,
          profile: billingProfile,
        },
      );
      await redeemPaymentCoupon(
        claimedPayment,
        subscription,
        invoice,
        transaction,
      );
      await SubscriptionChange.create(
        [
          {
            paymentId: claimedPayment._id,
            companyId: claimedPayment.companyId,
            subscriptionId: subscription._id,
            fromPlanId: previousPlanId,
            toPlanId: plan._id,
            type:
              claimedPayment.purpose === "UPGRADE" ? "UPGRADE" : "MANUAL",
            effectiveAt: now,
            status: "APPLIED",
            proratedAmount:
              claimedPayment.purpose === "UPGRADE"
                ? claimedPayment.amount
                : 0,
            currency: claimedPayment.currency,
          },
        ],
        { session: transaction },
      );
      committedTitle =
        claimedPayment.purpose === "UPGRADE"
          ? `Upgraded to ${plan.name}`
          : "Payment successful";
      committedMessage = `${plan.name} is active through ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}.${claimedPayment.isTest ? " This was a test transaction." : ""}`;
      await notifyCompany(
        identifier(claimedPayment.companyId),
        claimedPayment.purpose === "UPGRADE"
          ? "SUBSCRIPTION_UPGRADED"
          : "PAYMENT_SUCCESSFUL",
        committedTitle,
        committedMessage,
        identifier(subscription._id),
        {
          isTest: claimedPayment.isTest,
          invoiceId: identifier(invoice._id),
        },
        transaction,
      );
      result = {
        payment: claimedPayment,
        subscription,
        invoice,
        usage,
        duplicate: false,
      };
    });
  } finally {
    await transaction.endSession();
  }

  if (assignmentMismatch) {
    throw new BillingError(
      409,
      "BILLING_ASSIGNMENT_CHANGED",
      "Billing country changed after checkout began. The payment requires manual review before activation.",
    );
  }
  if (!result) {
    const current = await Payment.findById(payment._id);
    if (current?.status === "COMPLETED") {
      return completedPaymentResult(current);
    }
    throw new BillingError(
      503,
      "PAYMENT_COMPLETION_FAILED",
      "Payment finalization did not commit. The verified provider event can be retried safely.",
    );
  }

  if (committedTitle && committedMessage) {
    const admins = await User.find({
      companyId: payment.companyId,
      role: "COMPANY_ADMIN",
      status: "ACTIVE",
    })
      .select("email")
      .lean();
    await Promise.allSettled(
      admins.map((admin) =>
        sendBillingEmail(admin.email, committedTitle, committedMessage),
      ),
    );
  }
  return result;
}

export async function completeTestPayment(
  companyId: string,
  checkoutId: string,
) {
  await dbConnect();
  const payment = await Payment.findOne({
    companyId,
    provider: "TEST",
    providerCheckoutId: checkoutId,
    status: { $in: ["TEST_PENDING", "PROCESSING", "FAILED", "COMPLETED"] },
    isTest: true,
  });
  if (!payment) {
    throw new BillingError(
      404,
      "TEST_PAYMENT_NOT_FOUND",
      "Pending test checkout not found.",
    );
  }
  return completePayment(
    payment,
    payment.providerPaymentId ??
      `test_payment_${randomBytes(8).toString("hex")}`,
  );
}

export async function completeProviderPayment(
  provider: "STRIPE" | "RAZORPAY",
  checkoutId: string,
  providerPaymentId: string,
  providerSubscriptionId?: string,
  providerEvent?: ProviderBillingEventContext,
) {
  await dbConnect();
  const payment = await Payment.findOne({
    provider,
    $or: [
      { providerCheckoutId: checkoutId },
      { providerSubscriptionId: checkoutId },
    ],
    status: { $in: ["PENDING", "PROCESSING", "FAILED", "COMPLETED"] },
  });
  if (!payment) return null;
  return completePayment(
    payment,
    providerPaymentId,
    providerSubscriptionId,
    providerEvent,
  );
}

export async function renewProviderSubscription(input: {
  provider: "STRIPE" | "RAZORPAY";
  providerSubscriptionId: string;
  providerPaymentId: string;
  amount?: number;
  currency?: string;
  providerEvent?: ProviderBillingEventContext;
}) {
  await dbConnect();
  if (
    await Payment.exists({
      provider: input.provider,
      providerPaymentId: input.providerPaymentId,
    })
  ) {
    return null;
  }
  const subscription = await Subscription.findOne({
    provider: input.provider,
    providerSubscriptionId: input.providerSubscriptionId,
  });
  if (!subscription) return null;
  if (
    subscription.status === "CANCELLED" ||
    (input.providerEvent &&
      subscription.providerLifecycleEventAt &&
      new Date(subscription.providerLifecycleEventAt).getTime() >
        input.providerEvent.occurredAt.getTime())
  ) {
    return null;
  }

  const now = new Date();
  if (
    new Date(subscription.currentPeriodEnd).getTime() >
    addDays(now, 2).getTime()
  ) {
    return null;
  }
  if (
    subscription.pendingPlanId &&
    subscription.pendingPlanEffectiveAt &&
    new Date(subscription.pendingPlanEffectiveAt) <= now
  ) {
    subscription.planId = subscription.pendingPlanId;
    subscription.pendingPlanId = undefined;
    subscription.pendingPlanEffectiveAt = undefined;
    await SubscriptionChange.updateOne(
      {
        subscriptionId: subscription._id,
        type: "DOWNGRADE",
        status: "PENDING",
      },
      { $set: { status: "APPLIED" } },
    );
  }

  const plan = await Plan.findById(subscription.planId);
  const owner = await User.findOne({
    companyId: subscription.companyId,
    role: "COMPANY_ADMIN",
    status: "ACTIVE",
  });
  if (!plan || !owner) {
    throw new Error("Renewal plan or company administrator is unavailable.");
  }
  const start = new Date(
    Math.max(now.getTime(), new Date(subscription.currentPeriodEnd).getTime()),
  );
  const end = billingPeriodEnd(
    start,
    subscription.billingPeriod as "MONTHLY" | "ANNUAL",
  );
  subscription.currentPeriodStart = start;
  subscription.currentPeriodEnd = end;
  subscription.renewalDate = end;
  subscription.status = "ACTIVE";
  subscription.paymentStatus = "PAID";
  subscription.gracePeriodEnd = undefined;
  if (input.providerEvent) {
    subscription.providerLifecycleEventId = input.providerEvent.eventId;
    subscription.providerLifecycleEventType = input.providerEvent.eventType;
    subscription.providerLifecycleEventAt = input.providerEvent.occurredAt;
    subscription.providerLifecycleVersion =
      Number(subscription.providerLifecycleVersion ?? 0) + 1;
    subscription.providerPeriodStart = input.providerEvent.periodStart;
    subscription.providerPeriodEnd = input.providerEvent.periodEnd;
  }
  await subscription.save();

  const amount = input.amount ?? subscription.finalPayableAmount;
  const payment = await Payment.create({
    customerId: owner._id,
    companyId: subscription.companyId,
    subscriptionId: subscription._id,
    purpose: "SUBSCRIPTION",
    targetPlanId: plan._id,
    targetBillingPeriod: subscription.billingPeriod,
    method: "CARD",
    provider: input.provider,
    providerPaymentId: input.providerPaymentId,
    providerSubscriptionId: input.providerSubscriptionId,
    transactionReference: input.providerPaymentId,
    idempotencyKey: `renewal:${input.provider}:${input.providerPaymentId}`,
    amount,
    currency:
      input.currency?.toUpperCase() ?? subscription.currency,
    isTest: input.providerPaymentId.toLowerCase().includes("test"),
    status: "COMPLETED",
    completedAt: input.providerEvent?.occurredAt ?? now,
    providerEventId: input.providerEvent?.eventId,
    providerEventType: input.providerEvent?.eventType,
    providerEventOccurredAt: input.providerEvent?.occurredAt,
    providerEventVersion: input.providerEvent ? 1 : 0,
    providerPeriodStart: input.providerEvent?.periodStart,
    providerPeriodEnd: input.providerEvent?.periodEnd,
    metadata: { fullPrice: amount, subtotal: amount, renewal: true },
  });
  const invoice = await createInvoiceForPayment(
    payment,
    subscription,
    plan,
  );
  await getOrCreateCurrentUsage(subscription, plan, now);
  await Company.updateOne(
    { _id: subscription.companyId },
    { $set: { dataRetentionDays: plan.limits.retentionDays } },
  );
  await SubscriptionChange.create({
    companyId: subscription.companyId,
    subscriptionId: subscription._id,
    fromPlanId: plan._id,
    toPlanId: plan._id,
    type: "RENEWAL",
    effectiveAt: start,
    status: "APPLIED",
    currency: subscription.currency,
  });
  await notifyCompany(
    identifier(subscription.companyId),
    "SUBSCRIPTION_RENEWED",
    `${plan.name} renewed`,
    `Your subscription renewed through ${end.toLocaleDateString()}.`,
    identifier(subscription._id),
    { invoiceId: identifier(invoice._id) },
  );
  return { subscription, payment, invoice };
}

export async function markPaymentFailed(
  provider: "STRIPE" | "RAZORPAY",
  reference: string,
  providerEvent?: ProviderBillingEventContext,
) {
  const database = await dbConnect();
  const occurredAt = providerEvent?.occurredAt ?? new Date();
  const gracePeriodEnd = addDays(
    occurredAt,
    positiveIntegerEnvironment("BILLING_GRACE_PERIOD_DAYS", 7),
  );
  let result: AnyDocument | null = null;
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const paymentQuery = Payment.findOne({
        provider,
        $or: [
          { providerCheckoutId: reference },
          { providerSubscriptionId: reference },
        ],
      }).sort({ createdAt: -1 });
      paymentQuery.session(transaction);
      const payment = await paymentQuery;
      const subscription = payment?.subscriptionId
        ? await Subscription.findById(payment.subscriptionId).session(
            transaction,
          )
        : await Subscription.findOne({
            provider,
            providerSubscriptionId: reference,
          }).session(transaction);
      if (!subscription) return;

      if (
        subscription.status === "CANCELLED" ||
        (subscription.providerLifecycleEventAt &&
          new Date(subscription.providerLifecycleEventAt).getTime() >
            occurredAt.getTime())
      ) {
        result = { payment, subscription, ignored: true };
        return;
      }

      if (
        payment &&
        !["COMPLETED", "REFUNDED", "CANCELLED"].includes(payment.status) &&
        (!payment.providerEventOccurredAt ||
          new Date(payment.providerEventOccurredAt).getTime() <=
            occurredAt.getTime())
      ) {
        payment.status = "FAILED";
        payment.failedAt = occurredAt;
        payment.processingStartedAt = undefined;
        payment.processingLeaseId = undefined;
        if (providerEvent) {
          payment.providerEventId = providerEvent.eventId;
          payment.providerEventType = providerEvent.eventType;
          payment.providerEventOccurredAt = providerEvent.occurredAt;
          payment.providerEventVersion =
            Number(payment.providerEventVersion ?? 0) + 1;
          payment.providerPeriodStart = providerEvent.periodStart;
          payment.providerPeriodEnd = providerEvent.periodEnd;
        }
        await payment.save({ session: transaction });
      }

      subscription.status = "PAYMENT_FAILED";
      subscription.paymentStatus = "FAILED";
      subscription.gracePeriodEnd = gracePeriodEnd;
      if (providerEvent) {
        subscription.providerLifecycleEventId = providerEvent.eventId;
        subscription.providerLifecycleEventType = providerEvent.eventType;
        subscription.providerLifecycleEventAt = providerEvent.occurredAt;
        subscription.providerLifecycleVersion =
          Number(subscription.providerLifecycleVersion ?? 0) + 1;
        subscription.providerPeriodStart = providerEvent.periodStart;
        subscription.providerPeriodEnd = providerEvent.periodEnd;
      }
      await subscription.save({ session: transaction });
      await notifyCompany(
        identifier(subscription.companyId),
        "PAYMENT_FAILED",
        "Subscription payment failed",
        `Update your payment method before ${gracePeriodEnd.toLocaleDateString()} to avoid request restrictions.`,
        identifier(subscription._id),
        {},
        transaction,
      );
      result = { payment, subscription, ignored: false };
    });
  } finally {
    await transaction.endSession();
  }
  return result;
}

export async function markProviderSubscriptionCancelled(
  provider: "STRIPE" | "RAZORPAY",
  providerSubscriptionId: string,
  providerEvent?: ProviderBillingEventContext,
) {
  const database = await dbConnect();
  const occurredAt = providerEvent?.occurredAt ?? new Date();
  let result: AnyDocument | null = null;
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const subscription = await Subscription.findOne({
        provider,
        providerSubscriptionId,
      }).session(transaction);
      if (!subscription) return;
      if (
        subscription.providerLifecycleEventAt &&
        new Date(subscription.providerLifecycleEventAt).getTime() >=
          occurredAt.getTime()
      ) {
        result = subscription;
        return;
      }
      subscription.status = "CANCELLED";
      subscription.cancelAtPeriodEnd = false;
      subscription.cancellationDate = occurredAt;
      subscription.renewalDate = null;
      if (providerEvent) {
        subscription.providerLifecycleEventId = providerEvent.eventId;
        subscription.providerLifecycleEventType = providerEvent.eventType;
        subscription.providerLifecycleEventAt = providerEvent.occurredAt;
        subscription.providerLifecycleVersion =
          Number(subscription.providerLifecycleVersion ?? 0) + 1;
        subscription.providerPeriodStart = providerEvent.periodStart;
        subscription.providerPeriodEnd = providerEvent.periodEnd;
      }
      await subscription.save({ session: transaction });
      await SubscriptionChange.create(
        [
          {
            companyId: subscription.companyId,
            subscriptionId: subscription._id,
            fromPlanId: subscription.planId,
            type: "CANCELLATION",
            effectiveAt: occurredAt,
            status: "APPLIED",
            reason: `${provider} subscription cancellation webhook`,
          },
        ],
        { session: transaction },
      );
      await notifyCompany(
        identifier(subscription.companyId),
        "SUBSCRIPTION_CANCELLED",
        "Subscription cancelled",
        "Automatic renewal was cancelled by the payment provider.",
        identifier(subscription._id),
        { provider },
        transaction,
      );
      result = subscription;
    });
  } finally {
    await transaction.endSession();
  }
  return result;
}

export async function recordProviderRefund(input: {
  provider: "STRIPE" | "RAZORPAY";
  providerPaymentId: string;
  providerRefundId: string;
  amount?: number;
  currency?: string;
  reason?: string;
  succeeded?: boolean;
}) {
  await dbConnect();
  const payment = await Payment.findOne({
    provider: input.provider,
    providerPaymentId: input.providerPaymentId,
  });
  if (!payment) return null;
  const status = input.succeeded === false ? "PENDING" : "SUCCEEDED";
  const refund = await Refund.findOneAndUpdate(
    { providerRefundId: input.providerRefundId },
    {
      $setOnInsert: {
        companyId: payment.companyId,
        subscriptionId: payment.subscriptionId,
        paymentId: payment._id,
        invoiceId: payment.invoiceId,
        amount: input.amount ?? payment.amount,
        currency: (input.currency ?? payment.currency).toUpperCase(),
        providerRefundId: input.providerRefundId,
        reason: input.reason,
        isTest: payment.isTest,
      },
      $set: { status },
    },
    { new: true, upsert: true, runValidators: true },
  );
  if (status === "SUCCEEDED") {
    payment.status = "REFUNDED";
    await payment.save();
    if (payment.invoiceId) {
      await Invoice.updateOne(
        { _id: payment.invoiceId },
        { $set: { paymentStatus: "REFUNDED" } },
      );
    }
  }
  await notifyCompany(
    identifier(payment.companyId),
    status === "SUCCEEDED" ? "REFUND_SUCCEEDED" : "REFUND_PENDING",
    status === "SUCCEEDED" ? "Refund completed" : "Refund is processing",
    `${refund.amount.toLocaleString()} ${refund.currency} ${
      status === "SUCCEEDED" ? "was refunded" : "is being refunded"
    }.`,
    identifier(payment.subscriptionId),
    {
      provider: input.provider,
      providerRefundId: input.providerRefundId,
      paymentId: identifier(payment._id),
      amount: refund.amount,
      currency: refund.currency,
      isTest: payment.isTest,
    },
  );
  return refund;
}

export async function scheduleDowngrade(input: {
  companyId: string;
  planId: string;
  actorId: string;
}) {
  const { subscription, plan: currentPlan } =
    await subscriptionWithPlan(input.companyId);
  const nextPlan = await Plan.findOne({
    _id: input.planId,
    active: true,
  });
  if (
    !nextPlan ||
    nextPlan.enterprise ||
    nextPlan.sortOrder >= currentPlan.sortOrder
  ) {
    throw new BillingError(
      422,
      "INVALID_DOWNGRADE",
      "Choose a lower active self-service plan.",
    );
  }
  const [admins, dispatchUsers, branches] = await Promise.all([
    User.countDocuments({
      companyId: input.companyId,
      role: "COMPANY_ADMIN",
      status: "ACTIVE",
    }),
    User.countDocuments({
      companyId: input.companyId,
      role: "DISPATCH",
      status: "ACTIVE",
    }),
    Branch.countDocuments({ companyId: input.companyId, active: true }),
  ]);
  const blockers = downgradeCapacityBlockers({
    current: { companyAdmins: admins, dispatchUsers, branches },
    next: {
      companyAdmins: nextPlan.limits.companyAdmins,
      dispatchUsers: nextPlan.limits.dispatchUsers,
      branches: nextPlan.limits.branches,
    },
  });
  if (blockers.length > 0) {
    throw new BillingError(
      409,
      "DOWNGRADE_LIMITS_EXCEEDED",
      `Reduce ${blockers.join(", ")} before scheduling this downgrade.`,
    );
  }

  subscription.pendingPlanId = nextPlan._id;
  subscription.pendingPlanEffectiveAt = subscription.currentPeriodEnd;
  await subscription.save();
  const change = await SubscriptionChange.create({
    companyId: input.companyId,
    subscriptionId: subscription._id,
    fromPlanId: currentPlan._id,
    toPlanId: nextPlan._id,
    type: "DOWNGRADE",
    effectiveAt: subscription.currentPeriodEnd,
    status: "PENDING",
    actorId: input.actorId,
  });
  await notifyCompany(
    input.companyId,
    "DOWNGRADE_SCHEDULED",
    `Downgrade to ${nextPlan.name} scheduled`,
    `The plan change will take effect on ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}.`,
    identifier(subscription._id),
  );
  return { subscription, change, nextPlan: publicPlan(nextPlan) };
}

export async function cancelSubscription(input: {
  companyId: string;
  actorId: string;
  timing: "IMMEDIATE" | "PERIOD_END";
  reason?: string;
}) {
  const { subscription } = await subscriptionWithPlan(input.companyId);
  const now = new Date();
  subscription.cancellationDate = now;
  subscription.cancellationReason = input.reason;
  subscription.cancelAtPeriodEnd = input.timing === "PERIOD_END";
  subscription.status =
    input.timing === "IMMEDIATE" ? "CANCELLED" : subscription.status;
  if (input.timing === "IMMEDIATE") subscription.currentPeriodEnd = now;
  subscription.renewalDate = undefined;
  await subscription.save();
  await SubscriptionChange.create({
    companyId: input.companyId,
    subscriptionId: subscription._id,
    fromPlanId: subscription.planId,
    type: "CANCELLATION",
    effectiveAt:
      input.timing === "IMMEDIATE" ? now : subscription.currentPeriodEnd,
    status: input.timing === "IMMEDIATE" ? "APPLIED" : "PENDING",
    actorId: input.actorId,
    reason: input.reason,
  });
  await notifyCompany(
    input.companyId,
    "SUBSCRIPTION_CANCELLED",
    input.timing === "IMMEDIATE"
      ? "Subscription cancelled"
      : "Subscription cancellation scheduled",
    input.timing === "IMMEDIATE"
      ? "New location requests are now restricted."
      : `Access continues through ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}.`,
    identifier(subscription._id),
  );
  return subscription;
}

export async function reactivateSubscription(
  companyId: string,
  actorId: string,
) {
  await dbConnect();
  const subscription = await Subscription.findOne({
    companyId,
    cancelAtPeriodEnd: true,
    currentPeriodEnd: { $gt: new Date() },
  });
  if (!subscription) {
    throw new BillingError(
      409,
      "REACTIVATION_UNAVAILABLE",
      "This subscription cannot be reactivated.",
    );
  }
  subscription.cancelAtPeriodEnd = false;
  subscription.cancellationDate = undefined;
  subscription.cancellationReason = undefined;
  subscription.renewalDate = subscription.currentPeriodEnd;
  await subscription.save();
  await SubscriptionChange.create({
    companyId,
    subscriptionId: subscription._id,
    fromPlanId: subscription.planId,
    toPlanId: subscription.planId,
    type: "REACTIVATION",
    effectiveAt: new Date(),
    status: "APPLIED",
    actorId,
  });
  await BillingEvent.create({
    companyId,
    subscriptionId: subscription._id,
    type: "SUBSCRIPTION_REACTIVATED",
    metadata: { actorId },
  });
  return subscription;
}

export async function setOverageApproval(
  companyId: string,
  actorId: string,
  approved: boolean,
) {
  await dbConnect();
  const subscription = await Subscription.findOneAndUpdate(
    { companyId },
    { $set: { overageApproved: approved } },
    { new: true },
  );
  if (!subscription) {
    throw new BillingError(
      404,
      "SUBSCRIPTION_NOT_FOUND",
      "Subscription not found.",
    );
  }
  await BillingEvent.create({
    companyId,
    subscriptionId: subscription._id,
    type: approved ? "OVERAGE_APPROVED" : "OVERAGE_REVOKED",
    metadata: { actorId },
  });
  return subscription;
}

export async function createAddOnCheckout(input: {
  companyId: string;
  customerId: string;
  customerEmail: string;
  packId: string;
  idempotencyKey: string;
  appUrl: string;
}) {
  await dbConnect();
  const { company, profile } = await companyContext(input.companyId);
  if (!isLaunchMarket(company.countryCode)) {
    throw new BillingError(
      409,
      "MARKET_NOT_LAUNCHED",
      "Request packs are currently available only in India, Canada, and the United States.",
    );
  }
  const { subscription, plan } =
    await subscriptionWithPlan(input.companyId);
  requireAddOnEligibility(subscription, plan);
  const pack = await AddOnPack.findOne({
    _id: input.packId,
    active: true,
    currency: subscription.currency,
  });
  if (!pack) {
    throw new BillingError(
      404,
      "ADD_ON_NOT_FOUND",
      "Eligible request pack not found.",
    );
  }
  requirePackEligibility(pack, plan);

  const existing = await Payment.findOne({
    companyId: input.companyId,
    idempotencyKey: input.idempotencyKey,
  });
  if (existing) {
    if (
      existing.purpose !== "ADD_ON" ||
      identifier(existing.targetAddOnPackId) !== identifier(pack._id)
    ) {
      throw new BillingError(
        409,
        "IDEMPOTENCY_KEY_CONFLICT",
        "This idempotency key was already used for a different purchase.",
      );
    }
    const checkoutUrl = String(existing.metadata?.checkoutUrl ?? "");
    if (!checkoutUrl) {
      throw new BillingError(
        409,
        "CHECKOUT_IN_PROGRESS",
        "This checkout is already being prepared.",
      );
    }
    return {
      checkout: {
        provider: existing.provider,
        checkoutId: existing.providerCheckoutId,
        checkoutUrl,
        isTest: existing.isTest,
      },
      payment: existing,
      pack,
      duplicate: true,
    };
  }
  const provider = defaultProviderForRegion(
    profile.assignedRegion,
  ) as PaymentProviderName;
  const payment = await Payment.create({
    customerId: input.customerId,
    companyId: company._id,
    subscriptionId: subscription._id,
    purpose: "ADD_ON",
    targetAddOnPackId: pack._id,
    method: provider === "TEST" ? "TEST" : "CARD",
    provider,
    transactionReference: `PENDING-${randomBytes(8).toString("hex").toUpperCase()}`,
    idempotencyKey: input.idempotencyKey,
    amount: pack.price,
    currency: pack.currency,
    isTest: provider === "TEST",
    status: provider === "TEST" ? "TEST_PENDING" : "PENDING",
    metadata: {
      requests: pack.requests,
      packName: pack.name,
      region: profile.assignedRegion,
      billingCountry: company.countryCode,
    },
  });
  try {
    const checkout = await gatewayFor(provider).createCheckout({
      provider,
      companyId: input.companyId,
      subscriptionId: identifier(subscription._id),
      customerEmail: input.customerEmail,
      currency: pack.currency,
      amount: pack.price,
      billingPeriod: "MONTHLY",
      description: pack.name,
      successUrl: `${input.appUrl}/dashboard/billing?checkout=success`,
      cancelUrl: `${input.appUrl}/dashboard/billing?checkout=cancelled`,
      idempotencyKey: input.idempotencyKey,
      oneTime: true,
    });
    payment.providerCheckoutId = checkout.checkoutId;
    payment.transactionReference = checkout.checkoutId;
    payment.isTest = checkout.isTest;
    payment.metadata = {
      ...payment.metadata,
      checkoutUrl: checkout.checkoutUrl,
    };
    await payment.save();
    await BillingEvent.create({
      companyId: company._id,
      subscriptionId: subscription._id,
      type: "CHECKOUT_CREATED",
      idempotencyKey: `checkout:${input.idempotencyKey}`,
      amount: pack.price,
      currency: pack.currency,
      metadata: { purpose: "ADD_ON", paymentId: identifier(payment._id) },
    });
    return { checkout, payment, pack, duplicate: false };
  } catch (error) {
    payment.status = "FAILED";
    await payment.save();
    throw error;
  }
}

export async function manuallyActivateSubscription(input: {
  companyId: string;
  planId: string;
  actorId: string;
  currency: string;
  customPrice: number;
  startDate: Date;
  expiryDate: Date;
  requestLimit?: number;
  companyAdminLimit?: number;
  dispatchUserLimit?: number;
  branchLimit?: number;
  enabledFeatures?: string[];
  paymentStatus: string;
  internalNotes?: string;
}) {
  await ensureBillingCatalog();
  const { company, profile } = await companyContext(input.companyId);
  const plan = await Plan.findById(input.planId);
  if (!plan) {
    throw new BillingError(404, "PLAN_NOT_FOUND", "Plan not found.");
  }
  const subscription = await Subscription.findOneAndUpdate(
    { companyId: company._id },
    {
      $set: {
        planId: plan._id,
        billingPeriod: "MANUAL",
        currency: input.currency,
        basePrice: input.customPrice,
        discount: 0,
        tax: 0,
        finalPayableAmount: input.customPrice,
        currentPeriodStart: input.startDate,
        currentPeriodEnd: input.expiryDate,
        renewalDate: input.expiryDate,
        trialStart: null,
        trialEnd: null,
        status: "MANUALLY_ACTIVATED",
        provider: "MANUAL",
        assignedRegion: profile.assignedRegion,
        paymentStatus: input.paymentStatus,
        cancelAtPeriodEnd: false,
        manualOverrides: {
          requestLimit: input.requestLimit,
          companyAdminLimit: input.companyAdminLimit,
          dispatchUserLimit: input.dispatchUserLimit,
          branchLimit: input.branchLimit,
          enabledFeatures: input.enabledFeatures ?? [],
          expiryDate: input.expiryDate,
          internalNotes: input.internalNotes,
        },
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  await SubscriptionUsage.findOneAndUpdate(
    {
      subscriptionId: subscription._id,
      billingCycleStart: input.startDate,
    },
    {
      $set: {
        companyId: company._id,
        subscriptionId: subscription._id,
        billingCycleStart: input.startDate,
        billingCycleEnd: input.expiryDate,
        includedRequests:
          input.requestLimit ?? plan.limits.monthlyRequests,
      },
      $setOnInsert: { requestsUsed: 0 },
    },
    { upsert: true, new: true },
  );
  company.dataRetentionDays = plan.limits.retentionDays;
  await company.save();
  await SubscriptionChange.create({
    companyId: company._id,
    subscriptionId: subscription._id,
    toPlanId: plan._id,
    type: "MANUAL",
    effectiveAt: input.startDate,
    status: "APPLIED",
    actorId: input.actorId,
    reason: input.internalNotes,
  });
  await notifyCompany(
    input.companyId,
    "SUBSCRIPTION_MANUALLY_ACTIVATED",
    `${plan.name} activated`,
    `Locate Now activated your subscription through ${input.expiryDate.toLocaleDateString()}.`,
    identifier(subscription._id),
  );
  return subscription;
}

export async function recordManualPayment(input: {
  companyId: string;
  subscriptionId?: string;
  method:
    | "BANK_TRANSFER"
    | "UPI"
    | "CASH"
    | "CHEQUE"
    | "MANUAL_INVOICE"
    | "OTHER";
  paymentReference: string;
  proofReference?: string;
  paymentDate: Date;
  amount: number;
  currency: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  internalNotes?: string;
  actorId: string;
}) {
  await dbConnect();
  if (!(await Company.exists({ _id: input.companyId }))) {
    throw new BillingError(
      404,
      "COMPANY_NOT_FOUND",
      "Company not found.",
    );
  }
  const payment = await ManualPayment.create({
    companyId: input.companyId,
    subscriptionId: input.subscriptionId,
    method: input.method,
    paymentReference: input.paymentReference,
    proofReference: input.proofReference,
    paymentDate: input.paymentDate,
    amount: input.amount,
    currency: input.currency,
    status: input.status,
    internalNotes: input.internalNotes,
    reviewedBy: input.actorId,
    reviewedAt: input.status === "PENDING" ? undefined : new Date(),
  });
  if (input.status === "APPROVED" && input.subscriptionId) {
    await Subscription.updateOne(
      { _id: input.subscriptionId, companyId: input.companyId },
      {
        $set: {
          paymentStatus: "PAID",
          status: "MANUALLY_ACTIVATED",
          provider: "OFFLINE",
        },
      },
    );
  }
  await BillingEvent.create({
    companyId: input.companyId,
    subscriptionId: input.subscriptionId,
    type: `MANUAL_PAYMENT_${input.status}`,
    amount: input.amount,
    currency: input.currency,
    metadata: { paymentId: identifier(payment._id), actorId: input.actorId },
  });
  return payment;
}

export async function adjustUsage(input: {
  companyId: string;
  adjustment: number;
  reason: string;
  actorId: string;
}) {
  const { subscription, plan } = await subscriptionWithPlan(input.companyId);
  const usage = await getOrCreateCurrentUsage(subscription, plan);
  const next = usage.manualAdjustment + input.adjustment;
  if (usage.includedRequests + usage.addOnRequests + next < 0) {
    throw new BillingError(
      422,
      "INVALID_USAGE_ADJUSTMENT",
      "The adjustment would create a negative request entitlement.",
    );
  }
  usage.manualAdjustment = next;
  await usage.save();
  await BillingEvent.create({
    companyId: input.companyId,
    subscriptionId: subscription._id,
    type: "USAGE_MANUALLY_ADJUSTED",
    metadata: {
      adjustment: input.adjustment,
      reason: input.reason,
      actorId: input.actorId,
    },
  });
  return usage;
}

export async function assignCompanyBillingRegion(input: {
  companyId: string;
  countryCode: string;
  actorId: string;
  billingAddress?: string;
  taxIdentificationNumber?: string;
  taxConfigurationReviewed?: boolean;
}) {
  await dbConnect();
  const countryCode = input.countryCode.trim().toUpperCase();
  const company = await Company.findById(input.companyId);
  if (!company) {
    throw new BillingError(
      404,
      "COMPANY_NOT_FOUND",
      "Company not found.",
    );
  }
  const assignedRegion = countryToBillingRegion(countryCode);
  const assignedCurrency = defaultCurrencyForRegion(assignedRegion);
  const [existingProfile, subscription, pendingPayments] = await Promise.all([
    CompanyBillingProfile.findOne({ companyId: input.companyId }),
    Subscription.findOne({ companyId: input.companyId }),
    Payment.find({
      companyId: input.companyId,
      status: { $in: ["PENDING", "TEST_PENDING"] },
    }).select("_id provider status"),
  ]);
  const countryChanged = company.countryCode !== countryCode;
  const assignmentChanged =
    countryChanged ||
    Boolean(
      existingProfile &&
        (existingProfile.assignedRegion !== assignedRegion ||
          existingProfile.assignedCurrency !== assignedCurrency),
    ) ||
    Boolean(
      subscription &&
        (subscription.assignedRegion !== assignedRegion ||
          subscription.currency !== assignedCurrency),
    );
  const paidRelationshipRequiresMigration =
    subscription &&
    subscription.billingPeriod !== "TRIAL" &&
    (subscriptionHasAccess(subscription) ||
      Boolean(subscription.providerSubscriptionId) ||
      [
        "PAST_DUE",
        "PAYMENT_FAILED",
        "GRACE_PERIOD",
        "SUSPENDED",
      ].includes(subscription.status));
  if (
    assignmentChanged &&
    paidRelationshipRequiresMigration
  ) {
    throw new BillingError(
      409,
      "BILLING_COUNTRY_MIGRATION_REQUIRED",
      "End or migrate the paid subscription before changing its billing country or market.",
    );
  }
  const livePendingPayment = pendingPayments.some(
    (payment) =>
      payment.provider !== "TEST" || payment.status !== "TEST_PENDING",
  );
  if (assignmentChanged && livePendingPayment) {
    throw new BillingError(
      409,
      "BILLING_COUNTRY_CHECKOUT_PENDING",
      "Complete or cancel the live checkout before changing the billing country.",
    );
  }
  const testPendingIds = assignmentChanged
    ? pendingPayments
        .filter(
          (payment) =>
            payment.provider === "TEST" &&
            payment.status === "TEST_PENDING",
        )
        .map((payment) => payment._id)
    : [];
  if (testPendingIds.length > 0) {
    await Payment.updateMany(
      { _id: { $in: testPendingIds } },
      {
        $set: {
          status: "CANCELLED",
          "metadata.cancelReason":
            "Billing country changed before test checkout completion.",
        },
      },
    );
  }
  const profile = await CompanyBillingProfile.findOneAndUpdate(
    { companyId: input.companyId },
    {
      $set: {
        assignedRegion,
        assignedCurrency,
        regionOverridden: false,
        ...(input.billingAddress !== undefined
          ? { billingAddress: input.billingAddress }
          : {}),
        ...(input.taxIdentificationNumber !== undefined
          ? { taxIdentificationNumber: input.taxIdentificationNumber }
          : {}),
        ...(input.taxConfigurationReviewed !== undefined
          ? {
              taxConfigurationReviewed:
                input.taxConfigurationReviewed,
            }
          : assignmentChanged
            ? { taxConfigurationReviewed: false }
            : {}),
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
  company.countryCode = countryCode;
  await company.save();
  if (subscription?.billingPeriod === "TRIAL") {
    subscription.currency = assignedCurrency;
    subscription.assignedRegion = assignedRegion;
    await subscription.save();
  }
  await BillingEvent.create({
    companyId: input.companyId,
    type: "BILLING_COUNTRY_ASSIGNED",
    metadata: {
      actorId: input.actorId,
      countryCode,
      region: assignedRegion,
      currency: assignedCurrency,
      cancelledTestCheckouts: testPendingIds.length,
    },
  });
  return profile;
}

export async function getCompanyBillingCatalog(companyId: string) {
  await ensureBillingCatalog();
  const { company, profile } = await companyContext(companyId);
  const launchMarket = getLaunchMarket(company.countryCode);
  const [plans, prices] = await Promise.all([
    Plan.find({ active: true }).sort({ sortOrder: 1 }).lean(),
    PlanPrice.find({
      region: profile.assignedRegion,
      currency: profile.assignedCurrency,
      active: true,
    }).lean(),
  ]);
  const priceByPlan = new Map(
    prices.map((price) => [identifier(price.planId), price]),
  );
  return {
    company: {
      id: identifier(company._id),
      name: company.name,
      country: company.countryCode,
      countryName:
        getCountryName(company.countryCode) ?? company.countryCode,
      billingRegion: profile.assignedRegion,
      billingCurrency: profile.assignedCurrency,
      paidPlansAvailable: Boolean(launchMarket),
      billingAddress: profile.billingAddress,
    },
    plans: (plans as unknown as AnyDocument[]).map((item) => ({
      ...publicPlan(item),
      price: priceByPlan.get(identifier(item._id)),
    })),
    testMode: process.env.BILLING_TEST_MODE !== "false",
    taxNotice:
      "Tax-ready records are provided, but tax compliance is not claimed until local configuration is reviewed.",
  };
}

export async function getBillingSummary(companyId: string) {
  await ensureBillingCatalog();
  const { company, profile } = await companyContext(companyId);
  const launchMarket = getLaunchMarket(company.countryCode);
  const { subscription, plan } = await subscriptionWithPlan(companyId);
  const usage = await getOrCreateCurrentUsage(subscription, plan);
  const baseAddOnEntitlement = addOnEligibility(subscription, plan);
  const addOnEntitlement = !launchMarket
    ? {
        allowed: false,
        code: "MARKET_NOT_LAUNCHED",
        message:
          "Add-ons are currently available only in India, Canada, and the United States.",
      }
    : subscription.currency !== profile.assignedCurrency
      ? {
          allowed: false,
          code: "BILLING_CURRENCY_MISMATCH",
          message:
            "Resolve the billing-currency assignment before purchasing add-ons.",
        }
      : baseAddOnEntitlement;
  const addOnPurchasesAvailable = addOnEntitlement.allowed;
  const previewAllAddOnPacks =
    baseAddOnEntitlement.code === "ADD_ON_PLAN_INELIGIBLE";
  const [
    plans,
    prices,
    invoices,
    invoiceItems,
    payments,
    addOnPacks,
    purchasedAddOns,
    changes,
  ] = await Promise.all([
    Plan.find({ active: true }).sort({ sortOrder: 1 }).lean(),
    PlanPrice.find({
      region: profile.assignedRegion,
      currency: profile.assignedCurrency,
      active: true,
    }).lean(),
    Invoice.find({ companyId }).sort({ createdAt: -1 }).limit(50).lean(),
    InvoiceItem.find({ companyId }).sort({ createdAt: 1 }).lean(),
    Payment.find({
      companyId,
      purpose: { $in: ["SUBSCRIPTION", "UPGRADE", "ADD_ON", "OVERAGE"] },
    })
      .select("-metadata")
      .sort({ createdAt: -1 })
      .limit(25)
      .lean(),
    launchMarket
      ? AddOnPack.find({
          active: true,
          currency: profile.assignedCurrency,
          ...(previewAllAddOnPacks
            ? {}
            : {
                $or: [
                  { eligiblePlanIds: { $size: 0 } },
                  { eligiblePlanIds: plan._id },
                ],
              }),
        })
          .sort({ requests: 1 })
          .lean()
      : Promise.resolve([]),
    PurchasedAddOn.find({ companyId })
      .sort({ purchasedAt: -1 })
      .limit(25)
      .lean(),
    SubscriptionChange.find({ companyId })
      .sort({ createdAt: -1 })
      .limit(25)
      .lean(),
  ]);
  const itemsByInvoice = new Map<string, AnyDocument[]>();
  for (const item of invoiceItems) {
    const key = identifier(item.invoiceId);
    itemsByInvoice.set(key, [...(itemsByInvoice.get(key) ?? []), item]);
  }
  const priceByPlan = new Map(
    prices.map((price) => [identifier(price.planId), price]),
  );
  const limits = {
    monthlyRequests: effectiveLimit(subscription, plan, "monthlyRequests"),
    companyAdmins: effectiveLimit(subscription, plan, "companyAdmins"),
    dispatchUsers: effectiveLimit(subscription, plan, "dispatchUsers"),
    branches: effectiveLimit(subscription, plan, "branches"),
    retentionDays: Number(plan.limits.retentionDays),
  };
  return {
    company: {
      id: identifier(company._id),
      name: company.name,
      country: company.countryCode,
      countryName:
        getCountryName(company.countryCode) ?? company.countryCode,
      billingRegion: profile.assignedRegion,
      billingCurrency: profile.assignedCurrency,
      paidPlansAvailable: Boolean(launchMarket),
      billingAddress: profile.billingAddress,
      taxIdentificationNumber: maskedSensitiveIdentifier(
        profile.taxIdentificationNumber,
      ),
    },
    subscription: subscription.toObject(),
    plan: publicPlan(plan),
    limits,
    usage: {
      ...usage.toObject(),
      remaining: getRemainingRequestsFromUsage(usage),
      percentage: usagePercentage(usage),
      warningThreshold: usageWarningThreshold(usagePercentage(usage)),
    },
    plans: (plans as unknown as AnyDocument[]).map((item) => ({
      ...publicPlan(item),
      price: priceByPlan.get(identifier(item._id)),
    })),
    invoices: (invoices as unknown as AnyDocument[]).map((invoice) => ({
      ...invoice,
      taxIdentificationNumber: maskedSensitiveIdentifier(
        invoice.taxIdentificationNumber,
      ),
      items: itemsByInvoice.get(identifier(invoice._id)) ?? [],
    })),
    payments,
    addOnPacks,
    addOnPurchasesAvailable,
    addOnEntitlement,
    purchasedAddOns: (purchasedAddOns as unknown as AnyDocument[]).map(
      (item) => ({
        ...item,
        usable:
          addOnEntitlement.allowed &&
          item.status === "ACTIVE" &&
          new Date(item.expiresAt).getTime() > Date.now(),
      }),
    ),
    changes,
    subscriptionActivated: true,
    testMode: process.env.BILLING_TEST_MODE !== "false",
    taxNotice:
      "Tax-ready records are provided, but tax compliance is not claimed until local configuration is reviewed.",
  };
}

function storedInvoiceStatus(invoice: AnyDocument): InvoiceStatus {
  const value = String(invoice.status ?? invoice.paymentStatus ?? "DRAFT");
  if (["DRAFT", "ISSUED", "PAID", "OVERDUE", "VOID"].includes(value)) {
    return value as InvoiceStatus;
  }
  if (value === "OPEN") return "ISSUED";
  if (value === "FAILED") return "OVERDUE";
  if (value === "REFUNDED") return "VOID";
  return "DRAFT";
}

function publicInvoiceRecord(
  invoice: AnyDocument,
  items: AnyDocument[] = [],
): AnyDocument & { status: InvoiceStatus; items: AnyDocument[] } {
  let status = storedInvoiceStatus(invoice);
  if (
    status === "ISSUED" &&
    invoice.dueDate &&
    new Date(invoice.dueDate).getTime() < Date.now()
  ) {
    status = "OVERDUE";
  }
  const taxAmount = Number(invoice.taxAmount ?? invoice.tax ?? 0);
  const subtotal = Number(
    invoice.subtotal ??
      Number(invoice.baseAmount ?? 0) - Number(invoice.discount ?? 0) +
        Number(invoice.overageCharges ?? 0) +
        Number(invoice.addOnCharges ?? 0),
  );
  return {
    ...invoice,
    status,
    billingCompanyName: invoice.billingCompanyName ?? invoice.companyName,
    billingEmail: invoice.billingEmail ?? "",
    countryCode: invoice.countryCode ?? "",
    issueDate: invoice.issueDate ?? invoice.createdAt,
    dueDate: invoice.dueDate ?? invoice.billingPeriodEnd,
    subtotal,
    taxAmount,
    taxIdentificationNumber: maskedSensitiveIdentifier(
      invoice.taxIdentificationNumber,
    ),
    items,
  };
}

export async function listInvoicesForCompany(companyId: string) {
  await dbConnect();
  const invoices = await Invoice.find({ companyId })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  return (invoices as unknown as AnyDocument[]).map((invoice) =>
    publicInvoiceRecord(invoice),
  );
}

export async function listInvoicesForAdmin() {
  await dbConnect();
  const invoices = (await Invoice.find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as unknown as AnyDocument[];
  const items = (await InvoiceItem.find({
    invoiceId: { $in: invoices.map((invoice) => invoice._id) },
  })
    .sort({ createdAt: 1 })
    .lean()) as unknown as AnyDocument[];
  const itemsByInvoice = new Map<string, AnyDocument[]>();
  for (const item of items) {
    const key = identifier(item.invoiceId);
    itemsByInvoice.set(key, [...(itemsByInvoice.get(key) ?? []), item]);
  }
  return invoices.map((invoice) =>
    publicInvoiceRecord(
      invoice,
      itemsByInvoice.get(identifier(invoice._id)) ?? [],
    ),
  );
}

export async function getInvoiceForCompany(
  invoiceId: string,
  companyId: string,
  admin = false,
) {
  await dbConnect();
  const invoice = (await Invoice.findOne(
    admin ? { _id: invoiceId } : { _id: invoiceId, companyId },
  ).lean()) as AnyDocument | null;
  if (!invoice) {
    throw new BillingError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
  }
  const items = (await InvoiceItem.find({
    invoiceId: invoice._id,
    companyId: invoice.companyId,
  })
    .sort({ createdAt: 1 })
    .lean()) as unknown as AnyDocument[];
  return publicInvoiceRecord(invoice, items);
}

export async function createManualInvoice(
  input: InvoiceDraftInput & { createdById: string },
) {
  const database = await dbConnect();
  await Promise.all([Invoice.init(), InvoiceSequence.init()]);
  const company = await Company.findById(input.companyId)
    .select("name billingEmail countryCode")
    .lean();
  if (!company) {
    throw new BillingError(404, "COMPANY_NOT_FOUND", "Company not found.");
  }
  const totals = calculateInvoiceTotals(input.lineItems, input.taxAmount);
  const transaction = await database.startSession();
  let invoiceId = "";
  try {
    await transaction.withTransaction(async () => {
      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber: await nextInvoiceNumber(transaction),
            companyId: company._id,
            companyName: input.billingCompanyName,
            billingCompanyName: input.billingCompanyName,
            billingEmail: input.billingEmail,
            countryCode: input.countryCode,
            planName: "Manual invoice",
            billingPeriodStart: input.issueDate,
            billingPeriodEnd: input.dueDate,
            issueDate: input.issueDate,
            dueDate: input.dueDate,
            baseAmount: totals.subtotal,
            discount: 0,
            overageCharges: 0,
            addOnCharges: 0,
            tax: totals.taxAmount,
            subtotal: totals.subtotal,
            taxAmount: totals.taxAmount,
            total: totals.total,
            currency: input.currency,
            status: "DRAFT",
            paymentStatus: "DRAFT",
            paymentMethod: input.paymentMethod,
            paymentInstructions: input.paymentInstructions,
            paymentReference: input.paymentReference,
            notes: input.notes,
            createdById: input.createdById,
            taxConfigurationReviewed: false,
            isTest: false,
          },
        ],
        { session: transaction },
      );
      invoiceId = identifier(invoice._id);
      await InvoiceItem.insertMany(
        input.lineItems.map((item) => ({
          invoiceId: invoice._id,
          companyId: company._id,
          type: "MANUAL",
          description: item.description,
          quantity: item.quantity,
          unitAmount: item.unitAmount,
          amount: Math.round(item.quantity * item.unitAmount * 100) / 100,
        })),
        { session: transaction },
      );
    });
  } finally {
    await transaction.endSession();
  }
  return getInvoiceForCompany(invoiceId, "", true);
}

export async function editDraftInvoice(
  invoiceId: string,
  input: InvoiceDraftEditInput,
) {
  const database = await dbConnect();
  const totals = calculateInvoiceTotals(input.lineItems, input.taxAmount);
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const invoice = await Invoice.findOne({
        _id: invoiceId,
        status: "DRAFT",
      }).session(transaction);
      if (!invoice) {
        throw new BillingError(
          409,
          "INVOICE_NOT_EDITABLE",
          "Only draft invoices can be edited.",
        );
      }
      Object.assign(invoice, {
        companyName: input.billingCompanyName,
        billingCompanyName: input.billingCompanyName,
        billingEmail: input.billingEmail,
        countryCode: input.countryCode,
        currency: input.currency,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        billingPeriodStart: input.issueDate,
        billingPeriodEnd: input.dueDate,
        baseAmount: totals.subtotal,
        tax: totals.taxAmount,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        total: totals.total,
        paymentMethod: input.paymentMethod,
        paymentInstructions: input.paymentInstructions,
        paymentReference: input.paymentReference,
        notes: input.notes,
      });
      await invoice.save({ session: transaction });
      await InvoiceItem.deleteMany({ invoiceId: invoice._id }).session(
        transaction,
      );
      await InvoiceItem.insertMany(
        input.lineItems.map((item) => ({
          invoiceId: invoice._id,
          companyId: invoice.companyId,
          type: "MANUAL",
          description: item.description,
          quantity: item.quantity,
          unitAmount: item.unitAmount,
          amount: Math.round(item.quantity * item.unitAmount * 100) / 100,
        })),
        { session: transaction },
      );
    });
  } finally {
    await transaction.endSession();
  }
  return getInvoiceForCompany(invoiceId, "", true);
}

export async function transitionInvoiceStatus(input: {
  invoiceId: string;
  nextStatus: "ISSUED" | "PAID" | "VOID";
  paymentReference?: string;
}) {
  await dbConnect();
  const invoice = await Invoice.findById(input.invoiceId);
  if (!invoice) {
    throw new BillingError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
  }
  const currentStatus = storedInvoiceStatus(invoice);
  if (!canTransitionInvoiceStatus(currentStatus, input.nextStatus)) {
    throw new BillingError(
      409,
      "INVALID_INVOICE_TRANSITION",
      `${currentStatus} invoices cannot become ${input.nextStatus}.`,
    );
  }
  const now = new Date();
  invoice.status = input.nextStatus;
  if (input.nextStatus === "ISSUED") {
    invoice.paymentStatus = "OPEN";
    invoice.issuedAt = now;
    invoice.issueDate ??= now;
  }
  if (input.nextStatus === "PAID") {
    invoice.paymentStatus = "PAID";
    invoice.paidAt = now;
    invoice.paymentDate = now;
    if (input.paymentReference) {
      invoice.paymentReference = input.paymentReference;
    }
  }
  if (input.nextStatus === "VOID") {
    invoice.paymentStatus = "VOID";
    invoice.voidedAt = now;
  }
  await invoice.save();
  return getInvoiceForCompany(input.invoiceId, "", true);
}

export async function setInvoicePaymentReference(
  invoiceId: string,
  paymentReference: string,
) {
  await dbConnect();
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) {
    throw new BillingError(404, "INVOICE_NOT_FOUND", "Invoice not found.");
  }
  if (storedInvoiceStatus(invoice) === "VOID") {
    throw new BillingError(
      409,
      "VOID_INVOICE_IMMUTABLE",
      "Void invoices cannot be changed.",
    );
  }
  invoice.paymentReference = paymentReference;
  await invoice.save();
  return getInvoiceForCompany(invoiceId, "", true);
}

export async function getAdminBillingCatalog() {
  await ensureBillingCatalog();
  const [plans, prices, coupons, addOnPacks, companies, purchasedAddOns] =
    await Promise.all([
      Plan.find({}).sort({ sortOrder: 1 }).lean(),
      PlanPrice.find({ active: true })
        .sort({ region: 1, currency: 1 })
        .lean(),
      Coupon.find({}).sort({ createdAt: -1 }).lean(),
      AddOnPack.find({}).sort({ currency: 1, requests: 1 }).lean(),
      Company.find({ isTest: { $ne: true } })
        .select("name countryCode billingEmail status")
        .sort({ name: 1 })
        .limit(500)
        .lean(),
      PurchasedAddOn.find({})
        .sort({ purchasedAt: -1 })
        .limit(100)
        .lean(),
    ]);
  const profiles = await CompanyBillingProfile.find({
    companyId: { $in: companies.map((company) => company._id) },
  }).lean();
  const profileByCompany = new Map(
    profiles.map((profile) => [identifier(profile.companyId), profile]),
  );
  return {
    plans: (plans as unknown as AnyDocument[]).map(publicPlan),
    prices,
    coupons,
    addOnPacks,
    companies: companies.map((company) => ({
      ...company,
      countryName:
        getCountryName(company.countryCode) ?? company.countryCode,
      billingRegion:
        profileByCompany.get(identifier(company._id))?.assignedRegion ??
        countryToBillingRegion(company.countryCode),
      billingCurrency:
        profileByCompany.get(identifier(company._id))?.assignedCurrency ??
        defaultCurrencyForRegion(
          countryToBillingRegion(company.countryCode),
        ),
    })),
    purchasedAddOns,
  };
}

export async function getAdminBillingMetrics(filters: {
  planId?: string;
  country?: string;
  currency?: string;
  status?: string;
  from?: Date;
  to?: Date;
}) {
  await ensureBillingCatalog();
  const subscriptionFilter: AnyDocument = {};
  if (filters.planId) subscriptionFilter.planId = filters.planId;
  if (filters.currency) subscriptionFilter.currency = filters.currency;
  if (filters.status) subscriptionFilter.status = filters.status;
  if (filters.from || filters.to) {
    subscriptionFilter.createdAt = {};
    if (filters.from) subscriptionFilter.createdAt.$gte = filters.from;
    if (filters.to) subscriptionFilter.createdAt.$lte = filters.to;
  }
  const billingCompanies = await Company.find({
    isTest: { $ne: true },
    ...(filters.country
      ? { countryCode: filters.country.toUpperCase() }
      : {}),
  })
    .select("_id")
    .lean();
  subscriptionFilter.companyId = {
    $in: billingCompanies.map((company) => company._id),
  };

  const subscriptions = await Subscription.find(subscriptionFilter).lean();
  const companyIds = subscriptions.map(
    (subscription) => subscription.companyId,
  );
  const paymentFilter: AnyDocument = {
    companyId: { $in: companyIds },
    status: "COMPLETED",
  };
  if (filters.currency) paymentFilter.currency = filters.currency;
  if (filters.from || filters.to) {
    paymentFilter.createdAt = {};
    if (filters.from) paymentFilter.createdAt.$gte = filters.from;
    if (filters.to) paymentFilter.createdAt.$lte = filters.to;
  }

  const now = new Date();
  const [
    plans,
    companies,
    usages,
    payments,
    upcomingRenewals,
    expiringTrials,
  ] = await Promise.all([
    Plan.find({}).lean(),
    Company.find({ _id: { $in: companyIds } })
      .select("name countryCode")
      .lean(),
    SubscriptionUsage.find({ companyId: { $in: companyIds } }).lean(),
    Payment.find(paymentFilter).lean(),
    Subscription.countDocuments({
      ...subscriptionFilter,
      renewalDate: { $gte: now, $lte: addDays(now, 30) },
    }),
    Subscription.countDocuments({
      ...subscriptionFilter,
      status: "TRIALING",
      trialEnd: { $gte: now, $lte: addDays(now, 3) },
    }),
  ]);
  const typedPlans = plans as unknown as AnyDocument[];
  const typedCompanies = companies as unknown as AnyDocument[];
  const typedSubscriptions = subscriptions as unknown as AnyDocument[];
  const typedPayments = payments as unknown as AnyDocument[];
  const typedUsages = usages as unknown as AnyDocument[];
  const planById = new Map(
    typedPlans.map((plan) => [identifier(plan._id), plan]),
  );
  const companyById = new Map(
    typedCompanies.map((company) => [identifier(company._id), company]),
  );
  const activeStatuses = ["ACTIVE", "MANUALLY_ACTIVATED"];
  const active = typedSubscriptions.filter((subscription) =>
    activeStatuses.includes(subscription.status),
  );

  const mrrByCurrency = new Map<string, number>();
  for (const subscription of active) {
    const value =
      subscription.billingPeriod === "ANNUAL"
        ? Number(subscription.finalPayableAmount) / 12
        : Number(subscription.finalPayableAmount);
    const currency = String(subscription.currency ?? "UNKNOWN");
    mrrByCurrency.set(currency, (mrrByCurrency.get(currency) ?? 0) + value);
  }
  const mrr = [...mrrByCurrency.values()].reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const trialCount = typedSubscriptions.filter(
    (subscription) => subscription.status === "TRIALING",
  ).length;
  const cancelled = typedSubscriptions.filter((subscription) =>
    ["CANCELLED", "EXPIRED"].includes(subscription.status),
  ).length;
  const paidCompanyIds = new Set(
    typedPayments.map((payment) => identifier(payment.companyId)),
  );
  const convertedTrials = typedSubscriptions.filter((subscription) =>
    paidCompanyIds.has(identifier(subscription.companyId)),
  ).length;
  const revenueByPlan = new Map<string, number>();
  const revenueByCountry = new Map<string, number>();
  const revenueByCurrency = new Map<string, number>();
  for (const payment of typedPayments) {
    const subscription = typedSubscriptions.find(
      (item) =>
        identifier(item._id) === identifier(payment.subscriptionId),
    );
    const planName = subscription
      ? (planById.get(identifier(subscription.planId))?.name ?? "Unknown")
      : "Unknown";
    const company = companyById.get(identifier(payment.companyId));
    revenueByPlan.set(
      planName,
      (revenueByPlan.get(planName) ?? 0) + Number(payment.amount ?? 0),
    );
    const country = company?.countryCode ?? "Unknown";
    revenueByCountry.set(
      country,
      (revenueByCountry.get(country) ?? 0) +
        Number(payment.amount ?? 0),
    );
    const currency = payment.currency ?? "Unknown";
    revenueByCurrency.set(
      currency,
      (revenueByCurrency.get(currency) ?? 0) +
        Number(payment.amount ?? 0),
    );
  }

  const pastDue = typedSubscriptions.filter((subscription) =>
    ["PAYMENT_FAILED", "PAST_DUE", "GRACE_PERIOD"].includes(
      subscription.status,
    ),
  ).length;
  return {
    reportingCurrency:
      filters.currency ??
      (mrrByCurrency.size === 1 ? [...mrrByCurrency.keys()][0] : "MIXED"),
    mixedCurrencyWarning:
      !filters.currency && mrrByCurrency.size > 1
        ? "Recurring revenue spans multiple currencies; use the currency filter for a monetary total."
        : null,
    metrics: {
      monthlyRecurringRevenue: mrr,
      annualRecurringRevenue: mrr * 12,
      activeSubscriptions: active.length,
      trialCompanies: trialCount,
      trialToPaidConversion:
        trialCount + convertedTrials > 0
          ? convertedTrials / (trialCount + convertedTrials)
          : 0,
      cancelledSubscriptions: cancelled,
      failedPayments: pastDue,
      requestsConsumed: typedUsages.reduce(
        (sum, usage) => sum + Number(usage.requestsUsed ?? 0),
        0,
      ),
      overageRevenue: typedPayments
        .filter((payment) => payment.purpose === "OVERAGE")
        .reduce(
          (sum, payment) => sum + Number(payment.amount ?? 0),
          0,
        ),
      addOnRevenue: typedPayments
        .filter((payment) => payment.purpose === "ADD_ON")
        .reduce(
          (sum, payment) => sum + Number(payment.amount ?? 0),
          0,
        ),
      upcomingRenewals,
      expiringTrials,
      pastDueAccounts: pastDue,
      churnRate:
        active.length + cancelled > 0
          ? cancelled / (active.length + cancelled)
          : 0,
    },
    recurringRevenueByCurrency: [...mrrByCurrency].map(
      ([label, amount]) => ({ label, amount }),
    ),
    revenueByPlan: [...revenueByPlan].map(([label, amount]) => ({
      label,
      amount,
    })),
    revenueByCountry: [...revenueByCountry].map(([label, amount]) => ({
      label,
      amount,
    })),
    revenueByCurrency: [...revenueByCurrency].map(([label, amount]) => ({
      label,
      amount,
    })),
    subscriptions: typedSubscriptions.map((subscription) => ({
      ...subscription,
      planName:
        planById.get(identifier(subscription.planId))?.name ?? "Unknown",
      companyName:
        companyById.get(identifier(subscription.companyId))?.name ??
        "Unknown",
      country:
        companyById.get(identifier(subscription.companyId))?.countryCode ??
        "Unknown",
    })),
    plans: typedPlans.map(publicPlan),
  };
}

export async function updatePlanConfiguration(input: {
  planId: string;
  changes: {
    name?: string;
    description?: string;
    active?: boolean;
    trialDays?: number;
    limits?: Record<string, number | null>;
    featureFlags?: Record<string, boolean>;
    overage?: {
      enabled?: boolean;
      behavior?: "HARD_LIMIT" | "SOFT_LIMIT";
      requiresApproval?: boolean;
      rates?: Record<string, number>;
    };
  };
  prices?: Array<{
    priceId: string;
    monthlyAmount: number;
    annualAmount: number;
    taxInclusive: boolean;
    stripeMonthlyPriceId?: string;
    stripeAnnualPriceId?: string;
    razorpayMonthlyPlanId?: string;
    razorpayAnnualPlanId?: string;
  }>;
}) {
  await dbConnect();
  const current = await Plan.findById(input.planId);
  if (!current) {
    throw new BillingError(404, "PLAN_NOT_FOUND", "Plan not found.");
  }
  const before = publicPlan(current);
  const set: Record<string, unknown> = {};
  for (const key of [
    "name",
    "description",
    "active",
    "trialDays",
  ] as const) {
    if (input.changes[key] !== undefined) {
      set[key] = input.changes[key];
    }
  }
  if (input.changes.limits) {
    for (const [key, value] of Object.entries(input.changes.limits)) {
      set[`limits.${key}`] = value;
    }
  }
  if (input.changes.featureFlags) {
    for (const [key, value] of Object.entries(
      input.changes.featureFlags,
    )) {
      set[`featureFlags.${key}`] = value;
    }
  }
  if (input.changes.overage) {
    for (const [key, value] of Object.entries(input.changes.overage)) {
      if (key === "rates" && value) {
        for (const [currency, rate] of Object.entries(value)) {
          set[`overage.rates.${currency}`] = rate;
        }
      } else {
        set[`overage.${key}`] = value;
      }
    }
  }
  const plan = await Plan.findByIdAndUpdate(
    input.planId,
    { $set: set },
    { new: true, runValidators: true },
  );
  for (const price of input.prices ?? []) {
    const currentPrice = await PlanPrice.findOne({
      _id: price.priceId,
      planId: input.planId,
    });
    if (!currentPrice) {
      throw new BillingError(
        404,
        "PLAN_PRICE_NOT_FOUND",
        "Regional plan price not found.",
      );
    }
    const monthlyAmountChanged =
      Number(currentPrice.monthlyAmount) !== price.monthlyAmount;
    const annualAmountChanged =
      Number(currentPrice.annualAmount) !== price.annualAmount;
    const providerSet: Record<string, string> = {};
    const providerUnset: Record<string, string> = {};
    const reconcileProviderId = (
      field: string,
      submitted: string | undefined,
      currentValue: unknown,
      amountChanged: boolean,
    ) => {
      const nextValue = submitted?.trim() ?? "";
      const previousValue = String(currentValue ?? "").trim();
      if (!nextValue || (amountChanged && nextValue === previousValue)) {
        providerUnset[field] = "";
      } else {
        providerSet[field] = nextValue;
      }
    };
    reconcileProviderId(
      "stripePriceIds.monthly",
      price.stripeMonthlyPriceId,
      currentPrice.stripePriceIds?.monthly,
      monthlyAmountChanged,
    );
    reconcileProviderId(
      "stripePriceIds.annual",
      price.stripeAnnualPriceId,
      currentPrice.stripePriceIds?.annual,
      annualAmountChanged,
    );
    reconcileProviderId(
      "razorpayPlanIds.monthly",
      price.razorpayMonthlyPlanId,
      currentPrice.razorpayPlanIds?.monthly,
      monthlyAmountChanged,
    );
    reconcileProviderId(
      "razorpayPlanIds.annual",
      price.razorpayAnnualPlanId,
      currentPrice.razorpayPlanIds?.annual,
      annualAmountChanged,
    );
    await PlanPrice.updateOne(
      { _id: price.priceId, planId: input.planId },
      {
        $set: {
          monthlyAmount: price.monthlyAmount,
          annualAmount: price.annualAmount,
          taxInclusive: price.taxInclusive,
          ...providerSet,
        },
        ...(Object.keys(providerUnset).length > 0
          ? { $unset: providerUnset }
          : {}),
      },
      { runValidators: true },
    );
  }
  return { before, after: publicPlan(plan!) };
}

export async function applyScheduledChanges(now = new Date()) {
  await dbConnect();
  const subscriptions = await Subscription.find({
    pendingPlanId: { $exists: true },
    pendingPlanEffectiveAt: { $lte: now },
  });
  let applied = 0;
  let blocked = 0;
  for (const subscription of subscriptions) {
    const plan = await Plan.findById(subscription.pendingPlanId);
    if (!plan) continue;
    const [admins, dispatchUsers, branches] = await Promise.all([
      User.countDocuments({
        companyId: subscription.companyId,
        role: "COMPANY_ADMIN",
        status: "ACTIVE",
      }),
      User.countDocuments({
        companyId: subscription.companyId,
        role: "DISPATCH",
        status: "ACTIVE",
      }),
      Branch.countDocuments({
        companyId: subscription.companyId,
        active: true,
      }),
    ]);
    const blockers = downgradeCapacityBlockers({
      current: { companyAdmins: admins, dispatchUsers, branches },
      next: {
        companyAdmins: plan.limits.companyAdmins,
        dispatchUsers: plan.limits.dispatchUsers,
        branches: plan.limits.branches,
      },
    });
    if (blockers.length > 0) {
      await SubscriptionChange.updateOne(
        {
          subscriptionId: subscription._id,
          type: "DOWNGRADE",
          status: "PENDING",
        },
        {
          $set: {
            status: "FAILED",
            reason: `Capacity limits still exceeded: ${blockers.join(", ")}`,
          },
        },
      );
      subscription.pendingPlanId = undefined;
      subscription.pendingPlanEffectiveAt = undefined;
      await subscription.save();
      blocked += 1;
      continue;
    }
    subscription.planId = plan._id;
    subscription.pendingPlanId = undefined;
    subscription.pendingPlanEffectiveAt = undefined;
    await subscription.save();
    await Company.updateOne(
      { _id: subscription.companyId },
      { $set: { dataRetentionDays: plan.limits.retentionDays } },
    );
    await SubscriptionChange.updateOne(
      {
        subscriptionId: subscription._id,
        type: "DOWNGRADE",
        status: "PENDING",
      },
      { $set: { status: "APPLIED" } },
    );
    applied += 1;
  }
  return { applied, blocked };
}

export async function runBillingMaintenance(now = new Date()) {
  await dbConnect();
  const downgradeChanges = await applyScheduledChanges(now);
  const [expiringTrials, endingGracePeriods, lifecycleCandidates] =
    await Promise.all([
      Subscription.find({
        status: "TRIALING",
        trialEnd: { $gt: now, $lte: addDays(now, 3) },
      }),
      Subscription.find({
        status: { $in: ["PAST_DUE", "PAYMENT_FAILED", "GRACE_PERIOD"] },
        gracePeriodEnd: { $gt: now, $lte: addDays(now, 1) },
      }),
      Subscription.find({
        $or: [
          { status: "TRIALING", trialEnd: { $lte: now } },
          {
            status: {
              $in: ["PAST_DUE", "PAYMENT_FAILED", "GRACE_PERIOD"],
            },
            gracePeriodEnd: { $lte: now },
          },
          {
            status: "CANCELLED",
            currentPeriodEnd: { $lte: now },
          },
        ],
      }),
    ]);
  let reminders = 0;
  for (const subscription of expiringTrials) {
    if (
      !(await BillingEvent.exists({
        subscriptionId: subscription._id,
        type: "TRIAL_ENDING_3_DAYS",
      }))
    ) {
      await notifyCompany(
        identifier(subscription.companyId),
        "TRIAL_ENDING_3_DAYS",
        "Your trial ends in three days",
        "Upgrade now to avoid an interruption in new location-request creation.",
        identifier(subscription._id),
      );
      reminders += 1;
    }
  }
  for (const subscription of endingGracePeriods) {
    if (
      !(await BillingEvent.exists({
        subscriptionId: subscription._id,
        type: "GRACE_PERIOD_ENDING",
      }))
    ) {
      await notifyCompany(
        identifier(subscription.companyId),
        "GRACE_PERIOD_ENDING",
        "Your billing grace period is ending",
        `Resolve payment before ${new Date(subscription.gracePeriodEnd).toLocaleDateString()} to avoid request restrictions.`,
        identifier(subscription._id),
      );
      reminders += 1;
    }
  }
  for (const subscription of lifecycleCandidates) {
    await synchronizeSubscriptionState(subscription, now);
  }
  const expiredAddOns = await PurchasedAddOn.updateMany(
    { status: "ACTIVE", expiresAt: { $lte: now } },
    { $set: { status: "EXPIRED" } },
  );
  return {
    appliedDowngrades: downgradeChanges.applied,
    blockedDowngrades: downgradeChanges.blocked,
    reminders,
    expiredAddOns: expiredAddOns.modifiedCount,
  };
}
