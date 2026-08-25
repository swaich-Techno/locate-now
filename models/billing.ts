/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose, { type Model, type Schema as MongooseSchema } from "mongoose";

const { Schema, model, models } = mongoose;

const objectId = Schema.Types.ObjectId;
const timestamps = { timestamps: true, versionKey: false } as const;
type LooseModel = Model<any>;

function registered(
  name: string,
  schema: MongooseSchema,
  collection?: string,
): LooseModel {
  return (models[name] as LooseModel | undefined) ??
    model<any>(name, schema, collection);
}

export const BILLING_REGIONS = [
  "INDIA",
  "UNITED_STATES",
  "CANADA",
  "UNITED_KINGDOM",
  "EUROPE",
  "MIDDLE_EAST",
  "OTHER",
] as const;

export const BILLING_CURRENCIES = [
  "INR",
  "USD",
  "CAD",
  "GBP",
  "EUR",
  "AED",
] as const;

export const SUBSCRIPTION_STATUSES = [
  "PENDING_PAYMENT",
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "PAYMENT_FAILED",
  "GRACE_PERIOD",
  "SUSPENDED",
  "CANCELLED",
  "EXPIRED",
  "MANUALLY_ACTIVATED",
] as const;

export const FEATURE_KEYS = [
  "custom_branding",
  "webhooks",
  "csv_export",
  "api_access",
  "multiple_branches",
  "advanced_analytics",
  "telegram_notifications",
  "email_notifications",
  "sms_integration",
  "whatsapp_integration",
  "white_label",
  "custom_domain",
  "priority_support",
  "custom_retention",
  "basic_dashboard",
  "google_maps_links",
  "request_history",
  "custom_templates",
  "branch_reporting",
  "advanced_exports",
  "role_permissions",
  "activity_logs",
  "custom_fields",
  "bulk_requests",
  "crm_integration",
  "erp_integration",
  "dispatch_integration",
  "sso_ready",
] as const;

const planLimitsSchema = new Schema(
  {
    monthlyRequests: { type: Number, required: true, min: 0 },
    yearlyPooledRequests: { type: Number, min: 0 },
    companyAdmins: { type: Number, required: true, min: 1 },
    dispatchUsers: { type: Number, required: true, min: 0 },
    branches: { type: Number, required: true, min: 1 },
    retentionDays: { type: Number, required: true, min: 1, max: 3650 },
  },
  { _id: false },
);

const overageSchema = new Schema(
  {
    enabled: { type: Boolean, required: true, default: false },
    behavior: {
      type: String,
      enum: ["HARD_LIMIT", "SOFT_LIMIT"],
      required: true,
      default: "HARD_LIMIT",
    },
    rates: { type: Map, of: Number, default: {} },
    requiresApproval: { type: Boolean, required: true, default: true },
  },
  { _id: false },
);

const planSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 40,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, maxlength: 1000 },
    active: { type: Boolean, required: true, default: true },
    enterprise: { type: Boolean, required: true, default: false },
    trialDays: { type: Number, required: true, default: 0, min: 0, max: 365 },
    limits: { type: planLimitsSchema, required: true },
    languages: { type: [String], required: true, default: ["en", "es"] },
    featureFlags: { type: Map, of: Boolean, default: {} },
    overage: { type: overageSchema, required: true },
    sortOrder: { type: Number, required: true, default: 0 },
    internalNotes: { type: String, select: false, maxlength: 5000 },
  },
  timestamps,
);
planSchema.index({ code: 1 }, { unique: true });
planSchema.index({ active: 1, sortOrder: 1 });

const planPriceSchema = new Schema(
  {
    planId: { type: objectId, ref: "Plan", required: true },
    region: { type: String, enum: BILLING_REGIONS, required: true },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    monthlyAmount: { type: Number, required: true, min: 0 },
    annualAmount: { type: Number, required: true, min: 0 },
    taxInclusive: { type: Boolean, required: true, default: false },
    stripePriceIds: {
      monthly: { type: String, trim: true },
      annual: { type: String, trim: true },
    },
    razorpayPlanIds: {
      monthly: { type: String, trim: true },
      annual: { type: String, trim: true },
    },
    active: { type: Boolean, required: true, default: true },
  },
  timestamps,
);
planPriceSchema.index(
  { planId: 1, region: 1, currency: 1 },
  { unique: true },
);
planPriceSchema.index({ region: 1, active: 1 });

