"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BadgeDollarSign,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  FileText,
  Gift,
  Globe2,
  LoaderCircle,
  PackagePlus,
  Percent,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TicketPercent,
  X,
  XCircle,
} from "lucide-react";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type Price = {
  _id: string;
  currency: string;
  monthlyAmount: number;
  annualAmount: number;
  taxInclusive: boolean;
};

type Plan = {
  _id: string;
  code: string;
  name: string;
  description: string;
  enterprise: boolean;
  active: boolean;
  sortOrder: number;
  limits: {
    monthlyRequests: number;
    companyAdmins: number;
    dispatchUsers: number;
    branches: number;
    retentionDays: number;
  };
  featureFlags: Record<string, boolean>;
  overage: {
    enabled: boolean;
    behavior: "HARD_LIMIT" | "SOFT_LIMIT";
    requiresApproval: boolean;
    rates: Record<string, number>;
  };
  price?: Price;
};

type Summary = {
  company: {
    id: string;
    name: string;
    country: string;
    countryName?: string;
    billingRegion: string;
    billingCurrency?: string;
    paidPlansAvailable?: boolean;
    billingAddress?: string;
    taxIdentificationNumber?: string;
  };
  subscription: {
    _id: string;
    planId: string;
    status: string;
    billingPeriod: string;
    currency: string;
    basePrice: number;
    discount: number;
    tax: number;
    finalPayableAmount: number;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    renewalDate?: string;
    trialEnd?: string;
    gracePeriodEnd?: string;
    cancelAtPeriodEnd: boolean;
    pendingPlanId?: string;
    pendingPlanEffectiveAt?: string;
    overageApproved: boolean;
    provider: string;
  };
  plan: Plan;
  limits: Plan["limits"];
  usage: {
    includedRequests: number;
    requestsUsed: number;
    remaining: number;
    overageRequests: number;
    addOnRequests: number;
    addOnRequestsUsed: number;
    billingCycleStart: string;
    billingCycleEnd: string;
    percentage: number;
    warningThreshold: 0 | 70 | 90 | 100;
  };
  plans: Plan[];
  invoices: Array<{
    _id: string;
    invoiceNumber: string;
    planName: string;
    total: number;
    currency: string;
    paymentStatus: string;
    createdAt: string;
    isTest: boolean;
  }>;
  payments: Array<{
    _id: string;
    transactionReference: string;
    purpose: string;
    provider: string;
    amount: number;
    currency: string;
    status: string;
    isTest: boolean;
    createdAt: string;
  }>;
  addOnPacks: Array<{
    _id: string;
    name: string;
    requests: number;
    price: number;
    currency: string;
    expiryDays: number;
  }>;
  purchasedAddOns: Array<{
    _id: string;
    requestsPurchased: number;
    requestsUsed: number;
    expiresAt: string;
    status: string;
    isTest: boolean;
    usable?: boolean;
  }>;
  changes: Array<{
    _id: string;
    type: string;
    status: string;
    effectiveAt: string;
    createdAt: string;
  }>;
  addOnPurchasesAvailable?: boolean;
  addOnEntitlement?: {
    allowed: boolean;
    code?: string;
    message: string;
  };
  subscriptionActivated: boolean;
  testMode: boolean;
  taxNotice: string;
};

type PreSubscriptionCatalog = Pick<
  Summary,
  "company" | "plans" | "testMode" | "taxNotice"
>;

function catalogSummary(catalog: PreSubscriptionCatalog): Summary {
  const holdingPlan =
    catalog.plans.find((plan) => plan.code === "FREE_TRIAL") ??
    catalog.plans[0];
  if (!holdingPlan) {
    throw new Error("No active subscription plans are configured.");
  }
  const now = new Date().toISOString();
  const currency = catalog.company.billingCurrency ?? "USD";
  return {
    ...catalog,
    subscriptionActivated: false,
    subscription: {
      _id: "",
      planId: holdingPlan._id,
      status: "PENDING_PAYMENT",
      billingPeriod: "TRIAL",
      currency,
      basePrice: 0,
      discount: 0,
      tax: 0,
      finalPayableAmount: 0,
      currentPeriodStart: now,
      currentPeriodEnd: now,
      cancelAtPeriodEnd: false,
      overageApproved: false,
      provider: "NOT_ACTIVATED",
    },
    plan: holdingPlan,
    limits: {
      monthlyRequests: 0,
      companyAdmins: 0,
      dispatchUsers: 0,
      branches: 0,
      retentionDays: 0,
    },
    usage: {
      includedRequests: 0,
      requestsUsed: 0,
      remaining: 0,
      overageRequests: 0,
      addOnRequests: 0,
      addOnRequestsUsed: 0,
      billingCycleStart: now,
      billingCycleEnd: now,
      percentage: 0,
      warningThreshold: 0,
    },
    invoices: [],
    payments: [],
    addOnPacks: [],
    purchasedAddOns: [],
    changes: [],
    addOnPurchasesAvailable: false,
    addOnEntitlement: {
      allowed: false,
      code: "SUBSCRIPTION_NOT_ACTIVATED",
      message:
        "Activate an eligible paid base plan before purchasing add-ons.",
    },
  };
}

