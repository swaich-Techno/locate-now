import { randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  requireSession,
  requireVerifiedCompanySession,
  type AuthContext,
} from "@/lib/auth";
import { isValidCountryCode } from "@/lib/countries";
import { dbConnect } from "@/lib/db";
import {
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  AddOnPack,
  BILLING_CURRENCIES,
  Coupon,
  FEATURE_KEYS,
} from "@/models/billing";
import { AuditLog } from "@/models/core";
import { BillingError } from "./errors";
import { seedBillingDefaults } from "./seed";
import {
  adjustUsage,
  assignCompanyBillingRegion,
  cancelSubscription,
  completeTestPayment,
  createAddOnCheckout,
  createCheckout,
  createManualInvoice,
  editDraftInvoice,
  getAdminBillingCatalog,
  getAdminBillingMetrics,
  getBillingSummary,
  getCompanyBillingCatalog,
  getInvoiceForCompany,
  listInvoicesForAdmin,
  listInvoicesForCompany,
  manuallyActivateSubscription,
  reactivateSubscription,
  recordManualPayment,
  runBillingMaintenance,
  scheduleDowngrade,
  setInvoicePaymentReference,
  setOverageApproval,
  transitionInvoiceStatus,
  updatePlanConfiguration,
  validateCouponForCompany,
} from "./service";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const billingPeriodSchema = z.enum(["MONTHLY", "ANNUAL"]);
const currencySchema = z.enum(BILLING_CURRENCIES);
const invoiceCurrencySchema = z.enum(["USD", "CAD", "INR"]);

const safePaymentInstructions = z
  .string()
  .trim()
  .max(2_000)
  .refine(
    (value) =>
      !/(password|passcode|cvv|api[ _-]?key|secret|bearer[ _-]?token)/i.test(
        value,
      ) && !/\b(?:\d[ -]*?){13,19}\b/.test(value),
    "Payment instructions cannot contain credentials, secrets, or card data.",
  );

const invoiceDraftFields = {
  currency: invoiceCurrencySchema,
  billingCompanyName: z.string().trim().min(2).max(160),
  billingEmail: z.string().trim().email().max(254),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine(isValidCountryCode, "Choose a valid billing country."),
  issueDate: z.coerce.date(),
  dueDate: z.coerce.date(),
  lineItems: z
    .array(
      z
        .object({
          description: z.string().trim().min(1).max(500),
          quantity: z.number().positive().max(1_000_000),
          unitAmount: z.number().nonnegative().max(1_000_000_000),
        })
        .strict(),
    )
    .min(1)
    .max(50),
  taxAmount: z.number().nonnegative().max(1_000_000_000).default(0),
  paymentMethod: z.enum(["MANUAL", "STRIPE", "RAZORPAY", "TEST"]),
  paymentInstructions: safePaymentInstructions.optional(),
  paymentReference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(5_000).optional(),
} as const;

const invoiceCreateSchema = z
  .object({ companyId: objectId, ...invoiceDraftFields })
  .strict()
  .refine((input) => input.dueDate >= input.issueDate, {
    path: ["dueDate"],
    message: "Due date cannot be before issue date.",
  });

const invoiceMutationSchema = z.union([
  z
    .object({ action: z.literal("EDIT"), ...invoiceDraftFields })
    .strict()
    .refine((input) => input.dueDate >= input.issueDate, {
      path: ["dueDate"],
      message: "Due date cannot be before issue date.",
    }),
  z.object({ action: z.literal("ISSUE") }).strict(),
  z
    .object({
      action: z.literal("MARK_PAID"),
      paymentReference: z.string().trim().max(200).optional(),
    })
    .strict(),
  z.object({ action: z.literal("VOID") }).strict(),
  z
    .object({
      action: z.literal("ADD_PAYMENT_REFERENCE"),
      paymentReference: z.string().trim().min(1).max(200),
    })
    .strict(),
]);

const checkoutSchema = z
  .object({
    planId: objectId,
    billingPeriod: billingPeriodSchema,
    couponCode: z.string().trim().min(2).max(64).optional(),
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
  })
  .strict();

const couponValidationSchema = z
  .object({
    code: z.string().trim().min(2).max(64),
    planId: objectId,
    billingPeriod: billingPeriodSchema,
  })
  .strict();

const downgradeSchema = z.object({ planId: objectId }).strict();
const cancellationSchema = z
  .object({
    timing: z.enum(["IMMEDIATE", "PERIOD_END"]).default("PERIOD_END"),
    reason: z.string().trim().max(1000).optional(),
  })
  .strict();
