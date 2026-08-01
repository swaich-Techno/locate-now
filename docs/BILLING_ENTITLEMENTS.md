# Billing and feature entitlements

Status: current server policy and launch catalog
Last reviewed: 2026-07-29

## Principles

Billing UI is explanatory. The server is authoritative.

Every operational feature decision must combine:

- active company status;
- Verified business status;
- an active trial or paid base subscription;
- subscription lifecycle and dates;
- plan code, feature flags, and manual overrides;
- capacity/usage;
- requested quantity where applicable.

Registration does not create a trial. After verification, a company can
explicitly activate an eligible trial or select a paid base plan. A trial-reuse
block must not prevent the company from purchasing an available paid plan.

## Launch markets and currency

The registration selector contains all 249 ISO 3166-1 alpha-2 countries.
Current self-service paid launch markets are:

| Company country | Billing region | Currency | Default provider when live |
| --- | --- | --- | --- |
| India | `INDIA` | INR | Razorpay |
| Canada | `CANADA` | CAD | Stripe |
| United States | `UNITED_STATES` | USD | Stripe |

The company country is stored server-side. `CompanyBillingProfile` derives the
region and currency; the client cannot choose an arbitrary cheaper currency.
Changing the billing country is blocked when an active paid relationship or
live pending checkout needs migration.

Other countries can register and enter verification, but self-service paid
prices and request packs are not launched. An operator must not represent
fallback region/currency metadata as an available paid market.

## Seeded base plans

| Plan | Requests per usage window | Company admins | Dispatch users | Branches | Location retention |
| --- | ---: | ---: | ---: | ---: | ---: |
| Free Trial | 10 | 1 | 0 | 1 | 7 days |
| Starter | 150 | 1 | 2 | 1 | 7 days |
| Business | 1,500 | 1 | 15 | 5 | 30 days |
| Professional | 7,500 | 3 | 50 | 20 | 365 days |
| Enterprise | Contract/manual override | Contract/manual override | Contract/manual override | Contract/manual override | 365-day seed default |

Free Trial lasts 14 days and has a hard 10-link cap. Using the tenth link marks
the trial Expired immediately. Expiration by date is also enforced.

Annual subscriptions use monthly allowance windows unless a plan/contract is
explicitly configured for pooled annual usage.

### Seeded prices

| Plan | India monthly / annual | Canada monthly / annual | US monthly / annual |
| --- | ---: | ---: | ---: |
| Starter | INR 499 / 4,990 | CAD 12 / 120 | USD 9 / 90 |
| Business | INR 1,499 / 14,990 | CAD 39 / 390 | USD 29 / 290 |
| Professional | INR 3,999 / 39,990 | CAD 109 / 1,090 | USD 79 / 790 |

Prices are catalog defaults, exclusive of unreviewed tax behavior. Running
`npm run billing:seed` can replace catalog amounts and clears provider price
IDs when an amount changes. Production price, tax, and accounting changes
require a controlled review.

Enterprise cannot be self-purchased. A platform administrator creates a
contract/manual subscription with explicit limits, price, dates, payment
status, and enabled features.

## Subscription lifecycle

Access is allowed when:

- Active or Manually Activated and `currentPeriodEnd` is in the future;
- Trialing and `trialEnd` is in the future;
- Past Due, Payment Failed, or Grace Period and `gracePeriodEnd` is in the
  future;
- Cancelled at period end while the paid period is still current.

Access is denied for Pending Payment, Suspended, Expired, immediate
Cancellation, or an elapsed lifecycle.

Failed-payment processing uses `BILLING_GRACE_PERIOD_DAYS`, a positive integer
that defaults to seven. Changing it affects access and customer collections
policy and requires commercial review.

The service supports:

- explicit trial activation;
- direct first paid checkout;
- test checkout and confirmation;
- paid activation;
- upgrade and scheduled downgrade;
- cancellation and reactivation;
- payment failure and grace periods;
- invoices and refunds;
- manual/offline subscription and payment records;
- usage thresholds at 70, 90, and 100 percent.