type PendingTest = {
  checkoutId: string;
  label: string;
  amount?: number;
  currency?: string;
};

const featureNames: Record<string, string> = {
  custom_branding: "Custom branding",
  webhooks: "Webhook integrations",
  csv_export: "CSV export",
  api_access: "API access",
  multiple_branches: "Multiple branches",
  advanced_analytics: "Advanced analytics",
  telegram_notifications: "Telegram notifications",
  email_notifications: "Email notifications",
  sms_integration: "SMS integration",
  whatsapp_integration: "WhatsApp integration",
  white_label: "White-label experience",
  custom_domain: "Custom domain",
  priority_support: "Priority support",
  custom_retention: "Custom retention",
  role_permissions: "Role permissions",
  activity_logs: "Activity logs",
};

const launchBillingRegions = new Set(["INDIA", "CANADA", "UNITED_STATES"]);
const launchCountryCodes = new Set(["IN", "CA", "US"]);

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "INR" ? 0 : 2,
  }).format(amount);
}

function date(value?: string) {
  return value
    ? new Date(value).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";
}

function human(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}

function countryName(country: string, fallbackRegion: string) {
  const normalized = country.trim().toUpperCase();
  if (normalized.length === 2) {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(normalized) ?? country;
    } catch {
      return country;
    }
  }
  return country || human(fallbackRegion);
}