const testCompletionSchema = z
  .object({
    checkoutId: z.string().startsWith("test_checkout_").max(200),
  })
  .strict();
const addOnCheckoutSchema = z
  .object({
    packId: objectId,
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
  })
  .strict();
const overageApprovalSchema = z.object({ approved: z.boolean() }).strict();

const manualSubscriptionSchema = z
  .object({
    companyId: objectId,
    planId: objectId,
    currency: currencySchema,
    customPrice: z.number().nonnegative(),
    startDate: z.coerce.date(),
    expiryDate: z.coerce.date(),
    requestLimit: z.number().int().nonnegative().optional(),
    companyAdminLimit: z.number().int().positive().optional(),
    dispatchUserLimit: z.number().int().nonnegative().optional(),
    branchLimit: z.number().int().positive().optional(),
    enabledFeatures: z
      .array(z.enum(FEATURE_KEYS))
      .max(FEATURE_KEYS.length)
      .optional(),
    paymentStatus: z.string().trim().min(2).max(50),
    internalNotes: z.string().trim().max(5000).optional(),
  })
  .strict()
  .refine((input) => input.expiryDate > input.startDate, {
    path: ["expiryDate"],
    message: "Expiry date must be after the start date.",
  });

const manualPaymentSchema = z
  .object({
    companyId: objectId,
    subscriptionId: objectId.optional(),
    method: z.enum([
      "BANK_TRANSFER",
      "UPI",
      "CASH",
      "CHEQUE",
      "MANUAL_INVOICE",
      "OTHER",
    ]),
    paymentReference: z.string().trim().min(2).max(200),
    proofReference: z.string().trim().max(1000).optional(),
    paymentDate: z.coerce.date(),
    amount: z.number().nonnegative(),
    currency: currencySchema,
    status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
    internalNotes: z.string().trim().max(5000).optional(),
  })
  .strict();

const usageAdjustmentSchema = z
  .object({
    companyId: objectId,
    adjustment: z
      .number()
      .int()
      .min(-1_000_000)
      .max(1_000_000)
      .refine((value) => value !== 0),
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

const planUpdateSchema = z
  .object({
    planId: objectId,
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().min(10).max(1000).optional(),
    active: z.boolean().optional(),
    trialDays: z.number().int().min(0).max(365).optional(),
    limits: z
      .object({
        monthlyRequests: z.number().int().nonnegative().optional(),
        yearlyPooledRequests: z
          .number()
          .int()
          .nonnegative()
          .nullable()
          .optional(),
        companyAdmins: z.number().int().positive().optional(),
        dispatchUsers: z.number().int().nonnegative().optional(),
        branches: z.number().int().positive().optional(),
        retentionDays: z.number().int().positive().max(3650).optional(),
      })
      .strict()
      .optional(),
    featureFlags: z.record(z.string(), z.boolean()).optional(),
    overage: z
      .object({
        enabled: z.boolean().optional(),
        behavior: z.enum(["HARD_LIMIT", "SOFT_LIMIT"]).optional(),
        requiresApproval: z.boolean().optional(),
        rates: z.record(z.string(), z.number().nonnegative()).optional(),
      })
      .strict()
      .optional(),
    prices: z
      .array(
        z
          .object({
            priceId: objectId,
            monthlyAmount: z.number().nonnegative(),
            annualAmount: z.number().nonnegative(),
            taxInclusive: z.boolean(),
            stripeMonthlyPriceId: z.string().trim().max(200).optional(),
            stripeAnnualPriceId: z.string().trim().max(200).optional(),
            razorpayMonthlyPlanId: z.string().trim().max(200).optional(),
            razorpayAnnualPlanId: z.string().trim().max(200).optional(),
          })
          .strict(),
      )
      .max(30)
      .optional(),
  })
  .strict();

const couponCreateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,64}$/),
    description: z.string().trim().min(3).max(1000),
    type: z.enum([
      "PERCENTAGE",
      "FIXED_AMOUNT",
      "TRIAL_EXTENSION",
      "REQUEST_CREDITS",
      "ONE_TIME",
      "RECURRING",
    ]),
    eligiblePlanIds: z.array(objectId).max(20).default([]),
    eligibleBillingPeriods: z
      .array(billingPeriodSchema)
      .max(2)
      .default(["MONTHLY", "ANNUAL"]),
    currency: currencySchema.optional(),
    discountValue: z.number().nonnegative(),
    maximumRedemptions: z.number().int().positive().optional(),
    startDate: z.coerce.date(),
    expiryDate: z.coerce.date(),
    perCompanyUsageLimit: z.number().int().positive().default(1),
    newCustomersOnly: z.boolean().default(false),
    active: z.boolean().default(true),
    recurringCycles: z.number().int().positive().optional(),
  })
  .strict()
  .refine((input) => input.expiryDate > input.startDate, {
    path: ["expiryDate"],
    message: "Expiry date must be after the start date.",
  });

const addOnPackFieldsSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    requests: z.number().int().positive(),
    price: z.number().nonnegative(),
    currency: currencySchema,
    expiryDays: z.number().int().positive().max(3650),
    eligiblePlanIds: z.array(objectId).max(20).default([]),
    active: z.boolean().default(true),
  })
  .strict();

const addOnPackUpdateSchema = z
  .object({
    packId: objectId,
    name: z.string().trim().min(2).max(120).optional(),
    requests: z.number().int().positive().optional(),
    price: z.number().nonnegative().optional(),
    currency: currencySchema.optional(),
    expiryDays: z.number().int().positive().max(3650).optional(),
    eligiblePlanIds: z.array(objectId).max(20).optional(),
    active: z.boolean().optional(),
  })
  .strict();

const billingProfileSchema = z
  .object({
    companyId: objectId,
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isValidCountryCode, "Choose a valid billing country."),
    billingAddress: z.string().trim().max(2000).optional(),
    taxIdentificationNumber: z.string().trim().max(120).optional(),
    taxConfigurationReviewed: z.boolean().optional(),
  })
  .strict();

function queryDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function validCronSecret(request: Request): boolean {
  const expected = process.env.BILLING_CRON_SECRET;
  const supplied = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(supplied);
  return left.length === right.length && timingSafeEqual(left, right);
}

function appUrl(request: Request): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ??
    new URL(request.url).origin
  );
}

async function writeBillingAudit(input: {
  auth: AuthContext;
  request: Request;
  action: string;
  entityType: string;
  entityId?: string;
  companyId?: string;
  before?: unknown;
  after?: unknown;
}) {
  await AuditLog.create({
    companyId: input.companyId,
    actorId: input.auth.id,
    actorEmail: input.auth.email,
    actorRole: input.auth.role,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    ipAddress: getClientIp(input.request),
    userAgent: getUserAgent(input.request),
    metadata: {
      ...(input.before === undefined ? {} : { before: input.before }),
      ...(input.after === undefined ? {} : { after: input.after }),
    },
  });
}

export function billingRouteError(error: unknown) {
  if (error instanceof BillingError) {
    return handleRouteError(
      new HttpError(error.status, error.code, error.message, error.details),
    );
  }
  return handleRouteError(error);
}

export async function handleBillingGet(
  request: NextRequest,
  path: string,
) {
  if (path === "summary") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(await getBillingSummary(auth.companyId));
  }
  if (path === "catalog") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(await getCompanyBillingCatalog(auth.companyId));
  }
  if (path === "invoices") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(await listInvoicesForCompany(auth.companyId));
  }
  if (/^invoices\/[a-f\d]{24}$/i.test(path)) {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(
      await getInvoiceForCompany(
        path.split("/")[1]!,
        auth.companyId,
      ),
    );
  }
  if (path === "admin/metrics") {
    await requireSession(request, ["SUPER_ADMIN"]);
    const url = new URL(request.url);
    return jsonSuccess(
      await getAdminBillingMetrics({
        planId: url.searchParams.get("planId") || undefined,
        country: url.searchParams.get("country") || undefined,
        currency: url.searchParams.get("currency") || undefined,
        status: url.searchParams.get("status") || undefined,
        from: queryDate(url.searchParams.get("from")),
        to: queryDate(url.searchParams.get("to")),
      }),
    );
  }
  if (path === "admin/catalog") {
    await requireSession(request, ["SUPER_ADMIN"]);
    return jsonSuccess(await getAdminBillingCatalog());
  }
  if (path === "admin/invoices") {
    await requireSession(request, ["SUPER_ADMIN"]);
    return jsonSuccess(await listInvoicesForAdmin());
  }
  if (/^admin\/invoices\/[a-f\d]{24}$/i.test(path)) {
    await requireSession(request, ["SUPER_ADMIN"]);
    return jsonSuccess(
      await getInvoiceForCompany(path.split("/")[2]!, "", true),
    );
  }
  throw new HttpError(404, "BILLING_ROUTE_NOT_FOUND", "Billing route not found.");
}