For a Verified company with no subscription,
`GET /api/billing/summary` returns `SUBSCRIPTION_NOT_ACTIVATED`. The billing
client then loads `GET /api/billing/catalog`, constructs a zero-capacity
pre-subscription view, and keeps paid plan checkout actionable. The checkout
service accepts a direct first paid purchase and does not require a trial or an
existing subscription. Catalog access alone grants no operational entitlement.

Live proration or discounted recurring checkout is deliberately blocked until
provider-side adjustment logic is configured. Test mode can exercise the
application states without charging money.

## Canonical feature service

`canUseFeature({ companyId, featureKey, requestedQuantity })` returns a
structured decision with an allow flag, denial code/message, and optional
limit. Canonical keys are:

- `BASIC_LOCATION_REQUEST`
- `ONE_TIME_LOCATION`
- `CONTINUOUS_LOCATION`
- `TEAM_MEMBERS`
- `MULTIPLE_BRANCHES`
- `CUSTOM_BRANDING`
- `ADVANCED_NOTIFICATIONS`
- `LOCATION_HISTORY`
- `ROUTE_TRAIL`
- `CSV_EXPORT`
- `PDF_AUDIT_EXPORT`
- `API_ACCESS`
- `WEBHOOK_ACCESS`
- `BULK_REQUESTS`
- `COORDINATE_SEARCH`
- `COORDINATE_EXPORT`
- `LINK_REGENERATION`
- `WHATSAPP_AUTOMATION`
- `SMS_AUTOMATION`
- `CUSTOM_RETENTION`
- `PRIORITY_SUPPORT`
- `WHITE_LABEL_DOMAIN`
- `ADVANCED_SECURITY`
- `SSO`
- `ADD_ON_PURCHASE`
- `ADD_ON_CONSUMPTION`

Recognized legacy feature flags are normalized to these keys. Unknown legacy
flags can still use the older plan-flag lookup, but new operational code should
use canonical keys.

An entitlement definition does not prove that a complete UI, API, or provider
implementation exists. For example, SSO and coordinate webhook keys can be
denied/allowed as policy while their end-to-end product flow remains a future
dependency.

## Baseline feature rules

Any verified company with an active eligible subscription can use:

- basic location requests;
- one-time location;
- continuous foreground location;
- coordinate search/display;
- link regeneration.

Additional rules include:

- Free Trial permits no dispatcher users and remains owner/admin-only.
- Team member and branch creation enforce stored limits on the server.
- Route Trail requires Business or higher.
- Advanced Security requires Professional or Enterprise.
- Other advanced capabilities require their plan feature flag or an explicit
  manual Enterprise override.

The current five-language recipient experience is not gated by plan, even
though the Free Trial and Starter plan metadata list English and Spanish.
Language metadata should not be described as an enforced runtime restriction.

## Add-on rule: Trial and Starter are always blocked

No separately purchased add-on may be purchased, activated, or consumed on:

- Free Trial;
- Starter;
- a Trial billing period;
- an inactive base subscription;
- an unverified or suspended company.

This is a server invariant, not only a disabled button.

Default request packs are eligible only for Business and Professional.
Enterprise requires explicitly eligible contract packs or manual capacity.

The billing UI may show locked packs with an upgrade explanation, but forged
checkout/completion requests must still fail.

### Checkout enforcement

Before creating an add-on checkout, the service verifies:

1. company exists, is not the isolated test workspace, and is Active;
2. business verification is Verified;
3. country is India, Canada, or the United States;
4. a base subscription exists and has access;
5. current plan is not Free Trial or Starter;
6. billing period is not Trial;
7. pack is active, matches subscription currency, and allows the current plan;
8. payment provider is selected from server-owned region/test settings;
9. company-scoped idempotency key has not been used for a different purchase.

### Completion enforcement

Payment completion repeats the material checks. It does not trust eligibility
captured at checkout time:

- current company and verification status;
- current billing country, region, and currency;
- current subscription and plan;
- active subscription lifecycle;
- Trial/Starter prohibition;
- current active pack and plan eligibility.

A country/region/currency change marks the payment Failed and requires manual
review rather than activating mismatched value.

`PurchasedAddOn.paymentId` has a unique partial index, so one payment cannot
create two purchases.

### Consumption enforcement

Usage calculation includes add-on credit only when the current base
subscription is add-on eligible. Moving to Free Trial or Starter makes existing
pack credit unavailable. It does not silently spend that credit.

Requests consume:

1. included base allowance;
2. manual adjustments;
3. eligible add-on credits;
4. approved soft-limit overage, when configured.

The usage record has company-scoped consumption keys. Retrying request creation
with the same key does not consume twice. Link regeneration and GPS pings never
consume request credits.

## Default request packs

| Pack | USD | INR | CAD | Expiry |
| --- | ---: | ---: | ---: | ---: |
| 100 requests | 5 | 299 | 7 | 90 days |
| 500 requests | 19 | 1,199 | 26 | 90 days |
| 1,000 requests | 32 | 1,999 | 44 | 120 days |
| 5,000 requests | 125 | 7,999 | 169 | 180 days |

Expiry is calculated from purchase activation. Credits are tenant- and
subscription-scoped and consumed from active non-expired packs.

## Request usage accounting

One unit is consumed when the server successfully creates a secure tracking
request and records the usage key. These do not consume another unit:

- recipient link open;
- permission prompt;
- location pings or retries;
- recipient stop/restart;
- request expiry, cancellation, completion, or archive;
- link regeneration.

Request creation, idempotent base/add-on/overage allowance consumption, and the
creation audit now share one MongoDB transaction. A rollback therefore cannot
leave a charged allowance without its request, or a request without its usage
record. The idempotency key still protects client/retry duplication, and
transaction-interruption tests remain required.

## Regional and provider setup

`BILLING_TEST_MODE=true` chooses the Test gateway. Its checkout URL returns to
the billing page, where the company explicitly confirms a simulated
transaction. All records remain visibly marked Test.

When `BILLING_TEST_MODE=false`:

- India selects Razorpay and needs plan IDs for recurring plans.
- Canada and the United States select Stripe and need recurring price IDs.
- one-time request packs use provider-created payment checkout/link data;
- webhook signatures and event IDs are validated server-side.

Do not switch off test mode until the checklist in
[Billing provider setup](billing/README.md) and [Deployment](DEPLOYMENT.md) has
passed.

## Known product boundaries

- The central entitlement policy exists, but not every named advanced feature
  has a full UI/API/provider implementation.
- Paid coordinate API, coordinate webhooks, route replay, SSO, white-label
  domain, bulk requests, and automated SMS/WhatsApp are not complete product
  flows.
- Tax calculations are zero/default until tax behavior is reviewed and
  configured. Invoice copy calls this out.
- Provider monetary values are stored as decimal numbers rather than integer
  minor units; accounting review should include a minor-unit migration.
- Multi-record payment/add-on activation is idempotent but not wrapped in one
  MongoDB transaction.
- A verified company with no subscription depends on the two-call
  summary-to-catalog fallback described above; keep that contract covered by
  component and release smoke tests.

## Required tests

At minimum verify:

- unverified and suspended companies cannot activate billing;
- Trial and Starter add-on checkout is rejected;
- a forged Trial/Starter completion is rejected;
- old add-on credit becomes unavailable after moving to Starter;
- Business and Professional can buy an eligible same-currency pack;
- inactive subscription and unlaunched country are blocked;
- direct paid checkout works without first granting a trial;
- duplicate checkout, webhook, payment completion, and usage keys are safe;
- India/CAD/US catalog and provider choice are correct;
- billing-country changes cannot activate a mismatched payment;
- add-on payment unique index rejects duplicate activation;
- provider test webhooks pass and invalid signatures fail;
- company A cannot read or mutate company B billing records;
- test records never appear as live charges.