export function BillingClient() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [tab, setTab] = useState<"overview" | "plans" | "addons" | "history">("overview");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [coupon, setCoupon] = useState("");
  const [couponMessage, setCouponMessage] = useState("");
  const [validCoupon, setValidCoupon] = useState("");
  const [couponPlan, setCouponPlan] = useState("");
  const [pendingTest, setPendingTest] = useState<PendingTest | null>(null);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelTiming, setCancelTiming] = useState<"PERIOD_END" | "IMMEDIATE">("PERIOD_END");
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/billing/summary", { cache: "no-store" });
      const payload = (await response.json()) as ApiEnvelope<Summary>;
      if (!payload.ok) {
        if (payload.error.code !== "SUBSCRIPTION_NOT_ACTIVATED") {
          throw new Error(payload.error.message);
        }
        const catalogResponse = await fetch("/api/billing/catalog", {
          cache: "no-store",
        });
        const catalogPayload =
          (await catalogResponse.json()) as ApiEnvelope<PreSubscriptionCatalog>;
        if (!catalogPayload.ok) {
          throw new Error(catalogPayload.error.message);
        }
        setSummary(catalogSummary(catalogPayload.data));
      } else {
        setSummary(payload.data);
      }
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Billing data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const currentSort = summary?.subscriptionActivated
    ? summary.plan.sortOrder
    : -1;
  const paidPlans = useMemo(
    () => summary?.plans.filter((plan) => plan.code !== "FREE_TRIAL") ?? [],
    [summary],
  );
  const paidPlansAvailable =
    summary?.company.paidPlansAvailable ??
    Boolean(
      summary &&
        (launchBillingRegions.has(summary.company.billingRegion) ||
          launchCountryCodes.has(summary.company.country.toUpperCase())),
    );
  const billingCurrency = summary?.company.billingCurrency ?? summary?.subscription.currency ?? "USD";
  const billingCountry = summary
    ? summary.company.countryName ?? countryName(summary.company.country, summary.company.billingRegion)
    : "";
  const addOnPurchasesAvailable =
    summary?.addOnEntitlement?.allowed === true;
  const addOnLockMessage =
    summary?.addOnEntitlement?.message ??
    "Add-ons are available on Business, Professional, and eligible Enterprise plans.";

  async function post<T>(path: string, body: unknown = {}) {
    const response = await fetch(`/api/billing/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as ApiEnvelope<T>;
    if (!payload.ok) throw new Error(payload.error.message);
    return payload.data;
  }

  async function validateCoupon(plan: Plan) {
    if (!coupon.trim()) {
      setCouponMessage("Enter a promotional code first.");
      return;
    }
    setBusy(`coupon-${plan._id}`);
    setCouponMessage("");
    try {
      const result = await post<{
        code: string;
        description: string;
        benefit: { discountAmount: number; requestCredits: number; trialExtensionDays: number };
      }>("coupons/validate", {
        code: coupon.trim(),
        planId: plan._id,
        billingPeriod: period,
      });
      setValidCoupon(result.code);
      setCouponPlan(plan._id);
      const details = [
        result.benefit.discountAmount
          ? `${money(result.benefit.discountAmount, plan.price?.currency ?? summary?.subscription.currency ?? "USD")} discount`
          : "",
        result.benefit.requestCredits ? `${result.benefit.requestCredits} request credits` : "",
        result.benefit.trialExtensionDays ? `${result.benefit.trialExtensionDays} extra trial days` : "",
      ].filter(Boolean);
      setCouponMessage(`${result.code} applied: ${details.join(", ") || result.description}`);
    } catch (couponError) {
      setValidCoupon("");
      setCouponPlan("");
      setCouponMessage(couponError instanceof Error ? couponError.message : "Code could not be validated.");
    } finally {
      setBusy("");
    }
  }

  async function choosePlan(plan: Plan) {
    if (plan.enterprise) {
      setMessage(
        "Enterprise subscriptions are activated manually by a Locate Now platform administrator.",
      );
      return;
    }
    if (!paidPlansAvailable || !plan.price) {
      setMessage(
        `Paid plans are not available for ${billingCountry || "this market"} yet. Locate Now currently supports India, Canada, and the United States.`,
      );
      return;
    }
    setBusy(`plan-${plan._id}`);
    setMessage("");
    try {
      if (
        summary?.subscriptionActivated &&
        plan.sortOrder < currentSort &&
        summary.subscription.status !== "TRIALING"
      ) {
        await post("downgrade", { planId: plan._id });
        setMessage(`${plan.name} is scheduled for your next billing date.`);
        await load();
        return;
      }
      const result = await post<{
        checkoutUrl: string;
        checkoutId: string;
        isTest: boolean;
        amount: number;
        currency: string;
      }>("checkout", {
        planId: plan._id,
        billingPeriod: period,
        couponCode: couponPlan === plan._id && validCoupon ? validCoupon : undefined,
        idempotencyKey: crypto.randomUUID(),
      });
      if (result.isTest) {
        setPendingTest({
          checkoutId: result.checkoutId,
          label: `${plan.name} ${period.toLowerCase()}`,
          amount: result.amount,
          currency: result.currency,
        });
      } else {
        window.location.assign(result.checkoutUrl);
      }
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : "This plan change could not be started.");
    } finally {
      setBusy("");
    }
  }

  async function buyAddOn(pack: Summary["addOnPacks"][number]) {
    if (!paidPlansAvailable) {
      setMessage(
        `Add-on packs are not available for ${billingCountry || "this market"} yet. Locate Now currently supports India, Canada, and the United States.`,
      );
      return;
    }
    if (!addOnPurchasesAvailable) {
      setMessage(addOnLockMessage);
      return;
    }
    setBusy(`addon-${pack._id}`);
    setMessage("");
    try {
      const result = await post<{
        checkoutUrl: string;
        checkoutId: string;
        isTest: boolean;
      }>("add-ons/checkout", { packId: pack._id, idempotencyKey: crypto.randomUUID() });
      if (result.isTest) {
        setPendingTest({
          checkoutId: result.checkoutId,
          label: pack.name,
          amount: pack.price,
          currency: pack.currency,
        });
      } else {
        window.location.assign(result.checkoutUrl);
      }
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : "The add-on checkout could not be started.");
    } finally {
      setBusy("");
    }
  }

  async function completeTestPayment() {
    if (!pendingTest) return;
    setBusy("test-payment");
    try {
      const result = await post<{ message: string }>("test-payments/complete", {
        checkoutId: pendingTest.checkoutId,
      });
      setPendingTest(null);
      setMessage(result.message);
      await load();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : "The test transaction could not be completed.");
    } finally {
      setBusy("");
    }
  }

  async function cancel() {
    setBusy("cancel");
    try {
      await post("cancel", { timing: cancelTiming, reason: cancelReason || undefined });
      setShowCancel(false);
      setMessage(cancelTiming === "PERIOD_END" ? "Cancellation is scheduled for period end." : "Subscription cancelled.");
      await load();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : "Cancellation could not be completed.");
    } finally {
      setBusy("");
    }
  }

  async function reactivate() {
    setBusy("reactivate");
    try {
      await post("reactivate");
      setMessage("Automatic renewal is active again.");
      await load();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : "Reactivation failed.");
    } finally {
      setBusy("");
    }
  }

  if (loading && !summary) {
    return (
      <div className="billing-loading" aria-live="polite">
        <LoaderCircle size={24} className="is-spinning" />
        <div><strong>Preparing your billing workspace</strong><span>Checking plan and usage records…</span></div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="billing-error">
        <AlertCircle size={23} />
        <div><strong>Billing is unavailable</strong><p>{error}</p></div>
        <button onClick={() => void load()}><RefreshCw size={17} /> Retry</button>
      </div>
    );
  }

  const warning = summary.usage.warningThreshold;
  const statusRisk = ["PAYMENT_FAILED", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED"].includes(
    summary.subscription.status,
  );

  return (
    <div className="billing-page">
      <header className="billing-heading">
        <div>
          <p className="eyebrow">SUBSCRIPTION & USAGE</p>
          <h1>Billing that stays transparent.</h1>
          <p>Manage plan capacity, billing history, and optional request credits for {summary.company.name}.</p>
        </div>
        <span className={`billing-mode ${summary.testMode ? "is-test" : "is-live"}`}>
          <ShieldCheck size={16} />
          {summary.testMode ? "Test payment mode" : "Live billing"}
        </span>
      </header>

      <section
        className={`billing-market-card ${paidPlansAvailable ? "" : "is-limited"}`}
        aria-label="Billing market and currency"
      >
        <span className="billing-market-icon" aria-hidden="true"><Globe2 size={22} /></span>
        <div className="billing-market-copy">
          <small>BILLING MARKET</small>
          <strong>{billingCountry}</strong>
          <p>Your billing currency follows your company country and cannot be changed during checkout.</p>
        </div>
        <div className="billing-currency-chip">
          <span>LOCAL CURRENCY</span>
          <strong>{billingCurrency}</strong>
        </div>
      </section>

      {!paidPlansAvailable && (
        <div className="billing-notice market-notice" role="status">
          <AlertCircle size={19} />
          <div>
            <strong>Paid billing is coming to {billingCountry}</strong>
            <p>
              Paid plans and add-on packs are launching first in India, Canada,
              and the United States.{" "}
              {summary.subscription.status === "TRIALING"
                ? "Your current trial remains available."
                : "Your existing subscription remains visible; contact support before changing markets."}
            </p>
          </div>
        </div>
      )}

      {summary.testMode && (
        <div className="billing-notice test-notice">
          <Sparkles size={19} />
          <div><strong>Safe test mode is active</strong><p>Transactions are simulated and labeled as test data. No real charge will occur.</p></div>
        </div>
      )}
      {!summary.subscriptionActivated && (
        <div className="billing-notice market-notice" role="status">
          <ShieldCheck size={19} />
          <div>
            <strong>Your verified business is ready to choose access</strong>
            <p>
              Start an eligible one-time free trial from Business verification,
              or select a paid base plan below. No trial is activated merely by
              viewing this page.
            </p>
          </div>
          <Link className="billing-secondary" href="/dashboard/verification">
            Review trial eligibility
          </Link>
        </div>
      )}
      {statusRisk && (
        <div className="billing-notice risk-notice">
          <AlertCircle size={19} />
          <div><strong>Billing attention needed</strong><p>Your status is {human(summary.subscription.status)}. New tracking links may be restricted after the grace period.</p></div>
        </div>
      )}
      {warning >= 70 && (
        <div className={`billing-notice usage-notice level-${warning}`}>
          <AlertCircle size={19} />
          <div><strong>{warning}% usage threshold reached</strong><p>{summary.usage.remaining} regular requests remain in this billing cycle.</p></div>
          <button onClick={() => setTab("plans")}>Review plans</button>
        </div>
      )}
      {message && (
        <div className="billing-message" role="status">
          <CheckCircle2 size={18} /><span>{message}</span><button aria-label="Dismiss" onClick={() => setMessage("")}><X size={16} /></button>
        </div>
      )}

      <nav className="billing-tabs" aria-label="Billing sections">
        {(["overview", "plans", "addons", "history"] as const).map((name) => (
          <button key={name} className={tab === name ? "is-active" : ""} onClick={() => setTab(name)}>
            {name === "addons" ? "Add-ons" : human(name)}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="billing-overview">
          <section className="current-plan-card">
            <div className="current-plan-top">
              <div>
                <span className="plan-symbol"><CreditCard size={22} /></span>
                <div>
                  <small>CURRENT PLAN</small>
                  <h2>
                    {summary.subscriptionActivated
                      ? summary.plan.name
                      : "No active plan"}
                  </h2>
                </div>
              </div>
              <span className={`subscription-status status-${summary.subscription.status.toLowerCase()}`}>
                {human(summary.subscription.status)}
              </span>
            </div>
            <p>
              {summary.subscriptionActivated
                ? summary.plan.description
                : "Choose a paid plan or activate an eligible free trial. Operational access stays locked until one is active."}
            </p>
            {summary.subscriptionActivated && (
              <div className="current-plan-facts">
              <div><span>Billing</span><strong>{human(summary.subscription.billingPeriod)}</strong></div>
              <div><span>{summary.subscription.status === "TRIALING" ? "Trial ends" : "Renews"}</span><strong>{date(summary.subscription.trialEnd || summary.subscription.renewalDate)}</strong></div>
              <div><span>Current amount</span><strong>{money(summary.subscription.finalPayableAmount, summary.subscription.currency)}</strong></div>
              <div><span>Payment provider</span><strong>{human(summary.subscription.provider)}</strong></div>
              </div>
            )}
            <div className="current-plan-actions">
              <button className="billing-primary" onClick={() => setTab("plans")}><ArrowUpRight size={17} /> Compare plans</button>
              {!summary.subscriptionActivated ? (
                <Link
                  className="billing-secondary"
                  href="/dashboard/verification"
                >
                  Check trial eligibility
                </Link>
              ) : summary.subscription.cancelAtPeriodEnd ? (
                <button className="billing-secondary" onClick={() => void reactivate()} disabled={busy === "reactivate"}>
                  {busy === "reactivate" ? <LoaderCircle size={17} className="is-spinning" /> : <RefreshCw size={17} />} Reactivate
                </button>
              ) : (
                <button className="billing-link-danger" onClick={() => setShowCancel(true)}>Cancel subscription</button>
              )}
            </div>
            {summary.subscription.pendingPlanId && (
              <div className="scheduled-change"><CalendarClock size={17} /> A plan change is scheduled for {date(summary.subscription.pendingPlanEffectiveAt)}.</div>
            )}
          </section>

          <section className="usage-card">
            <div className="usage-heading">
              <div><small>REQUEST USAGE</small><h2>{summary.usage.requestsUsed.toLocaleString()} <span>of {summary.usage.includedRequests.toLocaleString()}</span></h2></div>
              <span>{Math.min(100, Math.round(summary.usage.percentage))}%</span>
            </div>
            <div className={`usage-progress level-${warning}`} role="progressbar" aria-valuenow={summary.usage.percentage} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${Math.min(100, summary.usage.percentage)}%` }} />
            </div>
            <div className="usage-scale"><span>{date(summary.usage.billingCycleStart)}</span><span>{date(summary.usage.billingCycleEnd)}</span></div>
            <div className="usage-facts">
              <div><strong>{summary.usage.remaining.toLocaleString()}</strong><span>regular requests remaining</span></div>
              <div><strong>{Math.max(0, summary.usage.addOnRequests - summary.usage.addOnRequestsUsed).toLocaleString()}</strong><span>add-on credits available</span></div>
              <div><strong>{summary.usage.overageRequests.toLocaleString()}</strong><span>overage requests</span></div>
            </div>
            <p>A request counts when a secure tracking link is generated. Drafts and GPS updates do not count.</p>
          </section>

          <section className="limits-card">
            <div className="section-card-heading"><div><small>PLAN CAPACITY</small><h2>Workspace limits</h2></div><button onClick={() => setTab("plans")}>View plan details <ChevronRight size={16} /></button></div>
            <div className="limit-grid">
              <div><span>Dispatch users</span><strong>{summary.limits.dispatchUsers}</strong></div>
              <div><span>Company admins</span><strong>{summary.limits.companyAdmins}</strong></div>
              <div><span>Branches</span><strong>{summary.limits.branches}</strong></div>
              <div><span>Data retention</span><strong>{summary.limits.retentionDays} days</strong></div>
            </div>
          </section>

          <section className="billing-activity-card">
            <div className="section-card-heading"><div><small>RECENT ACTIVITY</small><h2>Billing timeline</h2></div><button onClick={() => setTab("history")}>View all <ChevronRight size={16} /></button></div>
            {summary.payments.length ? (
              <div className="billing-activity-list">
                {summary.payments.slice(0, 4).map((payment) => (
                  <div key={payment._id}>
                    <span className="activity-symbol"><CircleDollarSign size={18} /></span>
                    <div><strong>{human(payment.purpose)}</strong><small>{date(payment.createdAt)} · {human(payment.provider)}{payment.isTest ? " · Test" : ""}</small></div>
                    <div><strong>{money(payment.amount, payment.currency)}</strong><small>{human(payment.status)}</small></div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="billing-empty"><Clock3 size={22} /><span>Your payment and plan activity will appear here.</span></div>
            )}
          </section>
        </div>
      )}

      {tab === "plans" && (
        <section className="plans-section">
          <div className="plans-toolbar">
            <div><h2>Choose the right operating capacity</h2><p>Annual plans include predictable monthly request allowances.</p></div>
            <div className="period-toggle" role="group" aria-label="Billing period">
              <button className={period === "MONTHLY" ? "is-active" : ""} onClick={() => setPeriod("MONTHLY")}>Monthly</button>
              <button className={period === "ANNUAL" ? "is-active" : ""} onClick={() => setPeriod("ANNUAL")}>Annual <span>Save ~17%</span></button>
            </div>
          </div>

          <div className="plan-grid">
            {paidPlans.map((plan) => {
              const isCurrent =
                summary.subscriptionActivated &&
                plan._id === summary.plan._id;
              const isDowngrade = plan.sortOrder < currentSort;
              const price = plan.price;
              const unavailable =
                !paidPlansAvailable || (!plan.enterprise && !price);
              const features = Object.entries(plan.featureFlags).filter(([, enabled]) => enabled).slice(0, 7);
              return (
                <article className={`plan-card ${isCurrent ? "is-current" : ""} ${plan.code === "BUSINESS" ? "is-featured" : ""}`} key={plan._id}>
                  {plan.code === "BUSINESS" && <span className="popular-label">MOST POPULAR</span>}
                  <div className="plan-card-heading">
                    <div><h3>{plan.name}</h3>{isCurrent && <span>Current</span>}</div>
                    <p>{plan.description}</p>
                  </div>
                  <div className="plan-price">
                    {unavailable ? (
                      <><strong>Unavailable</strong><span>Not available in your market</span></>
                    ) : plan.enterprise ? (
                      <><strong>Custom</strong><span>Talk to our team</span></>
                    ) : !price ? (
                      <><strong>Unavailable</strong><span>Not available in your market</span></>
                    ) : (
                      <>
                        <strong>{money(period === "ANNUAL" ? price.annualAmount / 12 : price.monthlyAmount, price.currency)}</strong>
                        <span>/ month{period === "ANNUAL" ? ", billed annually" : ""}</span>
                      </>
                    )}
                  </div>
                  <div className="plan-capacity">
                    <strong>{plan.limits.monthlyRequests.toLocaleString()}</strong><span>tracking links / month</span>
                  </div>
                  <ul>
                    <li><Check size={16} /> {plan.limits.dispatchUsers} dispatch users</li>
                    <li><Check size={16} /> {plan.limits.branches} branches</li>
                    <li><Check size={16} /> {plan.limits.retentionDays}-day retention</li>
                    {features.map(([key]) => <li key={key}><Check size={16} /> {featureNames[key] ?? human(key)}</li>)}
                  </ul>
                  <button
                    className={`${isCurrent ? "plan-button is-current" : "plan-button"} ${unavailable ? "is-unavailable" : ""}`}
                    onClick={() => void choosePlan(plan)}
                    disabled={isCurrent || unavailable || busy === `plan-${plan._id}`}
                  >
                    {busy === `plan-${plan._id}` ? <LoaderCircle size={17} className="is-spinning" /> : unavailable ? <AlertCircle size={17} /> : isDowngrade ? <ArrowDownRight size={17} /> : <ArrowRight size={17} />}
                    {isCurrent ? "Current plan" : unavailable ? "Not available in your market" : plan.enterprise ? "Contact sales" : isDowngrade ? "Schedule downgrade" : "Choose plan"}
                  </button>
                </article>
              );
            })}
          </div>

          {summary.subscriptionActivated && (
          <div className="coupon-card">
            <span><TicketPercent size={22} /></span>
            <div>
              <h3>Have a promotional code?</h3>
              <p>{paidPlansAvailable ? "Choose a plan, then validate the code before checkout." : "Promotional codes can be used when paid billing launches in your market."}</p>
            </div>
            <div className="coupon-control">
              <input disabled={!paidPlansAvailable} value={coupon} onChange={(event) => { setCoupon(event.target.value.toUpperCase()); setValidCoupon(""); setCouponPlan(""); }} placeholder="ENTER CODE" aria-label="Promotional code" />
              <select disabled={!paidPlansAvailable} value={couponPlan} onChange={(event) => setCouponPlan(event.target.value)} aria-label="Plan for promotional code">
                <option value="">Choose plan</option>
                {paidPlans.filter((plan) => paidPlansAvailable && !plan.enterprise && plan.price).map((plan) => <option value={plan._id} key={plan._id}>{plan.name}</option>)}
              </select>
              <button disabled={!couponPlan || busy.startsWith("coupon-")} onClick={() => {
                const plan = paidPlans.find((item) => item._id === couponPlan);
                if (plan) void validateCoupon(plan);
              }}>
                {busy.startsWith("coupon-") ? <LoaderCircle size={17} className="is-spinning" /> : <Percent size={17} />} Apply
              </button>
            </div>
            {couponMessage && <p className={validCoupon ? "coupon-success" : "coupon-error"}>{couponMessage}</p>}
          </div>
          )}
        </section>
      )}

      {tab === "addons" && (
        <section className="addons-section">
          <div className="plans-toolbar"><div><h2>Add request capacity to an eligible base plan</h2><p>Purchased credits are used after your regular monthly allowance and expire automatically.</p></div></div>
          {paidPlansAvailable && !addOnPurchasesAvailable && (
            <div className="billing-notice addon-preview-notice" role="status">
              <PackagePlus size={19} />
              <div>
                <strong>Add-ons are locked for this plan</strong>
                <p>{addOnLockMessage}</p>
              </div>
            </div>
          )}
          {summary.addOnPacks.length ? (
            <div className="addon-grid">
              {summary.addOnPacks.map((pack) => (
                <article className="addon-card" key={pack._id}>
                  <span><PackagePlus size={23} /></span>
                  <small>REQUEST PACK</small>
                  <h3>+{pack.requests.toLocaleString()}</h3>
                  <p>{pack.name}</p>
                  <div><strong>{money(pack.price, pack.currency)}</strong><span>Expires in {pack.expiryDays} days</span></div>
                  <button onClick={() => void buyAddOn(pack)} disabled={!addOnPurchasesAvailable || busy === `addon-${pack._id}`}>
                    {busy === `addon-${pack._id}` ? <LoaderCircle size={17} className="is-spinning" /> : addOnPurchasesAvailable ? <Gift size={17} /> : <AlertCircle size={17} />}
                    {addOnPurchasesAvailable
                      ? "Buy pack"
                      : paidPlansAvailable
                        ? "Available on Business or higher"
                        : "Not available in your market"}
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="billing-empty large"><PackagePlus size={28} /><strong>{paidPlansAvailable ? "No add-on packs are available for this plan and currency." : "Add-on packs are not available in your market yet."}</strong></div>
          )}
          {summary.purchasedAddOns.length > 0 && (
            <div className="purchased-card">
              <div className="section-card-heading"><div><small>PURCHASED CREDITS</small><h2>Active request packs</h2></div></div>
              {summary.purchasedAddOns.map((pack) => (
                <div className="purchased-row" key={pack._id}>
                  <div>
                    <strong>
                      {pack.usable === false
                        ? "Unavailable on this plan"
                        : `${pack.requestsPurchased - pack.requestsUsed} remaining`}
                    </strong>
                    <span>
                      {pack.usable === false
                        ? addOnLockMessage
                        : `of ${pack.requestsPurchased.toLocaleString()} requests`}
                    </span>
                  </div>
                  <div><strong>{human(pack.status)}</strong><span>Expires {date(pack.expiresAt)}{pack.isTest ? " · Test" : ""}</span></div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "history" && (
        <section className="history-section">
          <div className="history-card">
            <div className="section-card-heading"><div><small>INVOICES</small><h2>Invoice history</h2></div><div className="section-card-actions"><span className="tax-label">Tax-ready, review required</span><Link href="/dashboard/billing/invoices">All invoices</Link></div></div>
            <div className="billing-table-wrap">
              <table className="billing-table">
                <thead><tr><th>Invoice</th><th>Plan</th><th>Date</th><th>Status</th><th>Amount</th><th /></tr></thead>
                <tbody>
                  {summary.invoices.map((invoice) => (
                    <tr key={invoice._id}>
                      <td><FileText size={16} /><strong>{invoice.invoiceNumber}</strong>{invoice.isTest && <span className="test-chip">TEST</span>}</td>
                      <td>{invoice.planName}</td>
                      <td>{date(invoice.createdAt)}</td>
                      <td><span className={`table-status status-${invoice.paymentStatus.toLowerCase()}`}>{human(invoice.paymentStatus)}</span></td>
                      <td>{money(invoice.total, invoice.currency)}</td>
                      <td><Link href={`/dashboard/billing/invoices/${invoice._id}`}>View <ChevronRight size={15} /></Link></td>
                    </tr>
                  ))}
                  {!summary.invoices.length && <tr><td colSpan={6} className="table-empty">No invoices have been created yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="tax-notice"><ShieldCheck size={15} /> {summary.taxNotice}</p>
          </div>

          <div className="history-card">
            <div className="section-card-heading"><div><small>TRANSACTIONS</small><h2>Payment history</h2></div></div>
            <div className="billing-table-wrap">
              <table className="billing-table">
                <thead><tr><th>Reference</th><th>Purpose</th><th>Provider</th><th>Date</th><th>Status</th><th>Amount</th></tr></thead>
                <tbody>
                  {summary.payments.map((payment) => (
                    <tr key={payment._id}>
                      <td><strong>{payment.transactionReference}</strong>{payment.isTest && <span className="test-chip">TEST</span>}</td>
                      <td>{human(payment.purpose)}</td><td>{human(payment.provider)}</td><td>{date(payment.createdAt)}</td>
                      <td><span className={`table-status status-${payment.status.toLowerCase()}`}>{human(payment.status)}</span></td>
                      <td>{money(payment.amount, payment.currency)}</td>
                    </tr>
                  ))}
                  {!summary.payments.length && <tr><td colSpan={6} className="table-empty">No payment activity yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {pendingTest && (
        <div className="modal-layer">
          <section className="app-modal billing-test-modal" role="dialog" aria-modal="true" aria-labelledby="test-title">
            <span className="test-modal-icon"><BadgeDollarSign size={27} /></span>
            <span className="test-mode-label">SIMULATED PAYMENT</span>
            <h2 id="test-title">Complete a safe test transaction?</h2>
            <p>This will activate <strong>{pendingTest.label}</strong> using test data only. No bank, card, Stripe, or Razorpay charge will occur.</p>
            {pendingTest.amount !== undefined && pendingTest.currency && (
              <div className="test-amount"><span>Test amount</span><strong>{money(pendingTest.amount, pendingTest.currency)}</strong></div>
            )}
            <div className="modal-actions">
              <button className="billing-secondary" onClick={() => setPendingTest(null)}>Back</button>
              <button className="billing-primary" onClick={() => void completeTestPayment()} disabled={busy === "test-payment"}>
                {busy === "test-payment" ? <LoaderCircle size={17} className="is-spinning" /> : <Check size={17} />} Complete test purchase
              </button>
            </div>
          </section>
        </div>
      )}

      {showCancel && (
        <div className="modal-layer">
          <section className="app-modal cancel-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
            <span className="cancel-icon"><XCircle size={25} /></span>
            <h2 id="cancel-title">Cancel subscription</h2>
            <p>The recommended option keeps access through the paid period. Existing location data remains subject to your retention policy.</p>
            <div className="cancel-options">
              <label><input type="radio" name="timing" checked={cancelTiming === "PERIOD_END"} onChange={() => setCancelTiming("PERIOD_END")} /><span><strong>At period end</strong><small>Keep access until {date(summary.subscription.currentPeriodEnd)}</small></span></label>
              <label><input type="radio" name="timing" checked={cancelTiming === "IMMEDIATE"} onChange={() => setCancelTiming("IMMEDIATE")} /><span><strong>Cancel immediately</strong><small>New tracking links stop now</small></span></label>
            </div>
            <label className="cancel-reason"><span>Reason (optional)</span><textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} maxLength={1000} placeholder="What could we improve?" /></label>
            <div className="modal-actions">
              <button className="billing-secondary" onClick={() => setShowCancel(false)}>Keep subscription</button>
              <button className="billing-danger" onClick={() => void cancel()} disabled={busy === "cancel"}>
                {busy === "cancel" ? <LoaderCircle size={17} className="is-spinning" /> : <XCircle size={17} />} Confirm cancellation
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
