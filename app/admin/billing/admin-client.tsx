"use client";

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  CalendarClock,
  Check,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Coins,
  DatabaseZap,
  Gauge,
  Gift,
  Globe2,
  Layers3,
  LoaderCircle,
  LogOut,
  MapPin,
  Menu,
  PackagePlus,
  Percent,
  Plus,
  ReceiptText,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  COUNTRIES,
  LAUNCH_MARKETS,
  getCountryName,
  getLaunchMarket,
} from "@/lib/countries";
import {
  countryToBillingRegion,
  defaultCurrencyForRegion,
} from "@/lib/billing/domain";
import { AdminTestTrackingTool } from "./test-tracking-tool";
import { InvoiceLiteAdmin } from "./invoice-lite-admin";

type Identifier = string;
type Dictionary<T> = Record<string, T>;

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
};

type PlanLimits = {
  monthlyRequests: number;
  yearlyPooledRequests?: number | null;
  companyAdmins: number;
  dispatchUsers: number;
  branches: number;
  retentionDays: number;
};

type Plan = {
  _id: Identifier;
  code: string;
  name: string;
  description: string;
  active: boolean;
  enterprise?: boolean;
  trialDays: number;
  limits: PlanLimits;
  featureFlags: Dictionary<boolean>;
  overage: {
    enabled: boolean;
    behavior: "HARD_LIMIT" | "SOFT_LIMIT";
    requiresApproval: boolean;
    rates: Dictionary<number>;
  };
  updatedAt?: string;
};

type PlanPrice = {
  _id: Identifier;
  planId: Identifier;
  region: BillingRegion;
  currency: Currency;
  monthlyAmount: number;
  annualAmount: number;
  taxInclusive: boolean;
  stripePriceIds?: { monthly?: string; annual?: string };
  razorpayPlanIds?: { monthly?: string; annual?: string };
};

type Company = {
  _id: Identifier;
  name: string;
  countryCode: string;
  countryName?: string;
  billingEmail: string;
  status: string;
  billingRegion: BillingRegion;
  billingCurrency?: Currency;
};

type Coupon = {
  _id: Identifier;
  code: string;
  description: string;
  type: string;
  discountValue: number;
  currency?: Currency;
  active: boolean;
  startDate: string;
  expiryDate: string;
  redemptions?: number;
};

type AddOnPack = {
  _id: Identifier;
  name: string;
  requests: number;
  price: number;
  currency: Currency;
  expiryDays: number;
  active: boolean;
  eligiblePlanIds: Identifier[];
};

type Catalog = {
  plans: Plan[];
  prices: PlanPrice[];
  coupons: Coupon[];
  addOnPacks: AddOnPack[];
  companies: Company[];
  purchasedAddOns: Array<Record<string, unknown>>;
};

type Subscription = {
  _id: Identifier;
  companyId: Identifier;
  companyName: string;
  country: string;
  planId: Identifier;
  planName: string;
  status: string;
  billingPeriod: string;
  currency: Currency;
  finalPayableAmount: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  renewalDate?: string;
  paymentStatus?: string;
  provider?: string;
  createdAt: string;
};

type Metrics = {
  monthlyRecurringRevenue: number;
  annualRecurringRevenue: number;
  activeSubscriptions: number;
  trialCompanies: number;
  trialToPaidConversion: number;
  cancelledSubscriptions: number;
  failedPayments: number;
  requestsConsumed: number;
  overageRevenue: number;
  addOnRevenue: number;
  upcomingRenewals: number;
  expiringTrials: number;
  pastDueAccounts: number;
  churnRate: number;
};

type MoneyBreakdown = { label: string; amount: number };

type MetricsPayload = {
  reportingCurrency: Currency | "MIXED";
  mixedCurrencyWarning: string | null;
  metrics: Metrics;
  recurringRevenueByCurrency: MoneyBreakdown[];
  revenueByPlan: MoneyBreakdown[];
  revenueByCountry: MoneyBreakdown[];
  revenueByCurrency: MoneyBreakdown[];
  subscriptions: Subscription[];
  plans: Plan[];
};

type Filters = {
  planId: string;
  country: string;
  currency: string;
  status: string;
  from: string;
  to: string;
};

type Message = { tone: "success" | "error" | "info"; text: string };

type RunAction = (
  key: string,
  task: () => Promise<unknown>,
  successMessage: string,
  refresh?: "all" | "catalog" | "metrics" | "none",
) => Promise<boolean>;

const CURRENCIES = ["INR", "USD", "CAD", "GBP", "EUR", "AED"] as const;
type Currency = (typeof CURRENCIES)[number];

type BillingRegion =
  | "INDIA"
  | "UNITED_STATES"
  | "CANADA"
  | "UNITED_KINGDOM"
  | "EUROPE"
  | "MIDDLE_EAST"
  | "OTHER";