const companyBillingProfileSchema = new Schema(
  {
    companyId: {
      type: objectId,
      ref: "Company",
      required: true,
      unique: true,
    },
    assignedRegion: { type: String, enum: BILLING_REGIONS, required: true },
    assignedCurrency: {
      type: String,
      enum: BILLING_CURRENCIES,
      required: true,
    },
    regionOverridden: { type: Boolean, required: true, default: false },
    billingAddress: { type: String, trim: true, maxlength: 2000, default: "" },
    taxIdentificationNumber: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    taxConfigurationReviewed: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  timestamps,
);

const subscriptionSchema = new Schema(
  {
    companyId: {
      type: objectId,
      ref: "Company",
      required: true,
      unique: true,
    },
    planId: { type: objectId, ref: "Plan", required: true },
    billingPeriod: {
      type: String,
      enum: ["TRIAL", "MONTHLY", "ANNUAL", "MANUAL"],
      required: true,
    },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    basePrice: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, default: 0, min: 0 },
    tax: { type: Number, required: true, default: 0, min: 0 },
    finalPayableAmount: { type: Number, required: true, min: 0 },
    currentPeriodStart: { type: Date, required: true },
    currentPeriodEnd: { type: Date, required: true },
    trialStart: Date,
    trialEnd: Date,
    renewalDate: Date,
    cancellationDate: Date,
    cancelAtPeriodEnd: { type: Boolean, required: true, default: false },
    cancellationReason: { type: String, trim: true, maxlength: 1000 },
    gracePeriodEnd: Date,
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      required: true,
    },
    provider: {
      type: String,
      enum: ["STRIPE", "RAZORPAY", "TEST", "OFFLINE", "MANUAL"],
      required: true,
    },
    providerCustomerId: String,
    providerSubscriptionId: String,
    providerLifecycleEventId: { type: String, trim: true, maxlength: 300 },
    providerLifecycleEventType: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    providerLifecycleEventAt: Date,
    providerLifecycleVersion: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    providerPeriodStart: Date,
    providerPeriodEnd: Date,
    assignedRegion: { type: String, enum: BILLING_REGIONS, required: true },
    overageApproved: { type: Boolean, required: true, default: false },
    pendingPlanId: { type: objectId, ref: "Plan" },
    pendingPlanEffectiveAt: Date,
    manualOverrides: {
      requestLimit: Number,
      companyAdminLimit: Number,
      dispatchUserLimit: Number,
      branchLimit: Number,
      enabledFeatures: [String],
      expiryDate: Date,
      internalNotes: { type: String, select: false },
    },
    paymentStatus: { type: String, required: true, default: "NOT_REQUIRED" },
    couponId: { type: objectId, ref: "Coupon" },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  timestamps,
);
subscriptionSchema.index({ status: 1, renewalDate: 1 });
subscriptionSchema.index({ planId: 1, status: 1 });
subscriptionSchema.index({ provider: 1, providerSubscriptionId: 1 });
subscriptionSchema.index({
  provider: 1,
  providerSubscriptionId: 1,
  providerLifecycleEventAt: -1,
});

const subscriptionUsageSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: {
      type: objectId,
      ref: "Subscription",
      required: true,
    },
    billingCycleStart: { type: Date, required: true },
    billingCycleEnd: { type: Date, required: true },
    includedRequests: { type: Number, required: true, min: 0 },
    requestsUsed: { type: Number, required: true, default: 0, min: 0 },
    overageRequests: { type: Number, required: true, default: 0, min: 0 },
    addOnRequests: { type: Number, required: true, default: 0, min: 0 },
    addOnRequestsUsed: { type: Number, required: true, default: 0, min: 0 },
    manualAdjustment: { type: Number, required: true, default: 0 },
    consumptionKeys: { type: [String], default: [], select: false },
  },
  timestamps,
);
subscriptionUsageSchema.index(
  { subscriptionId: 1, billingCycleStart: 1 },
  { unique: true },
);
subscriptionUsageSchema.index({ companyId: 1, billingCycleStart: -1 });

const paymentSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    customerId: { type: objectId, ref: "User", required: true },
    subscriptionId: { type: objectId, ref: "Subscription", required: true },
    invoiceId: { type: objectId, ref: "Invoice" },
    purpose: {
      type: String,
      enum: ["SUBSCRIPTION", "UPGRADE", "ADD_ON", "OVERAGE"],
      required: true,
    },
    method: {
      type: String,
      enum: ["CARD", "TEST", "OFFLINE"],
      required: true,
    },
    provider: {
      type: String,
      enum: ["STRIPE", "RAZORPAY", "TEST", "OFFLINE"],
      required: true,
    },
    providerPaymentId: String,
    providerCheckoutId: String,
    providerSubscriptionId: String,
    targetPlanId: { type: objectId, ref: "Plan" },
    targetAddOnPackId: { type: objectId, ref: "AddOnPack" },
    targetBillingPeriod: {
      type: String,
      enum: ["MONTHLY", "ANNUAL"],
    },
    couponId: { type: objectId, ref: "Coupon" },
    transactionReference: { type: String, required: true },
    idempotencyKey: { type: String, required: true, maxlength: 200 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    isTest: { type: Boolean, required: true, default: false },
    status: {
      type: String,
      enum: [
        "PENDING",
        "TEST_PENDING",
        "PROCESSING",
        "COMPLETED",
        "FAILED",
        "REFUNDED",
        "CANCELLED",
      ],
      required: true,
      default: "PENDING",
    },
    processingStartedAt: Date,
    processingLeaseId: {
      type: String,
      trim: true,
      maxlength: 100,
      select: false,
    },
    completedAt: Date,
    failedAt: Date,
    providerEventId: { type: String, trim: true, maxlength: 300 },
    providerEventType: { type: String, trim: true, maxlength: 200 },
    providerEventOccurredAt: Date,
    providerEventVersion: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    providerPeriodStart: Date,
    providerPeriodEnd: Date,
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  timestamps,
);
paymentSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true },
);
paymentSchema.index(
  { provider: 1, providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerPaymentId: { $type: "string" } },
  },
);
paymentSchema.index({ companyId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, processingStartedAt: 1 });
paymentSchema.index({ provider: 1, providerEventOccurredAt: -1 });

const invoiceSequenceSchema = new Schema(
  {
    year: { type: Number, required: true, unique: true, min: 2000, max: 9999 },
    value: { type: Number, required: true, min: 0, max: 99_999, default: 0 },
  },
  timestamps,
);

const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    paymentId: { type: objectId, ref: "Payment" },
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: {
      type: objectId,
      ref: "Subscription",
      required: true,
    },
    companyName: { type: String, required: true },
    billingCompanyName: { type: String, trim: true, maxlength: 160 },
    billingEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    countryCode: { type: String, trim: true, uppercase: true, minlength: 2, maxlength: 2 },
    billingAddress: { type: String, default: "" },
    taxIdentificationNumber: String,
    planName: { type: String, required: true },
    billingPeriodStart: { type: Date, required: true },
    billingPeriodEnd: { type: Date, required: true },
    baseAmount: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, default: 0, min: 0 },
    overageCharges: { type: Number, required: true, default: 0, min: 0 },
    addOnCharges: { type: Number, required: true, default: 0, min: 0 },
    tax: { type: Number, required: true, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    status: {
      type: String,
      enum: ["DRAFT", "ISSUED", "PAID", "OVERDUE", "VOID"],
    },
    issueDate: Date,
    dueDate: Date,
    subtotal: { type: Number, min: 0 },
    taxAmount: { type: Number, min: 0, default: 0 },
    paymentMethod: {
      type: String,
      enum: ["MANUAL", "STRIPE", "RAZORPAY", "TEST"],
    },
    paymentInstructions: { type: String, trim: true, maxlength: 2_000 },
    notes: { type: String, trim: true, maxlength: 5_000 },
    issuedAt: Date,
    paidAt: Date,
    voidedAt: Date,
    createdById: { type: objectId, ref: "User" },
    paymentStatus: {
      type: String,
      enum: ["DRAFT", "OPEN", "PAID", "FAILED", "VOID", "REFUNDED"],
      required: true,
      default: "OPEN",
    },
    paymentDate: Date,
    paymentReference: String,
    taxConfigurationReviewed: {
      type: Boolean,
      required: true,
      default: false,
    },
    isTest: { type: Boolean, required: true, default: false },
  },
  timestamps,
);
invoiceSchema.index({ companyId: 1, createdAt: -1 });
invoiceSchema.index({ companyId: 1, status: 1, dueDate: 1 });
invoiceSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentId: { $type: "objectId" } },
    name: "unique_invoice_payment",
  },
);