export async function handleBillingPost(
  request: NextRequest,
  path: string,
) {
  if (path === "maintenance") {
    if (!validCronSecret(request)) {
      throw new HttpError(
        401,
        "INVALID_CRON_SECRET",
        "Billing maintenance authorization failed.",
      );
    }
    return jsonSuccess(await runBillingMaintenance());
  }

  assertSameOrigin(request);

  if (path === "trial/start") {
    await requireVerifiedCompanySession(request, ["COMPANY_ADMIN"]);
    throw new BillingError(
      409,
      "TRIAL_ELIGIBILITY_REQUIRED",
      "Use the verified trial activation flow so business and trusted-device eligibility can be checked.",
    );
  }
  if (path === "coupons/validate") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, couponValidationSchema);
    const summary = await getBillingSummary(auth.companyId);
    const plan = summary.plans.find(
      (item: { _id: string }) => item._id === input.planId,
    );
    if (!plan?.price) {
      throw new BillingError(
        409,
        "REGIONAL_PRICE_UNAVAILABLE",
        "No regional price is available.",
      );
    }
    const subtotal =
      input.billingPeriod === "ANNUAL"
        ? plan.price.annualAmount
        : plan.price.monthlyAmount;
    const result = await validateCouponForCompany({
      companyId: auth.companyId,
      code: input.code,
      planId: input.planId,
      billingPeriod: input.billingPeriod,
      currency: plan.price.currency,
      subtotal,
    });
    return jsonSuccess({
      code: result.coupon.code,
      description: result.coupon.description,
      benefit: result.benefit,
    });
  }
  if (path === "checkout") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, checkoutSchema);
    const result = await createCheckout({
      companyId: auth.companyId,
      customerId: auth.id,
      customerEmail: auth.email,
      planId: input.planId,
      billingPeriod: input.billingPeriod,
      couponCode: input.couponCode,
      idempotencyKey: input.idempotencyKey ?? randomUUID(),
      appUrl: appUrl(request),
    });
    await writeBillingAudit({
      auth,
      request,
      companyId: auth.companyId,
      action: "BILLING_CHECKOUT_CREATED",
      entityType: "Payment",
      entityId: result.payment._id.toString(),
      after: {
        planId: input.planId,
        billingPeriod: input.billingPeriod,
        amount: result.amount,
        currency: result.currency,
        isTest: result.checkout.isTest,
      },
    });
    return jsonSuccess(
      {
        checkoutUrl: result.checkout.checkoutUrl,
        checkoutId: result.checkout.checkoutId,
        isTest: result.checkout.isTest,
        amount: result.amount,
        currency: result.currency,
        duplicate: result.duplicate,
      },
      result.duplicate ? 200 : 201,
    );
  }
  if (path === "test-payments/complete") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    if (process.env.BILLING_TEST_MODE === "false") {
      throw new HttpError(
        404,
        "TEST_MODE_DISABLED",
        "Test billing mode is disabled.",
      );
    }
    const input = await readJson(request, testCompletionSchema);
    const result = await completeTestPayment(
      auth.companyId,
      input.checkoutId,
    );
    await writeBillingAudit({
      auth,
      request,
      companyId: auth.companyId,
      action: "TEST_PAYMENT_COMPLETED",
      entityType: "Payment",
      entityId: result.payment._id.toString(),
      after: { isTest: true, duplicate: result.duplicate },
    });
    return jsonSuccess({
      message:
        "Test transaction completed. It is recorded explicitly as test data.",
      invoiceId: result.invoice?._id,
      duplicate: result.duplicate,
    });
  }
  if (path === "downgrade") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, downgradeSchema);
    return jsonSuccess(
      await scheduleDowngrade({
        companyId: auth.companyId,
        planId: input.planId,
        actorId: auth.id,
      }),
    );
  }
  if (path === "cancel") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, cancellationSchema);
    return jsonSuccess(
      await cancelSubscription({
        companyId: auth.companyId,
        actorId: auth.id,
        timing: input.timing ?? "PERIOD_END",
        reason: input.reason,
      }),
    );
  }
  if (path === "reactivate") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(
      await reactivateSubscription(auth.companyId, auth.id),
    );
  }
  if (path === "add-ons/checkout") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, addOnCheckoutSchema);
    const result = await createAddOnCheckout({
      companyId: auth.companyId,
      customerId: auth.id,
      customerEmail: auth.email,
      packId: input.packId,
      idempotencyKey: input.idempotencyKey ?? randomUUID(),
      appUrl: appUrl(request),
    });
    return jsonSuccess(
      {
        checkoutUrl: result.checkout.checkoutUrl,
        checkoutId: result.checkout.checkoutId,
        isTest: result.checkout.isTest,
        duplicate: result.duplicate,
      },
      result.duplicate ? 200 : 201,
    );
  }
  if (path === "overage-approval") {
    const auth = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const input = await readJson(request, overageApprovalSchema);
    const subscription = await setOverageApproval(
      auth.companyId,
      auth.id,
      input.approved,
    );
    return jsonSuccess({ overageApproved: subscription.overageApproved });
  }
  if (path === "admin/seed") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const raw = await request.json().catch(() => ({}));
    const input = z
      .object({ includeSamples: z.boolean().default(false) })
      .strict()
      .parse(raw);
    const result = await seedBillingDefaults(input);
    await writeBillingAudit({
      auth,
      request,
      action: "BILLING_DEFAULTS_SEEDED",
      entityType: "BillingCatalog",
      after: result,
    });
    return jsonSuccess(result);
  }
  if (path === "admin/invoices") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, invoiceCreateSchema);
    const invoice = await createManualInvoice({
      ...input,
      taxAmount: input.taxAmount ?? 0,
      createdById: auth.id,
    });
    await writeBillingAudit({
      auth,
      request,
      companyId: input.companyId,
      action: "INVOICE_CREATED",
      entityType: "Invoice",
      entityId: String(invoice._id),
      after: {
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        currency: invoice.currency,
        total: invoice.total,
      },
    });
    return jsonSuccess(invoice, 201);
  }
  if (path === "admin/manual-subscriptions") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, manualSubscriptionSchema);
    const subscription = await manuallyActivateSubscription({
      ...input,
      actorId: auth.id,
    });
    await writeBillingAudit({
      auth,
      request,
      companyId: input.companyId,
      action: "MANUAL_SUBSCRIPTION_ACTIVATED",
      entityType: "Subscription",
      entityId: subscription._id.toString(),
      after: {
        planId: input.planId,
        expiryDate: input.expiryDate,
        requestLimit: input.requestLimit,
        paymentStatus: input.paymentStatus,
      },
    });
    return jsonSuccess(subscription, 201);
  }
  if (path === "admin/manual-payments") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, manualPaymentSchema);
    const payment = await recordManualPayment({
      ...input,
      actorId: auth.id,
    });
    await writeBillingAudit({
      auth,
      request,
      companyId: input.companyId,
      action: `MANUAL_PAYMENT_${input.status}`,
      entityType: "ManualPayment",
      entityId: payment._id.toString(),
      after: {
        method: input.method,
        amount: input.amount,
        currency: input.currency,
        status: input.status,
      },
    });
    return jsonSuccess(payment, 201);
  }
  if (path === "admin/usage-adjustments") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, usageAdjustmentSchema);
    const usage = await adjustUsage({ ...input, actorId: auth.id });
    await writeBillingAudit({
      auth,
      request,
      companyId: input.companyId,
      action: "SUBSCRIPTION_USAGE_ADJUSTED",
      entityType: "SubscriptionUsage",
      entityId: usage._id.toString(),
      after: { adjustment: input.adjustment, reason: input.reason },
    });
    return jsonSuccess(usage);
  }
  if (path === "admin/coupons") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, couponCreateSchema);
    await dbConnect();
    const coupon = await Coupon.create(input);
    await writeBillingAudit({
      auth,
      request,
      action: "COUPON_CREATED",
      entityType: "Coupon",
      entityId: coupon._id.toString(),
      after: {
        code: coupon.code,
        type: coupon.type,
        discountValue: coupon.discountValue,
      },
    });
    return jsonSuccess(coupon, 201);
  }
  if (path === "admin/add-ons") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, addOnPackFieldsSchema);
    await dbConnect();
    const pack = await AddOnPack.create(input);
    await writeBillingAudit({
      auth,
      request,
      action: "ADD_ON_PACK_CREATED",
      entityType: "AddOnPack",
      entityId: pack._id.toString(),
      after: {
        name: pack.name,
        requests: pack.requests,
        price: pack.price,
        currency: pack.currency,
        active: pack.active,
      },
    });
    return jsonSuccess(pack, 201);
  }
  if (path === "admin/company-profile") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, billingProfileSchema);
    const profile = await assignCompanyBillingRegion({
      ...input,
      actorId: auth.id,
    });
    await writeBillingAudit({
      auth,
      request,
      companyId: input.companyId,
      action: "BILLING_COUNTRY_ASSIGNED",
      entityType: "CompanyBillingProfile",
      entityId: profile._id.toString(),
      after: input,
    });
    return jsonSuccess(profile);
  }
  if (path === "admin/run-maintenance") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const result = await runBillingMaintenance();
    await writeBillingAudit({
      auth,
      request,
      action: "BILLING_MAINTENANCE_RUN",
      entityType: "Subscription",
      after: result,
    });
    return jsonSuccess(result);
  }
  throw new HttpError(404, "BILLING_ROUTE_NOT_FOUND", "Billing route not found.");
}