const SUBSCRIPTION_STATUSES = [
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

const FEATURE_KEYS = [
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

const EMPTY_FILTERS: Filters = {
  planId: "",
  country: "",
  currency: "",
  status: "",
  from: "",
  to: "",
};

const DEFAULT_METRICS: Metrics = {
  monthlyRecurringRevenue: 0,
  annualRecurringRevenue: 0,
  activeSubscriptions: 0,
  trialCompanies: 0,
  trialToPaidConversion: 0,
  cancelledSubscriptions: 0,
  failedPayments: 0,
  requestsConsumed: 0,
  overageRevenue: 0,
  addOnRevenue: 0,
  upcomingRenewals: 0,
  expiringTrials: 0,
  pastDueAccounts: 0,
  churnRate: 0,
};

async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/billing/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | null;
  if (!response.ok || !payload?.ok || payload.data === undefined) {
    throw new Error(
      payload?.error?.message ||
        `The billing service returned ${response.status}.`,
    );
  }
  return payload.data;
}

function queryString(filters: Filters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDate(value?: string | Date | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(
    value,
  );
}

function formatPercent(value: number): string {
  return new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatMoney(value: number, currency: Currency | string): string {
  if (currency === "MIXED") return "Filter currency";
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function dateInput(daysFromToday = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromToday);
  return date.toISOString().slice(0, 10);
}

function optionalString(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  return value || undefined;
}

function numberValue(
  formData: FormData,
  name: string,
  options: { optional?: boolean } = {},
) {
  const raw = String(formData.get(name) ?? "").trim();
  if (!raw && options.optional) return undefined;
  return Number(raw);
}

function checkedValues(formData: FormData, name: string): string[] {
  return formData.getAll(name).map(String);
}

function BrandMark() {
  return (
    <span className="ln-admin-brand-mark" aria-hidden="true">
      <MapPin size={20} strokeWidth={2.4} />
    </span>
  );
}

function InlineLoader({ label = "Working" }: { label?: string }) {
  return (
    <>
      <LoaderCircle
        className="ln-admin-spinner"
        size={17}
        aria-hidden="true"
      />
      <span>{label}</span>
    </>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="ln-admin-section-heading">
      <div>
        <p className="ln-admin-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action}
    </header>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  meta,
  tone = "default",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  meta: string;
  tone?: "default" | "warning" | "success";
}) {
  return (
    <article className={`ln-admin-metric is-${tone}`}>
      <span className="ln-admin-metric-icon" aria-hidden="true">
        <Icon size={19} />
      </span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        <small>{meta}</small>
      </div>
    </article>
  );
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase().replaceAll("_", "-");
  return (
    <span className={`ln-admin-status is-${normalized}`}>
      <span aria-hidden="true" />
      {titleCase(value)}
    </span>
  );
}

function BreakdownCard({
  title,
  description,
  values,
  currency,
}: {
  title: string;
  description: string;
  values: MoneyBreakdown[];
  currency?: string;
}) {
  const maximum = Math.max(...values.map((item) => item.amount), 1);
  return (
    <article className="ln-admin-card ln-admin-breakdown">
      <div className="ln-admin-card-title">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <BarChart3 size={19} aria-hidden="true" />
      </div>
      {values.length === 0 ? (
        <div className="ln-admin-empty is-compact">
          <Activity size={22} aria-hidden="true" />
          <p>No completed revenue in this filter.</p>
        </div>
      ) : (
        <ul className="ln-admin-bars" aria-label={title}>
          {values.slice(0, 7).map((item) => (
            <li key={item.label}>
              <div>
                <span>{item.label}</span>
                <strong>
                  {currency
                    ? formatMoney(item.amount, currency)
                    : formatNumber(item.amount)}
                </strong>
              </div>
              <span className="ln-admin-bar-track" aria-hidden="true">
                <span
                  style={{
                    transform: `scaleX(${Math.max(
                      0.025,
                      item.amount / maximum,
                    )})`,
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`ln-admin-field ${className}`}>
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function CompanySelect({
  companies,
  name = "companyId",
  required = true,
  value,
  onChange,
}: {
  companies: Company[];
  name?: string;
  required?: boolean;
  value?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <select
      name={name}
      required={required}
      value={value}
      defaultValue={value === undefined ? "" : undefined}
      onChange={
        onChange ? (event) => onChange(event.currentTarget.value) : undefined
      }
    >
      <option value="">Select a company</option>
      {companies.map((company) => (
        <option key={company._id} value={company._id}>
          {company.name} ·{" "}
          {company.countryName ??
            getCountryName(company.countryCode) ??
            company.countryCode}
        </option>
      ))}
    </select>
  );
}

function PlanCheckboxes({
  plans,
  name = "eligiblePlanIds",
}: {
  plans: Plan[];
  name?: string;
}) {
  return (
    <div className="ln-admin-check-grid is-compact">
      {plans.map((plan) => (
        <label key={plan._id} className="ln-admin-check">
          <input type="checkbox" name={name} value={plan._id} />
          <span>
            <Check size={14} aria-hidden="true" />
          </span>
          {plan.name}
        </label>
      ))}
    </div>
  );
}

type PlanDraft = {
  name: string;
  description: string;
  active: boolean;
  trialDays: number;
  limits: PlanLimits;
  featureFlags: Dictionary<boolean>;
  overage: Plan["overage"];
  prices: PlanPrice[];
};

function planDraft(plan: Plan, prices: PlanPrice[]): PlanDraft {
  return {
    name: plan.name,
    description: plan.description,
    active: plan.active,
    trialDays: plan.trialDays,
    limits: { ...plan.limits },
    featureFlags: { ...(plan.featureFlags ?? {}) },
    overage: {
      enabled: Boolean(plan.overage?.enabled),
      behavior: plan.overage?.behavior ?? "HARD_LIMIT",
      requiresApproval: plan.overage?.requiresApproval ?? true,
      rates: { ...(plan.overage?.rates ?? {}) },
    },
    prices: prices.map((price) => ({
      ...price,
      stripePriceIds: { ...(price.stripePriceIds ?? {}) },
      razorpayPlanIds: { ...(price.razorpayPlanIds ?? {}) },
    })),
  };
}

function PlanEditorForm({
  plan,
  prices,
  busy,
  runAction,
}: {
  plan: Plan;
  prices: PlanPrice[];
  busy: boolean;
  runAction: RunAction;
}) {
  const [draft, setDraft] = useState(() => planDraft(plan, prices));

  const updateLimit = (key: keyof PlanLimits, value: number | null) => {
    setDraft((current) => ({
      ...current,
      limits: { ...current.limits, [key]: value },
    }));
  };

  const updatePrice = (
    id: string,
    changes: Partial<PlanPrice>,
  ) => {
    setDraft((current) => ({
      ...current,
      prices: current.prices.map((price) =>
        price._id === id ? { ...price, ...changes } : price,
      ),
    }));
  };

  const updateProviderPrice = (
    id: string,
    provider: "stripePriceIds" | "razorpayPlanIds",
    period: "monthly" | "annual",
    value: string,
  ) => {
    setDraft((current) => ({
      ...current,
      prices: current.prices.map((price) =>
        price._id === id
          ? {
              ...price,
              [provider]: {
                ...(price[provider] ?? {}),
                [period]: value,
              },
            }
          : price,
      ),
    }));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(
      `plan:${plan._id}`,
      () =>
        apiRequest("admin/plans", {
          method: "PATCH",
          body: JSON.stringify({
            planId: plan._id,
            name: draft.name,
            description: draft.description,
            active: draft.active,
            trialDays: draft.trialDays,
            limits: draft.limits,
            featureFlags: draft.featureFlags,
            overage: draft.overage,
            prices: draft.prices.map((price) => ({
              priceId: price._id,
              monthlyAmount: price.monthlyAmount,
              annualAmount: price.annualAmount,
              taxInclusive: price.taxInclusive,
              stripeMonthlyPriceId:
                price.stripePriceIds?.monthly || undefined,
              stripeAnnualPriceId:
                price.stripePriceIds?.annual || undefined,
              razorpayMonthlyPlanId:
                price.razorpayPlanIds?.monthly || undefined,
              razorpayAnnualPlanId:
                price.razorpayPlanIds?.annual || undefined,
            })),
          }),
        }),
      `${plan.name} was updated.`,
      "all",
    );
  };

  return (
    <form className="ln-admin-plan-editor" onSubmit={save}>
      <div className="ln-admin-form-grid">
        <Field label="Plan name">
          <input
            required
            value={draft.name}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                name: event.currentTarget.value,
              }))
            }
          />
        </Field>
        <Field label="Trial days">
          <input
            type="number"
            min="0"
            max="365"
            required
            value={draft.trialDays}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                trialDays: Number(event.currentTarget.value),
              }))
            }
          />
        </Field>
        <label className="ln-admin-switch-field">
          <span>
            <strong>Available for sale</strong>
            <small>Hidden plans remain assigned to existing accounts.</small>
          </span>
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                active: event.currentTarget.checked,
              }))
            }
          />
          <span className="ln-admin-switch" aria-hidden="true" />
        </label>
        <Field label="Description" className="is-wide">
          <textarea
            required
            minLength={10}
            maxLength={1_000}
            rows={3}
            value={draft.description}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                description: event.currentTarget.value,
              }))
            }
          />
        </Field>
      </div>

      <fieldset className="ln-admin-fieldset">
        <legend>Capacity and retention</legend>
        <p>These limits are enforced server-side for every company.</p>
        <div className="ln-admin-form-grid is-six">
          <Field label="Monthly requests">
            <input
              type="number"
              min="0"
              required
              value={draft.limits.monthlyRequests}
              onChange={(event) =>
                updateLimit("monthlyRequests", Number(event.currentTarget.value))
              }
            />
          </Field>
          <Field label="Yearly pooled">
            <input
              type="number"
              min="0"
              value={draft.limits.yearlyPooledRequests ?? ""}
              onChange={(event) =>
                updateLimit(
                  "yearlyPooledRequests",
                  event.currentTarget.value
                    ? Number(event.currentTarget.value)
                    : null,
                )
              }
            />
          </Field>
          <Field label="Company admins">
            <input
              type="number"
              min="1"
              required
              value={draft.limits.companyAdmins}
              onChange={(event) =>
                updateLimit("companyAdmins", Number(event.currentTarget.value))
              }
            />
          </Field>
          <Field label="Dispatch users">
            <input
              type="number"
              min="0"
              required
              value={draft.limits.dispatchUsers}
              onChange={(event) =>
                updateLimit("dispatchUsers", Number(event.currentTarget.value))
              }
            />
          </Field>
          <Field label="Branches">
            <input
              type="number"
              min="1"
              required
              value={draft.limits.branches}
              onChange={(event) =>
                updateLimit("branches", Number(event.currentTarget.value))
              }
            />
          </Field>
          <Field label="Retention days">
            <input
              type="number"
              min="1"
              max="3650"
              required
              value={draft.limits.retentionDays}
              onChange={(event) =>
                updateLimit("retentionDays", Number(event.currentTarget.value))
              }
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="ln-admin-fieldset">
        <legend>Feature entitlements</legend>
        <p>Checked features become available while the subscription has access.</p>
        <div className="ln-admin-check-grid">
          {FEATURE_KEYS.map((feature) => (
            <label key={feature} className="ln-admin-check">
              <input
                type="checkbox"
                checked={Boolean(draft.featureFlags[feature])}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    featureFlags: {
                      ...current.featureFlags,
                      [feature]: event.currentTarget.checked,
                    },
                  }))
                }
              />
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              {titleCase(feature)}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="ln-admin-fieldset">
        <legend>Overage policy</legend>
        <div className="ln-admin-form-grid">
          <label className="ln-admin-switch-field">
            <span>
              <strong>Allow overage</strong>
              <small>Billing approval may still be required.</small>
            </span>
            <input
              type="checkbox"
              checked={draft.overage.enabled}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  overage: {
                    ...current.overage,
                    enabled: event.currentTarget.checked,
                  },
                }))
              }
            />
            <span className="ln-admin-switch" aria-hidden="true" />
          </label>
          <Field label="Limit behavior">
            <select
              value={draft.overage.behavior}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  overage: {
                    ...current.overage,
                    behavior: event.currentTarget.value as
                      | "HARD_LIMIT"
                      | "SOFT_LIMIT",
                  },
                }))
              }
            >
              <option value="HARD_LIMIT">Hard limit</option>
              <option value="SOFT_LIMIT">Soft limit</option>
            </select>
          </Field>
          <label className="ln-admin-switch-field">
            <span>
              <strong>Require company approval</strong>
              <small>Prevents automatic overage charges.</small>
            </span>
            <input
              type="checkbox"
              checked={draft.overage.requiresApproval}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  overage: {
                    ...current.overage,
                    requiresApproval: event.currentTarget.checked,
                  },
                }))
              }
            />
            <span className="ln-admin-switch" aria-hidden="true" />
          </label>
        </div>
        <div className="ln-admin-currency-rates">
          {CURRENCIES.map((currency) => (
            <Field key={currency} label={`${currency} / request`}>
              <input
                type="number"
                min="0"
                step="0.01"
                value={draft.overage.rates[currency] ?? ""}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    overage: {
                      ...current.overage,
                      rates: {
                        ...current.overage.rates,
                        [currency]: Number(event.currentTarget.value || 0),
                      },
                    },
                  }))
                }
              />
            </Field>
          ))}
        </div>
      </fieldset>

      <fieldset className="ln-admin-fieldset">
        <legend>Regional pricing</legend>
        <p>
          Amounts are stored in the major currency unit (for example, USD 9
          or INR 499). Tax
          inclusion is a presentation setting, not a tax-compliance
          certification. Changing an amount requires a new matching provider
          price or plan ID; unchanged IDs are cleared to prevent stale charges.
        </p>
        {draft.prices.length === 0 ? (
          <div className="ln-admin-empty is-compact">
            <Globe2 size={22} aria-hidden="true" />
            <p>No regional price records exist for this plan.</p>
          </div>
        ) : (
          <div className="ln-admin-price-list">
            {draft.prices.map((price) => (
              <details key={price._id} className="ln-admin-price-row">
                <summary>
                  <span>
                    <strong>{titleCase(price.region)}</strong>
                    <small>{price.currency}</small>
                  </span>
                  <span>
                    {formatMoney(price.monthlyAmount, price.currency)} / month
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <div className="ln-admin-form-grid">
                  <Field label={`Monthly (${price.currency})`}>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={price.monthlyAmount}
                      onChange={(event) =>
                        updatePrice(price._id, {
                          monthlyAmount: Number(event.currentTarget.value),
                        })
                      }
                    />
                  </Field>
                  <Field label={`Annual (${price.currency})`}>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={price.annualAmount}
                      onChange={(event) =>
                        updatePrice(price._id, {
                          annualAmount: Number(event.currentTarget.value),
                        })
                      }
                    />
                  </Field>
                  <label className="ln-admin-switch-field">
                    <span>
                      <strong>Tax included</strong>
                      <small>Enable only after regional review.</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={price.taxInclusive}
                      onChange={(event) =>
                        updatePrice(price._id, {
                          taxInclusive: event.currentTarget.checked,
                        })
                      }
                    />
                    <span className="ln-admin-switch" aria-hidden="true" />
                  </label>
                  <Field label="Stripe monthly price ID">
                    <input
                      value={price.stripePriceIds?.monthly ?? ""}
                      onChange={(event) =>
                        updateProviderPrice(
                          price._id,
                          "stripePriceIds",
                          "monthly",
                          event.currentTarget.value,
                        )
                      }
                    />
                  </Field>
                  <Field label="Stripe annual price ID">
                    <input
                      value={price.stripePriceIds?.annual ?? ""}
                      onChange={(event) =>
                        updateProviderPrice(
                          price._id,
                          "stripePriceIds",
                          "annual",
                          event.currentTarget.value,
                        )
                      }
                    />
                  </Field>
                  <Field label="Razorpay monthly plan ID">
                    <input
                      value={price.razorpayPlanIds?.monthly ?? ""}
                      onChange={(event) =>
                        updateProviderPrice(
                          price._id,
                          "razorpayPlanIds",
                          "monthly",
                          event.currentTarget.value,
                        )
                      }
                    />
                  </Field>
                  <Field label="Razorpay annual plan ID">
                    <input
                      value={price.razorpayPlanIds?.annual ?? ""}
                      onChange={(event) =>
                        updateProviderPrice(
                          price._id,
                          "razorpayPlanIds",
                          "annual",
                          event.currentTarget.value,
                        )
                      }
                    />
                  </Field>
                </div>
              </details>
            ))}
          </div>
        )}
      </fieldset>

      <div className="ln-admin-form-actions">
        <p>
          Changes take effect for entitlement checks immediately. Existing
          invoices are not rewritten.
        </p>
        <button className="ln-admin-button is-primary" disabled={busy}>
          {busy ? (
            <InlineLoader label="Saving plan" />
          ) : (
            <>
              <Save size={17} aria-hidden="true" />
              Save plan
            </>
          )}
        </button>
      </div>
    </form>
  );
}