const invoiceItemSchema = new Schema(
  {
    invoiceId: { type: objectId, ref: "Invoice", required: true },
    companyId: { type: objectId, ref: "Company", required: true },
    type: {
      type: String,
      enum: [
        "PLAN",
        "DISCOUNT",
        "OVERAGE",
        "ADD_ON",
        "TAX",
        "CREDIT",
        "MANUAL",
      ],
      required: true,
    },
    description: { type: String, required: true, maxlength: 500 },
    quantity: { type: Number, required: true, default: 1 },
    unitAmount: { type: Number, required: true },
    amount: { type: Number, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  timestamps,
);
invoiceItemSchema.index({ invoiceId: 1, createdAt: 1 });

const couponSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 64,
    },
    description: { type: String, required: true, maxlength: 1000 },
    type: {
      type: String,
      enum: [
        "PERCENTAGE",
        "FIXED_AMOUNT",
        "TRIAL_EXTENSION",
        "REQUEST_CREDITS",
        "ONE_TIME",
        "RECURRING",
      ],
      required: true,
    },
    eligiblePlanIds: [{ type: objectId, ref: "Plan" }],
    eligibleBillingPeriods: [
      { type: String, enum: ["MONTHLY", "ANNUAL"] },
    ],
    currency: { type: String, enum: BILLING_CURRENCIES },
    discountValue: { type: Number, required: true, min: 0 },
    maximumRedemptions: { type: Number, min: 1 },
    redemptionCount: { type: Number, required: true, default: 0, min: 0 },
    startDate: { type: Date, required: true },
    expiryDate: { type: Date, required: true },
    perCompanyUsageLimit: { type: Number, required: true, default: 1, min: 1 },
    newCustomersOnly: { type: Boolean, required: true, default: false },
    active: { type: Boolean, required: true, default: true },
    recurringCycles: { type: Number, min: 1 },
  },
  timestamps,
);
couponSchema.index({ code: 1 }, { unique: true });
couponSchema.index({ active: 1, startDate: 1, expiryDate: 1 });

const couponRedemptionSchema = new Schema(
  {
    couponId: { type: objectId, ref: "Coupon", required: true },
    paymentId: { type: objectId, ref: "Payment" },
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: { type: objectId, ref: "Subscription" },
    invoiceId: { type: objectId, ref: "Invoice" },
    discountAmount: { type: Number, required: true, default: 0 },
    requestCredits: { type: Number, required: true, default: 0 },
    trialDaysAdded: { type: Number, required: true, default: 0 },
    redeemedAt: { type: Date, required: true, default: Date.now },
  },
  timestamps,
);
couponRedemptionSchema.index({ couponId: 1, companyId: 1, redeemedAt: -1 });
couponRedemptionSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentId: { $type: "objectId" } },
    name: "unique_coupon_redemption_payment",
  },
);

const addOnPackSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    requests: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    expiryDays: { type: Number, required: true, min: 1, max: 3650 },
    eligiblePlanIds: [{ type: objectId, ref: "Plan" }],
    active: { type: Boolean, required: true, default: true },
  },
  timestamps,
);
addOnPackSchema.index({ currency: 1, active: 1, requests: 1 });

const purchasedAddOnSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: {
      type: objectId,
      ref: "Subscription",
      required: true,
    },
    addOnPackId: { type: objectId, ref: "AddOnPack", required: true },
    requestsPurchased: { type: Number, required: true, min: 1 },
    requestsUsed: { type: Number, required: true, default: 0, min: 0 },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    purchasedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["PENDING", "ACTIVE", "EXHAUSTED", "EXPIRED", "CANCELLED"],
      required: true,
      default: "PENDING",
    },
    paymentId: { type: objectId, ref: "Payment" },
    isTest: { type: Boolean, required: true, default: false },
  },
  timestamps,
);
purchasedAddOnSchema.index({ companyId: 1, status: 1, expiresAt: 1 });
purchasedAddOnSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentId: { $type: "objectId" } },
    name: "unique_purchased_add_on_payment",
  },
);

const billingEventSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: { type: objectId, ref: "Subscription" },
    type: { type: String, required: true, maxlength: 100 },
    idempotencyKey: { type: String, maxlength: 240 },
    amount: Number,
    currency: { type: String, enum: BILLING_CURRENCIES },
    metadata: { type: Schema.Types.Mixed, default: {} },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);
billingEventSchema.index({ companyId: 1, occurredAt: -1 });
billingEventSchema.index(
  { subscriptionId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
);

const paymentWebhookEventSchema = new Schema(
  {
    provider: {
      type: String,
      enum: ["STRIPE", "RAZORPAY"],
      required: true,
    },
    externalEventId: { type: String, required: true, maxlength: 300 },
    eventType: { type: String, required: true, maxlength: 200 },
    payloadHash: { type: String, required: true, maxlength: 128 },
    status: {
      type: String,
      enum: ["RECEIVED", "PROCESSING", "PROCESSED", "FAILED", "IGNORED"],
      required: true,
      default: "RECEIVED",
    },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    error: { type: String, maxlength: 2000 },
    processedAt: Date,
  },
  timestamps,
);
paymentWebhookEventSchema.index(
  { provider: 1, externalEventId: 1 },
  { unique: true },
);

const manualPaymentSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: { type: objectId, ref: "Subscription" },
    method: {
      type: String,
      enum: [
        "BANK_TRANSFER",
        "UPI",
        "CASH",
        "CHEQUE",
        "MANUAL_INVOICE",
        "OTHER",
      ],
      required: true,
    },
    paymentReference: { type: String, required: true, trim: true },
    proofReference: { type: String, trim: true, maxlength: 1000 },
    paymentDate: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      required: true,
      default: "PENDING",
    },
    internalNotes: { type: String, select: false, maxlength: 5000 },
    reviewedBy: { type: objectId, ref: "User" },
    reviewedAt: Date,
  },
  timestamps,
);
manualPaymentSchema.index(
  { companyId: 1, paymentReference: 1 },
  { unique: true },
);

const subscriptionChangeSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    paymentId: { type: objectId, ref: "Payment" },
    subscriptionId: {
      type: objectId,
      ref: "Subscription",
      required: true,
    },
    fromPlanId: { type: objectId, ref: "Plan" },
    toPlanId: { type: objectId, ref: "Plan" },
    type: {
      type: String,
      enum: [
        "UPGRADE",
        "DOWNGRADE",
        "CANCELLATION",
        "REACTIVATION",
        "RENEWAL",
        "MANUAL",
      ],
      required: true,
    },
    effectiveAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["PENDING", "APPLIED", "CANCELLED", "FAILED"],
      required: true,
    },
    proratedAmount: { type: Number, required: true, default: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES },
    reason: { type: String, maxlength: 1000 },
    actorId: { type: objectId, ref: "User" },
  },
  timestamps,
);
subscriptionChangeSchema.index({ subscriptionId: 1, createdAt: -1 });
subscriptionChangeSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentId: { $type: "objectId" } },
    name: "unique_subscription_change_payment",
  },
);

const refundSchema = new Schema(
  {
    companyId: { type: objectId, ref: "Company", required: true },
    subscriptionId: { type: objectId, ref: "Subscription" },
    paymentId: { type: objectId, ref: "Payment", required: true },
    invoiceId: { type: objectId, ref: "Invoice" },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: BILLING_CURRENCIES, required: true },
    providerRefundId: { type: String, trim: true },
    reason: { type: String, maxlength: 1000 },
    status: {
      type: String,
      enum: ["PENDING", "SUCCEEDED", "FAILED"],
      required: true,
      default: "PENDING",
    },
    isTest: { type: Boolean, required: true, default: false },
  },
  timestamps,
);
refundSchema.index(
  { providerRefundId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerRefundId: { $type: "string" } },
  },
);
refundSchema.index({ companyId: 1, createdAt: -1 });

export const Plan = registered("Plan", planSchema, "plans");
export const PlanPrice = registered("PlanPrice", planPriceSchema, "planPrices");
export const CompanyBillingProfile = registered(
  "CompanyBillingProfile",
  companyBillingProfileSchema,
  "companyBillingProfiles",
);
export const Subscription = registered(
  "Subscription",
  subscriptionSchema,
  "subscriptions",
);
export const SubscriptionUsage = registered(
  "SubscriptionUsage",
  subscriptionUsageSchema,
  "subscriptionUsages",
);
export const Payment = registered("Payment", paymentSchema, "payments");
export const InvoiceSequence = registered(
  "InvoiceSequence",
  invoiceSequenceSchema,
  "invoiceSequences",
);
export const Invoice = registered("Invoice", invoiceSchema, "invoices");
export const InvoiceItem = registered(
  "InvoiceItem",
  invoiceItemSchema,
  "invoiceItems",
);
export const Coupon = registered("Coupon", couponSchema, "coupons");
export const CouponRedemption = registered(
  "CouponRedemption",
  couponRedemptionSchema,
  "couponRedemptions",
);
export const AddOnPack = registered(
  "AddOnPack",
  addOnPackSchema,
  "addOnPacks",
);
export const PurchasedAddOn = registered(
  "PurchasedAddOn",
  purchasedAddOnSchema,
  "purchasedAddOns",
);
export const BillingEvent = registered(
  "BillingEvent",
  billingEventSchema,
  "billingEvents",
);
export const PaymentWebhookEvent = registered(
  "PaymentWebhookEvent",
  paymentWebhookEventSchema,
  "paymentWebhookEvents",
);
export const ManualPayment = registered(
  "ManualPayment",
  manualPaymentSchema,
  "manualPayments",
);
export const SubscriptionChange = registered(
  "SubscriptionChange",
  subscriptionChangeSchema,
  "subscriptionChanges",
);
export const Refund = registered("Refund", refundSchema, "refunds");