export async function handleBillingPatch(
  request: NextRequest,
  path: string,
) {
  assertSameOrigin(request);
  if (/^admin\/invoices\/[a-f\d]{24}$/i.test(path)) {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const invoiceId = path.split("/")[2]!;
    const input = await readJson(request, invoiceMutationSchema);
    const before = await getInvoiceForCompany(invoiceId, "", true);
    let after;
    let action: string;
    if (input.action === "EDIT") {
      const { action: _action, ...draft } = input;
      void _action;
      after = await editDraftInvoice(invoiceId, {
        ...draft,
        taxAmount: draft.taxAmount ?? 0,
      });
      action = "INVOICE_DRAFT_UPDATED";
    } else if (input.action === "ISSUE") {
      after = await transitionInvoiceStatus({
        invoiceId,
        nextStatus: "ISSUED",
      });
      action = "INVOICE_ISSUED";
    } else if (input.action === "MARK_PAID") {
      after = await transitionInvoiceStatus({
        invoiceId,
        nextStatus: "PAID",
        paymentReference: input.paymentReference,
      });
      action = "INVOICE_PAID";
    } else if (input.action === "VOID") {
      after = await transitionInvoiceStatus({
        invoiceId,
        nextStatus: "VOID",
      });
      action = "INVOICE_VOIDED";
    } else {
      after = await setInvoicePaymentReference(
        invoiceId,
        input.paymentReference,
      );
      action = "INVOICE_PAYMENT_REFERENCE_UPDATED";
    }
    await writeBillingAudit({
      auth,
      request,
      companyId: String(before.companyId),
      action,
      entityType: "Invoice",
      entityId: invoiceId,
      before: {
        status: before.status,
        total: before.total,
        paymentReference: before.paymentReference,
      },
      after: {
        status: after.status,
        total: after.total,
        paymentReference: after.paymentReference,
      },
    });
    return jsonSuccess(after);
  }
  if (path === "admin/plans") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, planUpdateSchema);
    const {
      planId,
      prices,
      name,
      description,
      active,
      trialDays,
      limits,
      featureFlags,
      overage,
    } = input;
    const result = await updatePlanConfiguration({
      planId,
      prices,
      changes: {
        name,
        description,
        active,
        trialDays,
        limits,
        featureFlags,
        overage,
      },
    });
    await writeBillingAudit({
      auth,
      request,
      action: "BILLING_PLAN_UPDATED",
      entityType: "Plan",
      entityId: input.planId,
      before: result.before,
      after: result.after,
    });
    return jsonSuccess(result.after);
  }
  if (path === "admin/add-ons") {
    const auth = await requireSession(request, ["SUPER_ADMIN"]);
    const input = await readJson(request, addOnPackUpdateSchema);
    await dbConnect();
    const current = await AddOnPack.findById(input.packId);
    if (!current) {
      throw new BillingError(
        404,
        "ADD_ON_PACK_NOT_FOUND",
        "Add-on pack not found.",
      );
    }
    const before = current.toObject();
    const { packId, ...changes } = input;
    const pack = await AddOnPack.findByIdAndUpdate(
      packId,
      { $set: changes },
      { new: true, runValidators: true },
    );
    await writeBillingAudit({
      auth,
      request,
      action: "ADD_ON_PACK_UPDATED",
      entityType: "AddOnPack",
      entityId: packId,
      before,
      after: pack?.toObject(),
    });
    return jsonSuccess(pack);
  }
  throw new HttpError(404, "BILLING_ROUTE_NOT_FOUND", "Billing route not found.");
}