function PlanConfiguration({
  catalog,
  busyKey,
  runAction,
}: {
  catalog: Catalog;
  busyKey: string;
  runAction: RunAction;
}) {
  const [selectedPlanId, setSelectedPlanId] = useState(
    catalog.plans[0]?._id ?? "",
  );
  const selected =
    catalog.plans.find((plan) => plan._id === selectedPlanId) ??
    catalog.plans[0];
  const prices = selected
    ? catalog.prices.filter((price) => String(price.planId) === selected._id)
    : [];

  if (!selected) {
    return (
      <div className="ln-admin-empty">
        <Layers3 size={28} aria-hidden="true" />
        <h3>No plans configured</h3>
        <p>Seed the default catalog to create the Locate Now plan set.</p>
      </div>
    );
  }

  return (
    <div className="ln-admin-card ln-admin-plan-card">
      <div className="ln-admin-plan-toolbar">
        <div>
          <p className="ln-admin-eyebrow">Catalog control</p>
          <h3>Plan configuration</h3>
        </div>
        <Field label="Editing plan">
          <select
            value={selected._id}
            onChange={(event) => setSelectedPlanId(event.currentTarget.value)}
          >
            {catalog.plans.map((plan) => (
              <option key={plan._id} value={plan._id}>
                {plan.name} · {plan.code}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <PlanEditorForm
        key={`${selected._id}-${selected.updatedAt ?? ""}`}
        plan={selected}
        prices={prices}
        busy={busyKey === `plan:${selected._id}`}
        runAction={runAction}
      />
    </div>
  );
}

function CouponWorkspace({
  catalog,
  busy,
  runAction,
}: {
  catalog: Catalog;
  busy: boolean;
  runAction: RunAction;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const success = await runAction(
      "coupon:create",
      () =>
        apiRequest("admin/coupons", {
          method: "POST",
          body: JSON.stringify({
            code: String(data.get("code") ?? "").toUpperCase(),
            description: String(data.get("description") ?? ""),
            type: String(data.get("type")),
            eligiblePlanIds: checkedValues(data, "eligiblePlanIds"),
            eligibleBillingPeriods: checkedValues(data, "billingPeriods"),
            currency: optionalString(data, "currency"),
            discountValue: numberValue(data, "discountValue"),
            maximumRedemptions: numberValue(data, "maximumRedemptions", {
              optional: true,
            }),
            startDate: String(data.get("startDate")),
            expiryDate: String(data.get("expiryDate")),
            perCompanyUsageLimit: numberValue(data, "perCompanyUsageLimit"),
            newCustomersOnly: data.get("newCustomersOnly") === "on",
            active: data.get("active") === "on",
            recurringCycles: numberValue(data, "recurringCycles", {
              optional: true,
            }),
          }),
        }),
      "Coupon created.",
      "catalog",
    );
    if (success) form.reset();
  };

  return (
    <article className="ln-admin-card">
      <div className="ln-admin-card-title">
        <div>
          <h3>Create coupon</h3>
          <p>Issue a controlled promotion with explicit eligibility.</p>
        </div>
        <Gift size={20} aria-hidden="true" />
      </div>
      <form className="ln-admin-stack-form" onSubmit={submit}>
        <div className="ln-admin-form-grid">
          <Field label="Coupon code">
            <input
              name="code"
              required
              minLength={2}
              maxLength={64}
              pattern="[A-Za-z0-9_-]+"
              placeholder="WELCOME20"
            />
          </Field>
          <Field label="Benefit type">
            <select name="type" defaultValue="PERCENTAGE">
              <option value="PERCENTAGE">Percentage</option>
              <option value="FIXED_AMOUNT">Fixed amount</option>
              <option value="TRIAL_EXTENSION">Trial extension</option>
              <option value="REQUEST_CREDITS">Request credits</option>
              <option value="ONE_TIME">One-time</option>
              <option value="RECURRING">Recurring</option>
            </select>
          </Field>
          <Field label="Benefit value">
            <input
              name="discountValue"
              type="number"
              min="0"
              step="0.01"
              required
            />
          </Field>
          <Field label="Currency" hint="Required for fixed monetary discounts.">
            <select name="currency" defaultValue="">
              <option value="">Not currency-specific</option>
              {CURRENCIES.map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </Field>
          <Field label="Starts">
            <input
              name="startDate"
              type="date"
              required
              defaultValue={dateInput()}
            />
          </Field>
          <Field label="Expires">
            <input
              name="expiryDate"
              type="date"
              required
              defaultValue={dateInput(30)}
            />
          </Field>
          <Field label="Max redemptions">
            <input name="maximumRedemptions" type="number" min="1" />
          </Field>
          <Field label="Uses per company">
            <input
              name="perCompanyUsageLimit"
              type="number"
              min="1"
              required
              defaultValue="1"
            />
          </Field>
          <Field label="Recurring cycles">
            <input name="recurringCycles" type="number" min="1" />
          </Field>
          <Field label="Description" className="is-wide">
            <textarea
              name="description"
              required
              minLength={3}
              maxLength={1_000}
              rows={3}
              placeholder="Internal and customer-facing reason for this offer."
            />
          </Field>
        </div>
        <fieldset className="ln-admin-fieldset is-quiet">
          <legend>Eligible plans</legend>
          <PlanCheckboxes plans={catalog.plans} />
        </fieldset>
        <fieldset className="ln-admin-fieldset is-quiet">
          <legend>Billing periods</legend>
          <div className="ln-admin-check-grid is-compact">
            {["MONTHLY", "ANNUAL"].map((period) => (
              <label key={period} className="ln-admin-check">
                <input
                  type="checkbox"
                  name="billingPeriods"
                  value={period}
                  defaultChecked
                />
                <span>
                  <Check size={14} aria-hidden="true" />
                </span>
                {titleCase(period)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="ln-admin-inline-checks">
          <label>
            <input type="checkbox" name="newCustomersOnly" /> New customers only
          </label>
          <label>
            <input type="checkbox" name="active" defaultChecked /> Active now
          </label>
        </div>
        <button className="ln-admin-button is-primary" disabled={busy}>
          {busy ? (
            <InlineLoader label="Creating" />
          ) : (
            <>
              <Plus size={17} aria-hidden="true" />
              Create coupon
            </>
          )}
        </button>
      </form>

      <div className="ln-admin-record-list">
        <h4>Recent coupons</h4>
        {catalog.coupons.length === 0 ? (
          <p className="ln-admin-muted">No coupons configured.</p>
        ) : (
          catalog.coupons.slice(0, 8).map((coupon) => (
            <div key={coupon._id}>
              <span>
                <strong>{coupon.code}</strong>
                <small>{coupon.description}</small>
              </span>
              <span>
                <StatusBadge value={coupon.active ? "ACTIVE" : "INACTIVE"} />
                <small>Ends {formatDate(coupon.expiryDate)}</small>
              </span>
            </div>
          ))
        )}
      </div>
    </article>
  );
}

function AddOnWorkspace({
  catalog,
  busyKey,
  runAction,
}: {
  catalog: Catalog;
  busyKey: string;
  runAction: RunAction;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const success = await runAction(
      "addon:create",
      () =>
        apiRequest("admin/add-ons", {
          method: "POST",
          body: JSON.stringify({
            name: String(data.get("name")),
            requests: numberValue(data, "requests"),
            price: numberValue(data, "price"),
            currency: String(data.get("currency")),
            expiryDays: numberValue(data, "expiryDays"),
            eligiblePlanIds: checkedValues(data, "eligiblePlanIds"),
            active: data.get("active") === "on",
          }),
        }),
      "Add-on pack created.",
      "catalog",
    );
    if (success) form.reset();
  };

  const toggle = async (pack: AddOnPack) => {
    await runAction(
      `addon:${pack._id}`,
      () =>
        apiRequest("admin/add-ons", {
          method: "PATCH",
          body: JSON.stringify({
            packId: pack._id,
            active: !pack.active,
          }),
        }),
      `${pack.name} is now ${pack.active ? "inactive" : "active"}.`,
      "catalog",
    );
  };

  return (
    <article className="ln-admin-card">
      <div className="ln-admin-card-title">
        <div>
          <h3>Add-on packs</h3>
          <p>Sell request capacity without changing the base plan.</p>
        </div>
        <PackagePlus size={20} aria-hidden="true" />
      </div>
      <form className="ln-admin-stack-form" onSubmit={submit}>
        <div className="ln-admin-form-grid">
          <Field label="Pack name">
            <input name="name" required minLength={2} maxLength={120} />
          </Field>
          <Field label="Requests">
            <input name="requests" type="number" min="1" required />
          </Field>
          <Field label="Price">
            <input
              name="price"
              type="number"
              min="0"
              step="0.01"
              required
            />
          </Field>
          <Field label="Currency">
            <select name="currency" defaultValue="USD">
              {CURRENCIES.map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </Field>
          <Field label="Expires after days">
            <input
              name="expiryDays"
              type="number"
              min="1"
              max="3650"
              defaultValue="365"
              required
            />
          </Field>
        </div>
        <fieldset className="ln-admin-fieldset is-quiet">
          <legend>Eligible plans</legend>
          <PlanCheckboxes plans={catalog.plans} />
        </fieldset>
        <label className="ln-admin-simple-check">
          <input name="active" type="checkbox" defaultChecked />
          Make this pack available immediately
        </label>
        <button
          className="ln-admin-button is-primary"
          disabled={busyKey === "addon:create"}
        >
          {busyKey === "addon:create" ? (
            <InlineLoader label="Creating" />
          ) : (
            <>
              <Plus size={17} aria-hidden="true" />
              Create add-on
            </>
          )}
        </button>
      </form>
      <div className="ln-admin-record-list">
        <h4>Configured packs</h4>
        {catalog.addOnPacks.length === 0 ? (
          <p className="ln-admin-muted">No add-on packs configured.</p>
        ) : (
          catalog.addOnPacks.map((pack) => (
            <div key={pack._id}>
              <span>
                <strong>{pack.name}</strong>
                <small>
                  {formatNumber(pack.requests)} requests ·{" "}
                  {formatMoney(pack.price, pack.currency)} · {pack.expiryDays}{" "}
                  days
                </small>
              </span>
              <button
                type="button"
                className="ln-admin-button is-small is-secondary"
                disabled={busyKey === `addon:${pack._id}`}
                onClick={() => void toggle(pack)}
              >
                {busyKey === `addon:${pack._id}` ? (
                  <InlineLoader label="Updating" />
                ) : pack.active ? (
                  <>
                    <X size={15} aria-hidden="true" />
                    Deactivate
                  </>
                ) : (
                  <>
                    <Check size={15} aria-hidden="true" />
                    Activate
                  </>
                )}
              </button>
            </div>
          ))
        )}
      </div>
    </article>
  );
}

function ManualSubscriptionForm({
  catalog,
  busy,
  runAction,
}: {
  catalog: Catalog;
  busy: boolean;
  runAction: RunAction;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const success = await runAction(
      "manual:subscription",
      () =>
        apiRequest("admin/manual-subscriptions", {
          method: "POST",
          body: JSON.stringify({
            companyId: String(data.get("companyId")),
            planId: String(data.get("planId")),
            currency: String(data.get("currency")),
            customPrice: numberValue(data, "customPrice"),
            startDate: String(data.get("startDate")),
            expiryDate: String(data.get("expiryDate")),
            requestLimit: numberValue(data, "requestLimit", { optional: true }),
            companyAdminLimit: numberValue(data, "companyAdminLimit", {
              optional: true,
            }),
            dispatchUserLimit: numberValue(data, "dispatchUserLimit", {
              optional: true,
            }),
            branchLimit: numberValue(data, "branchLimit", { optional: true }),
            enabledFeatures: checkedValues(data, "enabledFeatures"),
            paymentStatus: String(data.get("paymentStatus")),
            internalNotes: optionalString(data, "internalNotes"),
          }),
        }),
      "Manual subscription activated.",
      "all",
    );
    if (success) form.reset();
  };

  return (
    <form className="ln-admin-stack-form" onSubmit={submit}>
      <div className="ln-admin-form-grid">
        <Field label="Company">
          <CompanySelect companies={catalog.companies} />
        </Field>
        <Field label="Plan">
          <select name="planId" required defaultValue="">
            <option value="">Select a plan</option>
            {catalog.plans.map((plan) => (
              <option key={plan._id} value={plan._id}>
                {plan.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Currency">
          <select name="currency" defaultValue="USD">
            {CURRENCIES.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        </Field>
        <Field label="Agreed price">
          <input
            name="customPrice"
            type="number"
            min="0"
            step="0.01"
            required
          />
        </Field>
        <Field label="Starts">
          <input
            name="startDate"
            type="date"
            defaultValue={dateInput()}
            required
          />
        </Field>
        <Field label="Expires">
          <input
            name="expiryDate"
            type="date"
            defaultValue={dateInput(365)}
            required
          />
        </Field>
        <Field label="Payment status">
          <input
            name="paymentStatus"
            defaultValue="PENDING"
            minLength={2}
            maxLength={50}
            required
          />
        </Field>
      </div>
      <details className="ln-admin-inline-disclosure">
        <summary>
          <SlidersHorizontal size={17} aria-hidden="true" />
          Optional capacity overrides
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className="ln-admin-form-grid">
          <Field label="Request limit">
            <input name="requestLimit" type="number" min="0" />
          </Field>
          <Field label="Company admins">
            <input name="companyAdminLimit" type="number" min="1" />
          </Field>
          <Field label="Dispatch users">
            <input name="dispatchUserLimit" type="number" min="0" />
          </Field>
          <Field label="Branches">
            <input name="branchLimit" type="number" min="1" />
          </Field>
        </div>
        <fieldset className="ln-admin-fieldset is-quiet">
          <legend>Manual feature grants</legend>
          <div className="ln-admin-check-grid">
            {FEATURE_KEYS.map((feature) => (
              <label key={feature} className="ln-admin-check">
                <input
                  type="checkbox"
                  name="enabledFeatures"
                  value={feature}
                />
                <span>
                  <Check size={14} aria-hidden="true" />
                </span>
                {titleCase(feature)}
              </label>
            ))}
          </div>
        </fieldset>
      </details>
      <Field
        label="Internal notes"
        hint="Visible to Super Admins only; never shown on an invoice."
      >
        <textarea
          name="internalNotes"
          rows={3}
          maxLength={5_000}
        />
      </Field>
      <button className="ln-admin-button is-primary" disabled={busy}>
        {busy ? (
          <InlineLoader label="Activating" />
        ) : (
          <>
            <ShieldCheck size={17} aria-hidden="true" />
            Activate subscription
          </>
        )}
      </button>
    </form>
  );
}

function ManualPaymentForm({
  catalog,
  busy,
  runAction,
}: {
  catalog: Catalog;
  busy: boolean;
  runAction: RunAction;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const success = await runAction(
      "manual:payment",
      () =>
        apiRequest("admin/manual-payments", {
          method: "POST",
          body: JSON.stringify({
            companyId: String(data.get("companyId")),
            subscriptionId: optionalString(data, "subscriptionId"),
            method: String(data.get("method")),
            paymentReference: String(data.get("paymentReference")),
            proofReference: optionalString(data, "proofReference"),
            paymentDate: String(data.get("paymentDate")),
            amount: numberValue(data, "amount"),
            currency: String(data.get("currency")),
            status: String(data.get("status")),
            internalNotes: optionalString(data, "internalNotes"),
          }),
        }),
      "Offline payment recorded.",
      "all",
    );
    if (success) form.reset();
  };

  return (
    <form className="ln-admin-stack-form" onSubmit={submit}>
      <div className="ln-admin-callout is-warning">
        <AlertTriangle size={19} aria-hidden="true" />
        <p>
          Approve only after matching the amount, payer, and proof against the
          settlement account. This record can affect subscription access.
        </p>
      </div>
      <div className="ln-admin-form-grid">
        <Field label="Company">
          <CompanySelect companies={catalog.companies} />
        </Field>
        <Field
          label="Subscription ID"
          hint="Optional; leave blank to use the current company subscription."
        >
          <input
            name="subscriptionId"
            pattern="[a-fA-F0-9]{24}"
            maxLength={24}
          />
        </Field>
        <Field label="Payment method">
          <select name="method" defaultValue="BANK_TRANSFER">
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
            <option value="CHEQUE">Cheque</option>
            <option value="MANUAL_INVOICE">Manual invoice</option>
            <option value="OTHER">Other</option>
          </select>
        </Field>
        <Field label="Status">
          <select name="status" defaultValue="PENDING">
            <option value="PENDING">Pending review</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </Field>
        <Field label="Reference">
          <input
            name="paymentReference"
            required
            minLength={2}
            maxLength={200}
          />
        </Field>
        <Field label="Proof URL or document ID">
          <input name="proofReference" maxLength={1_000} />
        </Field>
        <Field label="Payment date">
          <input
            name="paymentDate"
            type="date"
            defaultValue={dateInput()}
            required
          />
        </Field>
        <Field label="Amount">
          <input
            name="amount"
            type="number"
            min="0"
            step="0.01"
            required
          />
        </Field>
        <Field label="Currency">
          <select name="currency" defaultValue="USD">
            {CURRENCIES.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        </Field>
        <Field label="Internal notes" className="is-wide">
          <textarea name="internalNotes" rows={3} maxLength={5_000} />
        </Field>
      </div>
      <button className="ln-admin-button is-primary" disabled={busy}>
        {busy ? (
          <InlineLoader label="Recording" />
        ) : (
          <>
            <ReceiptText size={17} aria-hidden="true" />
            Record payment
          </>
        )}
      </button>
    </form>
  );
}

function UsageAdjustmentForm({
  companies,
  busy,
  runAction,
}: {
  companies: Company[];
  busy: boolean;
  runAction: RunAction;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const adjustment = numberValue(data, "adjustment");
    if (adjustment === 0) return;
    const success = await runAction(
      "manual:usage",
      () =>
        apiRequest("admin/usage-adjustments", {
          method: "POST",
          body: JSON.stringify({
            companyId: String(data.get("companyId")),
            adjustment,
            reason: String(data.get("reason")),
          }),
        }),
      "Usage allowance adjusted.",
      "all",
    );
    if (success) form.reset();
  };

  return (
    <form className="ln-admin-stack-form" onSubmit={submit}>
      <div className="ln-admin-form-grid">
        <Field label="Company">
          <CompanySelect companies={companies} />
        </Field>
        <Field
          label="Request adjustment"
          hint="Use a positive number to add capacity or negative to remove it."
        >
          <input
            name="adjustment"
            type="number"
            min="-1000000"
            max="1000000"
            required
          />
        </Field>
        <Field label="Reason" className="is-wide">
          <textarea
            name="reason"
            rows={3}
            required
            minLength={3}
            maxLength={1_000}
          />
        </Field>
      </div>
      <button className="ln-admin-button is-primary" disabled={busy}>
        {busy ? (
          <InlineLoader label="Adjusting" />
        ) : (
          <>
            <Gauge size={17} aria-hidden="true" />
            Apply adjustment
          </>
        )}
      </button>
    </form>
  );
}

function CompanyProfileForm({
  companies,
  busy,
  runAction,
}: {
  companies: Company[];
  busy: boolean;
  runAction: RunAction;
}) {
  const [companyId, setCompanyId] = useState("");
  const selected = companies.find((company) => company._id === companyId);
  const [countryCode, setCountryCode] = useState("");
  const launchMarket = getLaunchMarket(countryCode);
  const derivedRegion = countryCode
    ? (countryToBillingRegion(countryCode) as BillingRegion)
    : "OTHER";
  const derivedCurrency = countryCode
    ? (defaultCurrencyForRegion(derivedRegion) as Currency)
    : "USD";

  const selectCompany = (value: string) => {
    setCompanyId(value);
    const company = companies.find((candidate) => candidate._id === value);
    setCountryCode(company?.countryCode ?? "");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const reviewStatus = String(data.get("taxReviewStatus") ?? "");
    const success = await runAction(
      "company:profile",
      () =>
        apiRequest("admin/company-profile", {
          method: "POST",
          body: JSON.stringify({
            companyId,
            countryCode,
            billingAddress: optionalString(data, "billingAddress"),
            taxIdentificationNumber: optionalString(
              data,
              "taxIdentificationNumber",
            ),
            ...(reviewStatus
              ? { taxConfigurationReviewed: reviewStatus === "reviewed" }
              : {}),
          }),
        }),
      "Company billing profile updated.",
      "all",
    );
    if (success) form.reset();
  };

  return (
    <form className="ln-admin-stack-form" onSubmit={submit}>
      <div className="ln-admin-callout is-warning">
        <AlertTriangle size={19} aria-hidden="true" />
        <p>
          Billing country controls catalog region and currency. Existing
          payments and invoices retain their original currency; an active paid
          subscription must be migrated before its currency can change.
        </p>
      </div>
      <div className="ln-admin-form-grid">
        <Field label="Company">
          <CompanySelect
            companies={companies}
            value={companyId}
            onChange={selectCompany}
          />
        </Field>
        <Field label="Billing country">
          <select
            name="countryCode"
            value={countryCode}
            onChange={(event) => setCountryCode(event.currentTarget.value)}
            required
          >
            <option value="" disabled>
              Select a country
            </option>
            <optgroup label="Local pricing available">
              {LAUNCH_MARKETS.map((market) => (
                <option key={market.code} value={market.code}>
                  {market.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="All other countries">
              {COUNTRIES.filter(
                (country) =>
                  !LAUNCH_MARKETS.some(
                    (market) => market.code === country.code,
                  ),
              ).map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
        <Field label="Derived billing region">
          <input
            aria-readonly="true"
            readOnly
            value={countryCode ? titleCase(derivedRegion) : "Select a country"}
          />
        </Field>
        <Field label="Derived currency">
          <input
            aria-readonly="true"
            readOnly
            value={countryCode ? derivedCurrency : "Select a country"}
          />
        </Field>
        <Field label="Tax review status">
          <select name="taxReviewStatus" defaultValue="">
            <option value="">Leave unchanged</option>
            <option value="reviewed">Reviewed by a qualified owner</option>
            <option value="not-reviewed">Not reviewed</option>
          </select>
        </Field>
        <Field
          label="Billing address"
          hint="Leave blank to retain the current value."
          className="is-wide"
        >
          <textarea name="billingAddress" rows={3} maxLength={2_000} />
        </Field>
        <Field
          label="Tax identification number"
          hint="Leave blank to retain the current value."
        >
          <input name="taxIdentificationNumber" maxLength={120} />
        </Field>
      </div>
      {selected ? (
        <p className="ln-admin-context-note">
          {launchMarket
            ? `New catalog assignment: ${getCountryName(countryCode)} · ${derivedCurrency}`
            : `${getCountryName(countryCode) ?? countryCode} can use the free trial; paid plans are not launched in this market yet.`}
        </p>
      ) : null}
      <button
        className="ln-admin-button is-primary"
        disabled={busy || !companyId || !countryCode}
      >
        {busy ? (
          <InlineLoader label="Updating" />
        ) : (
          <>
            <Globe2 size={17} aria-hidden="true" />
            Update billing profile
          </>
        )}
      </button>
    </form>
  );
}

function OperationDisclosure({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <details className="ln-admin-operation">
      <summary>
        <span className="ln-admin-operation-icon">
          <Icon size={19} aria-hidden="true" />
        </span>
        <span>
          <strong>{title}</strong>
          <small>{description}</small>
        </span>
        <ChevronDown size={19} aria-hidden="true" />
      </summary>
      <div className="ln-admin-operation-body">{children}</div>
    </details>
  );
}

export function AdminBillingClient({
  admin,
  testMode,
}: {
  admin: { fullName: string; email: string };
  testMode: boolean;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [metricsPayload, setMetricsPayload] = useState<MetricsPayload | null>(
    null,
  );
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] =
    useState<Filters>(EMPTY_FILTERS);
  const [initialLoading, setInitialLoading] = useState(true);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadCatalog = useCallback(async () => {
    const data = await apiRequest<Catalog>("admin/catalog");
    setCatalog(data);
  }, []);

  const loadMetrics = useCallback(async (nextFilters: Filters) => {
    setMetricsLoading(true);
    try {
      const data = await apiRequest<MetricsPayload>(
        `admin/metrics${queryString(nextFilters)}`,
      );
      setMetricsPayload(data);
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  const refreshAll = useCallback(
    async (nextFilters = appliedFilters) => {
      await Promise.all([loadCatalog(), loadMetrics(nextFilters)]);
    },
    [appliedFilters, loadCatalog, loadMetrics],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<Catalog>("admin/catalog"),
      apiRequest<MetricsPayload>("admin/metrics"),
    ])
      .then(([catalogData, metricsData]) => {
        if (!active) return;
        setCatalog(catalogData);
        setMetricsPayload(metricsData);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMessage({
          tone: "error",
          text:
            error instanceof Error
              ? error.message
              : "Billing data could not be loaded.",
        });
      })
      .finally(() => {
        if (active) setInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runAction: RunAction = async (
    key,
    task,
    successMessage,
    refresh = "all",
  ) => {
    setBusyKey(key);
    setMessage(null);
    try {
      await task();
      if (refresh === "all") await refreshAll();
      if (refresh === "catalog") await loadCatalog();
      if (refresh === "metrics") await loadMetrics(appliedFilters);
      setMessage({ tone: "success", text: successMessage });
      return true;
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error ? error.message : "The action could not finish.",
      });
      return false;
    } finally {
      setBusyKey("");
    }
  };

  const applyFilters = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedFilters(filters);
    setMessage(null);
    try {
      await loadMetrics(filters);
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error ? error.message : "Metrics could not be loaded.",
      });
    }
  };

  const clearFilters = async () => {
    setFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setMessage(null);
    try {
      await loadMetrics(EMPTY_FILTERS);
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error ? error.message : "Metrics could not be loaded.",
      });
    }
  };

  const logout = async () => {
    setBusyKey("logout");
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  };

  const seedDefaults = async () => {
    if (
      !window.confirm(
        "Reconcile the default billing catalog? This updates launch prices, add-on packs, and current free-trial allowances.",
      )
    ) {
      return;
    }
    await runAction(
      "seed",
      () =>
        apiRequest("admin/seed", {
          method: "POST",
          body: JSON.stringify({ includeSamples: false }),
        }),
      "Billing defaults reconciled.",
      "all",
    );
  };

  const runMaintenance = async () => {
    if (
      !window.confirm(
        "Run billing lifecycle maintenance now? This can apply scheduled changes and expire eligible subscriptions.",
      )
    ) {
      return;
    }
    await runAction(
      "maintenance",
      () =>
        apiRequest("admin/run-maintenance", {
          method: "POST",
          body: JSON.stringify({}),
        }),
      "Billing maintenance completed.",
      "all",
    );
  };

  const metrics = metricsPayload?.metrics ?? DEFAULT_METRICS;
  const reportingCurrency = metricsPayload?.reportingCurrency ?? "MIXED";

  const closeMobileNav = () => setMobileNavOpen(false);

  return (
    <div className="ln-admin">
      <a className="ln-admin-skip" href="#billing-main">
        Skip to billing workspace
      </a>

      <aside
        className={`ln-admin-sidebar ${mobileNavOpen ? "is-open" : ""}`}
        aria-label="Super Admin navigation"
      >
        <div className="ln-admin-sidebar-head">
          <a className="ln-admin-brand" href="/admin/billing">
            <BrandMark />
            <span>
              <strong>Locate Now</strong>
              <small>Billing control center</small>
            </span>
          </a>
          <button
            className="ln-admin-icon-button ln-admin-nav-close"
            type="button"
            aria-label="Close navigation"
            onClick={closeMobileNav}
          >
            <X size={20} />
          </button>
        </div>

        <div className={`ln-admin-mode ${testMode ? "is-test" : "is-live"}`}>
          <span aria-hidden="true" />
          <div>
            <strong>{testMode ? "Test mode" : "Live billing"}</strong>
            <small>
              {testMode
                ? "Gateway transactions are simulated"
                : "Provider actions affect real accounts"}
            </small>
          </div>
        </div>

        <nav>
          <a href="#overview" onClick={closeMobileNav}>
            <BarChart3 size={18} aria-hidden="true" />
            Overview
          </a>
          <a href="#subscriptions" onClick={closeMobileNav}>
            <WalletCards size={18} aria-hidden="true" />
            Subscriptions
          </a>
          <a href="#invoices" onClick={closeMobileNav}>
            <ReceiptText size={18} aria-hidden="true" />
            Invoices
          </a>
          <a href="#catalog" onClick={closeMobileNav}>
            <Layers3 size={18} aria-hidden="true" />
            Plan catalog
          </a>
          <a href="#promotions" onClick={closeMobileNav}>
            <Gift size={18} aria-hidden="true" />
            Promotions
          </a>
          <a href="#operations" onClick={closeMobileNav}>
            <Settings2 size={18} aria-hidden="true" />
            Account operations
          </a>
          <a href="#test-tracking" onClick={closeMobileNav}>
            <MapPin size={18} aria-hidden="true" />
            Test tracking
          </a>
          <a href="/admin/verifications" onClick={closeMobileNav}>
            <ClipboardList size={18} aria-hidden="true" />
            Business verification
          </a>
          <a href="/admin/trial-reviews" onClick={closeMobileNav}>
            <AlertTriangle size={18} aria-hidden="true" />
            Trial appeals
          </a>
          <a href="/account/security" onClick={closeMobileNav}>
            <ShieldCheck size={18} aria-hidden="true" />
            Login security
          </a>
        </nav>

        <div className="ln-admin-sidebar-foot">
          <div className="ln-admin-identity">
            <span aria-hidden="true">
              {admin.fullName.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{admin.fullName}</strong>
              <small>{admin.email}</small>
            </div>
          </div>
          <button
            type="button"
            className="ln-admin-button is-sidebar"
            disabled={busyKey === "logout"}
            onClick={() => void logout()}
          >
            {busyKey === "logout" ? (
              <InlineLoader label="Signing out" />
            ) : (
              <>
                <LogOut size={17} aria-hidden="true" />
                Sign out
              </>
            )}
          </button>
        </div>
      </aside>

      {mobileNavOpen ? (
        <button
          className="ln-admin-scrim"
          aria-label="Close navigation"
          onClick={closeMobileNav}
        />
      ) : null}

      <main id="billing-main" className="ln-admin-main">
        <header className="ln-admin-topbar">
          <button
            type="button"
            className="ln-admin-icon-button ln-admin-menu"
            aria-label="Open navigation"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={21} />
          </button>
          <div>
            <p className="ln-admin-eyebrow">Super Admin</p>
            <h1>Billing control center</h1>
          </div>
          <div className="ln-admin-top-actions">
            <a
              className="ln-admin-button is-primary ln-admin-test-link-action"
              href="#test-tracking"
            >
              <MapPin size={17} aria-hidden="true" />
              Create test link
            </a>
            <button
              type="button"
              className="ln-admin-button is-secondary"
              disabled={busyKey === "seed" || initialLoading}
              onClick={() => void seedDefaults()}
            >
              {busyKey === "seed" ? (
                <InlineLoader label="Reconciling" />
              ) : (
                <>
                  <DatabaseZap size={17} aria-hidden="true" />
                  Seed defaults
                </>
              )}
            </button>
            <button
              type="button"
              className="ln-admin-icon-button"
              aria-label="Refresh billing data"
              disabled={initialLoading || Boolean(busyKey)}
              onClick={() =>
                void refreshAll().catch((error: unknown) =>
                  setMessage({
                    tone: "error",
                    text:
                      error instanceof Error
                        ? error.message
                        : "Refresh failed.",
                  }),
                )
              }
            >
              <RefreshCw size={19} />
            </button>
          </div>
        </header>

        {message ? (
          <div
            className={`ln-admin-message is-${message.tone}`}
            role={message.tone === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            {message.tone === "error" ? (
              <AlertTriangle size={19} aria-hidden="true" />
            ) : (
              <Check size={19} aria-hidden="true" />
            )}
            <span>{message.text}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setMessage(null)}
            >
              <X size={17} />
            </button>
          </div>
        ) : null}

        {testMode ? (
          <div className="ln-admin-banner">
            <Sparkles size={20} aria-hidden="true" />
            <div>
              <strong>Online payments are in test mode</strong>
              <p>
                Checkout transactions are simulated and explicitly marked as
                test data. Manual payment records still require real
                documentary evidence.
              </p>
            </div>
          </div>
        ) : (
          <div className="ln-admin-banner is-live">
            <ShieldCheck size={20} aria-hidden="true" />
            <div>
              <strong>Live billing is enabled</strong>
              <p>
                Plan, payment, and lifecycle changes can affect customer access
                immediately. Verify the target company before submitting.
              </p>
            </div>
          </div>
        )}

        <AdminTestTrackingTool />

        {initialLoading ? (
          <div className="ln-admin-loading" role="status">
            <LoaderCircle className="ln-admin-spinner" size={28} />
            <strong>Loading billing workspace</strong>
            <p>Collecting catalog, subscriptions, and revenue metrics.</p>
          </div>
        ) : catalog && metricsPayload ? (
          <>
            <section id="overview" className="ln-admin-section">
              <SectionHeading
                eyebrow="Portfolio health"
                title="Revenue and lifecycle overview"
                description="Filter one reporting view without changing the underlying billing records."
              />

              <form className="ln-admin-filterbar" onSubmit={applyFilters}>
                <div className="ln-admin-filter-title">
                  <SlidersHorizontal size={18} aria-hidden="true" />
                  <span>Report filters</span>
                </div>
                <Field label="Plan">
                  <select
                    value={filters.planId}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        planId: event.currentTarget.value,
                      }))
                    }
                  >
                    <option value="">All plans</option>
                    {catalog.plans.map((plan) => (
                      <option key={plan._id} value={plan._id}>
                        {plan.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Country">
                  <select
                    value={filters.country}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        country: event.currentTarget.value,
                      }))
                    }
                  >
                    <option value="">All countries</option>
                    {COUNTRIES.map((country) => (
                      <option key={country.code} value={country.code}>
                        {country.name} ({country.code})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Currency">
                  <select
                    value={filters.currency}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        currency: event.currentTarget.value,
                      }))
                    }
                  >
                    <option value="">All currencies</option>
                    {CURRENCIES.map((currency) => (
                      <option key={currency}>{currency}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Status">
                  <select
                    value={filters.status}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        status: event.currentTarget.value,
                      }))
                    }
                  >
                    <option value="">All statuses</option>
                    {SUBSCRIPTION_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {titleCase(status)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="From">
                  <input
                    type="date"
                    value={filters.from}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        from: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
                <Field label="To">
                  <input
                    type="date"
                    value={filters.to}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        to: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
                <div className="ln-admin-filter-actions">
                  <button
                    type="button"
                    className="ln-admin-button is-ghost"
                    onClick={() => void clearFilters()}
                    disabled={metricsLoading}
                  >
                    Clear
                  </button>
                  <button
                    className="ln-admin-button is-primary"
                    disabled={metricsLoading}
                  >
                    {metricsLoading ? (
                      <InlineLoader label="Applying" />
                    ) : (
                      <>
                        <Search size={17} aria-hidden="true" />
                        Apply
                      </>
                    )}
                  </button>
                </div>
              </form>

              {metricsPayload.mixedCurrencyWarning ? (
                <div className="ln-admin-callout is-info">
                  <Coins size={19} aria-hidden="true" />
                  <p>{metricsPayload.mixedCurrencyWarning}</p>
                </div>
              ) : null}

              <div
                className={`ln-admin-metric-grid ${
                  metricsLoading ? "is-loading" : ""
                }`}
                aria-busy={metricsLoading}
              >
                <MetricCard
                  icon={CircleDollarSign}
                  label="Monthly recurring revenue"
                  value={formatMoney(
                    metrics.monthlyRecurringRevenue,
                    reportingCurrency,
                  )}
                  meta={
                    reportingCurrency === "MIXED"
                      ? "Choose a currency for a valid total"
                      : `${reportingCurrency} reporting view`
                  }
                  tone="success"
                />
                <MetricCard
                  icon={BadgeDollarSign}
                  label="Annual recurring revenue"
                  value={formatMoney(
                    metrics.annualRecurringRevenue,
                    reportingCurrency,
                  )}
                  meta="MRR annualized"
                />
                <MetricCard
                  icon={Users}
                  label="Active subscriptions"
                  value={formatNumber(metrics.activeSubscriptions)}
                  meta={`${formatNumber(metrics.trialCompanies)} in trial`}
                />
                <MetricCard
                  icon={AlertTriangle}
                  label="Payment risk"
                  value={formatNumber(metrics.pastDueAccounts)}
                  meta={`${formatNumber(metrics.failedPayments)} failed or past due`}
                  tone={metrics.pastDueAccounts > 0 ? "warning" : "default"}
                />
                <MetricCard
                  icon={Percent}
                  label="Trial conversion"
                  value={formatPercent(metrics.trialToPaidConversion)}
                  meta={`${formatNumber(metrics.expiringTrials)} trials end within 3 days`}
                />
                <MetricCard
                  icon={CalendarClock}
                  label="Upcoming renewals"
                  value={formatNumber(metrics.upcomingRenewals)}
                  meta="Next 30 days"
                />
                <MetricCard
                  icon={Gauge}
                  label="Requests consumed"
                  value={formatNumber(metrics.requestsConsumed)}
                  meta="Across matched usage cycles"
                />
                <MetricCard
                  icon={Activity}
                  label="Portfolio churn"
                  value={formatPercent(metrics.churnRate)}
                  meta={`${formatNumber(metrics.cancelledSubscriptions)} cancelled or expired`}
                  tone={metrics.churnRate > 0.1 ? "warning" : "default"}
                />
              </div>

              <div className="ln-admin-breakdown-grid">
                <BreakdownCard
                  title="Recurring revenue by currency"
                  description="MRR is kept separate to avoid false mixed-currency totals."
                  values={metricsPayload.recurringRevenueByCurrency}
                />
                <BreakdownCard
                  title="Collected revenue by plan"
                  description="Completed payments in the active report filter."
                  values={metricsPayload.revenueByPlan}
                  currency={
                    reportingCurrency === "MIXED"
                      ? undefined
                      : reportingCurrency
                  }
                />
                <BreakdownCard
                  title="Collected revenue by country"
                  description="Company billing-country distribution."
                  values={metricsPayload.revenueByCountry}
                  currency={
                    reportingCurrency === "MIXED"
                      ? undefined
                      : reportingCurrency
                  }
                />
                <BreakdownCard
                  title="Collected revenue by currency"
                  description="Use this view when the report includes multiple currencies."
                  values={metricsPayload.revenueByCurrency}
                />
              </div>
            </section>

            <section id="subscriptions" className="ln-admin-section">
              <SectionHeading
                eyebrow="Customer portfolio"
                title="Subscriptions"
                description={`${formatNumber(
                  metricsPayload.subscriptions.length,
                )} subscriptions match the active report filters.`}
                action={
                  <a
                    className="ln-admin-button is-secondary"
                    href="#operations"
                  >
                    <ArrowUpRight size={17} aria-hidden="true" />
                    Account operations
                  </a>
                }
              />
              <div className="ln-admin-card ln-admin-table-card">
                {metricsPayload.subscriptions.length === 0 ? (
                  <div className="ln-admin-empty">
                    <ClipboardList size={28} aria-hidden="true" />
                    <h3>No subscriptions found</h3>
                    <p>Clear filters or activate a subscription manually.</p>
                  </div>
                ) : (
                  <table className="ln-admin-table">
                    <caption className="sr-only">
                      Filtered company subscriptions
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Company</th>
                        <th scope="col">Plan</th>
                        <th scope="col">Status</th>
                        <th scope="col">Billing</th>
                        <th scope="col">Value</th>
                        <th scope="col">Period ends</th>
                        <th scope="col">Payment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metricsPayload.subscriptions.map((subscription) => (
                        <tr key={subscription._id}>
                          <td data-label="Company">
                            <strong>{subscription.companyName}</strong>
                            <small>{subscription.country}</small>
                          </td>
                          <td data-label="Plan">
                            <strong>{subscription.planName}</strong>
                            <small>{subscription.billingPeriod}</small>
                          </td>
                          <td data-label="Status">
                            <StatusBadge value={subscription.status} />
                          </td>
                          <td data-label="Billing">
                            <span>{subscription.provider ?? "—"}</span>
                            <small>{subscription.currency}</small>
                          </td>
                          <td data-label="Value" className="is-numeric">
                            {formatMoney(
                              Number(subscription.finalPayableAmount ?? 0),
                              subscription.currency,
                            )}
                          </td>
                          <td data-label="Period ends">
                            <span>
                              {formatDate(subscription.currentPeriodEnd)}
                            </span>
                            <small>
                              Renewal {formatDate(subscription.renewalDate)}
                            </small>
                          </td>
                          <td data-label="Payment">
                            <span>
                              {titleCase(
                                subscription.paymentStatus ?? "UNKNOWN",
                              )}
                            </span>
                            {subscription.provider === "TEST" ? (
                              <small className="ln-admin-test-label">
                                Test data
                              </small>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>

            <InvoiceLiteAdmin companies={catalog.companies} />

            <section id="catalog" className="ln-admin-section">
              <SectionHeading
                eyebrow="Product configuration"
                title="Plans, limits, features, and pricing"
                description="Catalog changes are audited and used by server-side entitlement checks."
              />
              <PlanConfiguration
                catalog={catalog}
                busyKey={busyKey}
                runAction={runAction}
              />
            </section>

            <section id="promotions" className="ln-admin-section">
              <SectionHeading
                eyebrow="Revenue expansion"
                title="Coupons and add-on packs"
                description="Create bounded offers and optional request capacity without altering invoices already issued."
              />
              <div className="ln-admin-two-column">
                <CouponWorkspace
                  catalog={catalog}
                  busy={busyKey === "coupon:create"}
                  runAction={runAction}
                />
                <AddOnWorkspace
                  catalog={catalog}
                  busyKey={busyKey}
                  runAction={runAction}
                />
              </div>
            </section>

            <section id="operations" className="ln-admin-section">
              <SectionHeading
                eyebrow="Controlled intervention"
                title="Company billing operations"
                description="High-impact actions are grouped here, recorded in the audit log, and submitted only to supported endpoints."
              />
              <div className="ln-admin-callout is-warning">
                <ShieldCheck size={20} aria-hidden="true" />
                <p>
                  Locate Now provides tax-ready billing records, but does not
                  claim tax compliance until a qualified local owner reviews
                  the company profile and invoice treatment.
                </p>
              </div>
              <div className="ln-admin-operations">
                <OperationDisclosure
                  icon={WalletCards}
                  title="Manual subscription"
                  description="Activate a negotiated or offline subscription with explicit limits."
                >
                  <ManualSubscriptionForm
                    catalog={catalog}
                    busy={busyKey === "manual:subscription"}
                    runAction={runAction}
                  />
                </OperationDisclosure>
                <OperationDisclosure
                  icon={Banknote}
                  title="Offline payment"
                  description="Record bank, UPI, cash, cheque, or manual-invoice evidence."
                >
                  <ManualPaymentForm
                    catalog={catalog}
                    busy={busyKey === "manual:payment"}
                    runAction={runAction}
                  />
                </OperationDisclosure>
                <OperationDisclosure
                  icon={Gauge}
                  title="Usage adjustment"
                  description="Add or remove exceptional request capacity with a reason."
                >
                  <UsageAdjustmentForm
                    companies={catalog.companies}
                    busy={busyKey === "manual:usage"}
                    runAction={runAction}
                  />
                </OperationDisclosure>
                <OperationDisclosure
                  icon={Globe2}
                  title="Region and tax profile"
                  description="Override catalog region, currency, address, and review state."
                >
                  <CompanyProfileForm
                    companies={catalog.companies}
                    busy={busyKey === "company:profile"}
                    runAction={runAction}
                  />
                </OperationDisclosure>
              </div>

              <article className="ln-admin-maintenance">
                <span className="ln-admin-operation-icon">
                  <RefreshCw size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3>Lifecycle maintenance</h3>
                  <p>
                    Apply scheduled plan changes, trial expiry, grace-period
                    transitions, and reminder events now.
                  </p>
                </div>
                <button
                  type="button"
                  className="ln-admin-button is-primary"
                  disabled={busyKey === "maintenance"}
                  onClick={() => void runMaintenance()}
                >
                  {busyKey === "maintenance" ? (
                    <InlineLoader label="Running" />
                  ) : (
                    <>
                      <RefreshCw size={17} aria-hidden="true" />
                      Run maintenance
                    </>
                  )}
                </button>
              </article>
            </section>
          </>
        ) : (
          <div className="ln-admin-loading is-error" role="alert">
            <AlertTriangle size={28} />
            <strong>Billing workspace is unavailable</strong>
            <p>Check the API configuration, then refresh this page.</p>
            <button
              className="ln-admin-button is-primary"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={17} aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        <footer className="ln-admin-footer">
          <span>Locate Now billing administration</span>
          <span>All mutations are server-authorized and audit logged.</span>
        </footer>
      </main>
    </div>
  );
}
