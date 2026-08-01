# Locate Now architecture

Status: implementation reference for the current production candidate
Last reviewed: 2026-07-29

## Scope

Locate Now is a multi-tenant, consent-first B2B web application. Its supported
customers are verified trucking, fleet, commercial repair, roadside, towing,
recovery, and fleet-maintenance businesses. It is not a covert tracker or a
general consumer location-sharing product.

The application is one Next.js repository. Server-rendered pages, client
components, route handlers, business services, and Mongoose models deploy
together to Vercel and use one MongoDB database.

## Runtime shape

```text
Browser
  |
  | HTTPS pages and JSON route handlers
  v
Next.js App Router on Vercel
  |-- authentication and verified-company guards
  |-- business verification and trial services
  |-- tracking lifecycle and location validation
  |-- entitlement and billing services
  |-- provider adapters
  |
  v
MongoDB
  |-- tenant records keyed by companyId
  |-- one-way token and identity hashes
  |-- TTL indexes for expiring records
  |-- audit, billing, and idempotency records
```

External calls are server-side only:

- Resend for password-reset and billing email.
- Google and LinkedIn OpenID Connect.
- Stripe and Razorpay checkout/webhooks.
- An approved business-verification provider when its adapter is complete.

Google Maps point and satellite URLs are generated without an API key. The
dashboard also embeds a Google Maps view. No reverse-geocoding provider is
currently called.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `app/` | App Router pages, server components, client screens, and API route handlers. |
| `components/` | Reusable workspace, security, sharing, and legal-page components. |
| `lib/auth.ts` | Signed sessions, role checks, session revocation, and verified-company authorization. |
| `lib/business/` | Business categories, identifier normalization, provider abstraction, submission, and review logic. |
| `lib/trial/` | Trusted installation binding, privacy-preserving HMACs, eligibility decisions, and trial activation. |
| `lib/entitlements.ts` | Pure central entitlement policy. |
| `lib/entitlement-service.ts` | Database-backed company, verification, subscription, and plan entitlement lookup. |
| `lib/tracking-*.ts` | Sender/recipient lifecycle, adaptive cadence, retry classification, IndexedDB queue, and localization. |
| `lib/billing/` | Regional catalog, lifecycle, usage, checkout, provider, webhook, invoice, and administration services. |
| `models/` | Mongoose schemas and indexes. |
| `scripts/seed-billing.ts` | Idempotent catalog and optional development sample seed. |
| `tests/` | Vitest unit and static contract tests. |
| `docs/` | Architecture, operating policy, deployment, security, and test runbooks. |

## Trust boundaries

### Public marketing and policy pages

The landing page and legal routes require no authentication and do not receive
location data. Legal content is structured for counsel review and must not be
treated as approved legal advice.

### Authentication boundary

Password and linked OAuth users receive a signed HTTP-only session cookie.
Every protected request reloads the user and checks:

- active user status;
- role and email against signed claims;
- `sessionVersion`;
- completed second factor when the account has 2FA enabled;
- active company status for non-platform users.

Mutating browser routes call `assertSameOrigin`, which requires an exact
allowed `Origin` or same-origin `Referer`. Safe methods are exempt.

### Verified-company boundary

`requireVerifiedCompanySession` derives `companyId` from the authenticated user
and requires `BusinessVerification.verificationStatus === "VERIFIED"`.
Tracking requests, link lifecycle operations, team, branches, export, trial
activation, and company billing routes use this guard. Verification onboarding,
security, account settings, support surfaces, and verification status remain
available before approval.

### Recipient tracking boundary

The recipient is not authenticated as a company user. A high-entropy URL token
is the bearer capability for one request. The raw token is returned only when a
sender creates or regenerates a link. MongoDB stores its SHA-256 hash.

The public tracking route:

1. validates the token shape and hashes it;
2. distinguishes current from replaced token hashes;
3. rejects expired, replaced, closed, or unavailable-company requests;
4. exposes only the assignment fields needed by the recipient;
5. waits for an explicit user action before browser permission;
6. validates and rate-limits each location event;
7. writes the tenant ID from the resolved request, never from the browser.

### Platform-administrator boundary

`SUPER_ADMIN` has no company ID. Platform billing, the isolated test-link tool,
and the business-verification queue require that role explicitly. The initial
administrator can be bootstrapped once from a configured email and bcrypt
password hash; the database user is authoritative after creation.

### Provider boundary

Provider secrets are read only in server modules. Browser code receives
checkout destinations or availability, not private keys. Signed webhook
handlers derive company and subscription records from server-owned payment
state.

## Primary flows

### Registration, verification, and trial

```text
POST /api/device/installation
        |
        v
POST /api/auth/register
  transaction: Company + User + BusinessVerification + device binding
        |
        v
single-use work-email link -> POST /api/auth/email-verification/consume
  -> set User.emailVerifiedAt and renew the matching current session
        |
        v
DRAFT -> submit -> MANUAL_REVIEW (or approved provider result)
        |
        v
SUPER_ADMIN review -> VERIFIED
        |
        v
POST /api/trial/activate
  durable device rate check
  + identity match decision
  + unique strong claims
  + Free Trial subscription
```

Registration never grants operational access and never starts a trial. A
password account must first verify its work email. A business-verified
administrator then explicitly activates an eligible trial. See
[Business verification](BUSINESS_VERIFICATION.md) and
[Trial abuse prevention](TRIAL_ABUSE_PREVENTION.md).

### Tracking request and delivery

```text
Verified sender -> POST /api/requests
  create hashed-token request
  -> consume one request allowance idempotently
  -> show raw link once

Recipient -> GET /api/track/:token
  -> mark link opened
  -> explicit one-time/live action
  -> PATCH permission/sharing state
  -> POST validated, idempotent locations
  -> update latestLocation snapshot

Sender/company admin -> PATCH /api/requests/:id
  -> end/complete/expire/cancel/archive

Sender/company admin -> POST /api/requests/:id/regenerate
  -> rotate hash in a transaction
  -> retain old hash as rejected
  -> return new raw link once
```

The recipient can stop or restart transmission, but cannot close or delete the
service request. See [Tracking lifecycle](TRACKING_LIFECYCLE.md).

### Billing and entitlements

The company country determines a server-owned region and currency. India,
Canada, and the United States are the current paid launch markets. Catalog
seeding creates Free Trial, Starter, Business, Professional, Enterprise,
regional prices, and request packs.

Request creation checks the active subscription and usage, then consumes one
allowance using an idempotency key. Link retries, GPS events, cancellation,
expiry, and regeneration do not consume another request.

Canonical feature decisions combine:

- active company;
- verified business;
- active subscription lifecycle;
- plan code and feature flags;
- configured capacity limits;
- requested quantity.

Add-on checkout, completion, and consumption all reject Free Trial and Starter.
See [Billing entitlements](BILLING_ENTITLEMENTS.md).

## Route map

| Area | Routes | Authorization |
| --- | --- | --- |
| Registration/login | `/api/auth/register`, `/api/auth/login`, `/api/auth/logout` | Public mutation with origin and rate checks; logout requires a session cookie. |
| Work-email verification | `/api/auth/email-verification/resend`, `/consume` | Public same-origin mutation with enumeration-safe resend, process-local and durable limits, and hashed single-use tokens. |
| Password reset | `/api/auth/password-reset/request`, `/confirm` | Public mutation with generic responses, origin checks, limits, and single-use tokens. |
| 2FA | `/api/auth/2fa/*` | Authenticated user or short-lived 2FA challenge, depending on step. |
| OAuth | `/api/auth/oauth/[provider]/start`, `/callback` | One-time encrypted transaction; linking requires a recent authenticated session. |
| Verification | `/api/verification`, `/submit`, `/appeal`, `/documents`, `/documents/[documentId]` | Company session; work-email-verified company admin for document upload/delete and other mutation. |
| Verification admin | `/api/admin/verifications`, `/[id]`, `/[id]/documents/[documentId]` | `SUPER_ADMIN`; clean document download is server-proxied and audited. |
| Trial | `/api/trial/activate` | Verified company admin plus trusted installation and durable limits. |
| Trial appeal | `/api/trial/appeal` | Verified company admin; immutable blocked/manual-review decision, one company appeal, and durable submission limit. |
| Trial appeal admin | `/api/admin/trial-reviews`, `/[id]` | `SUPER_ADMIN`; paged queue/detail and approve, deny, or internal-note action. |
| Requests | `/api/requests`, `/[id]`, `/[id]/regenerate`, `/export` | Verified company; lifecycle additionally requires creator or company admin. |
| Recipient | `/api/track/[token]` | Public bearer token plus origin, validation, and rate checks for mutation. |
| Coordinates | `/api/coordinates/reverse` | Verified company, same-origin mutation, coordinate-search entitlement, provider configuration, and rate limit. |
| Team/branches | `/api/team`, `/api/branches` | Verified company admin and server entitlements. |
| Billing | `/api/billing/[...segments]` | Verified company admin, `SUPER_ADMIN`, or dedicated maintenance secret by operation. |
| Webhooks | `/api/webhooks/[provider]` | Provider signature and event idempotency. |
| Maintenance | `/api/cron/maintenance` | Bearer `CRON_SECRET`. |
| Test links | `/api/admin/test-tracking-links` | `SUPER_ADMIN`; isolated test company and short expiry. |

## Data model and important indexes

### Core tenant and tracking data

| Model | Purpose | Important invariants/indexes |
| --- | --- | --- |
| `Company` | Tenant profile, status, country, retention, and owner. | Unique slug and owner; status indexes. |
| `User` | Company or platform identity and session/2FA state. | Globally unique normalized email; company/role/status index. |
| `BusinessVerification` | Legal identity, normalized registrations, review state, and private-document references/clean-scan metadata. | One record per company; status queue; USDOT, business registration, and phone lookup indexes. Object keys, scanner-reference hashes, sensitive normalized fields, and internal results are excluded by default. |
| `TrackingRequest` | Request assignment, current token hash, lifecycle, and latest-location snapshot. | Unique public ID and current token hash; replaced-token index; company/status, expiry, creator, and latest-received indexes. |
| `LocationPing` | Retained accepted coordinate events. | Unique request/client-event and request/device/sequence keys; tenant/time indexes; TTL on `expiresAt`. |
| `AuditLog` | Security, verification, trial, tracking, and billing events. | Tenant, actor, and action timestamp indexes. |
| `Notification` | In-app company notifications. | Tenant and per-user unread/time indexes. |
| `Branch` | Tenant branch catalog. | Unique `(companyId, code)`. |
| `ReverseGeocodeCache` | Optional approximate-address result for a rounded coordinate bucket. | Unique latitude/longitude bucket and TTL on `expiresAt`; no company identifier because a point result is shared cache data. |

### Trial identity data

| Model | Purpose | Important invariants/indexes |
| --- | --- | --- |
| `TrustedDevice` | Hashed secure-cookie and recovery identities plus limited device profile. | Unique installation and trusted-cookie hashes; company/user/fingerprint indexes. |
| `TrialIdentity` | Claimed HMAC identity for a granted trial. | Unique `claimKey` for strong claims; kind/hash and company/time indexes. |
| `TrialEligibilityDecision` | Immutable eligibility result and matched-signal summary. | Unique `(companyId, idempotencyKey)` and review/time indexes. |
| `TrialAppeal` | Applicant reason and platform review outcome without mutating the original eligibility decision. | One appeal per company and per decision; status/oldest-first queue index; internal notes excluded by default. |
| `TrialRiskEvent` | Supporting fraud/risk evidence. | Company/time and type/time indexes. |

### Authentication data

`OAuthIdentity`, `OAuthTransaction`, `EmailVerificationToken`,
`PasswordResetToken`, `TwoFactorSetup`, `TwoFactorChallenge`, and
`AuthRateBucket` provide linked identity uniqueness, expiring one-time
transactions, verification/reset-token uniqueness and TTL, TOTP
enrollment/challenges, and durable authentication rate buckets.

`User.emailVerifiedAt` is carried in renewed sessions and gates business-review
submission and the verified-company boundary. `EmailVerificationToken` stores
only token and email hashes, permits one active token per user, and has a TTL
index on `expiresAt`.

### Billing data

`Plan`, `PlanPrice`, `CompanyBillingProfile`, `Subscription`,
`SubscriptionUsage`, `Payment`, `Invoice`, `InvoiceItem`, `Coupon`,
`CouponRedemption`, `AddOnPack`, `PurchasedAddOn`, `BillingEvent`,
`PaymentWebhookEvent`, `ManualPayment`, `SubscriptionChange`, and `Refund`
cover catalog, regional assignment, lifecycle, entitlement, money, and audit
state.

Notable unique keys include:

- one subscription per company;
- one usage record per subscription and billing-cycle start;
- company-scoped payment idempotency;
- provider checkout IDs;
- one purchased add-on per non-null payment ID;
- provider/event webhook idempotency;
- provider refund ID.

## Transactions and idempotency

| Operation | Current consistency mechanism |
| --- | --- |
| Registration | MongoDB transaction for company, owner, verification draft, and device binding. The audit is written afterward and logged if it fails. |
| Tracking request creation | One transaction creates the hashed-token request, consumes the idempotent base/add-on/overage allowance, and writes the audit event. |
| Link opened | Transaction for request transition and audit. |
| Sender/recipient lifecycle | Transaction for request transition, audit, and transaction-safe in-app notification where applicable. |
| Link regeneration | Transaction for token rotation and audit; no usage charge. |
| Trial identity decision | Transaction for decision and strong identity claims. Subscription creation follows through the billing service; a failed final step can require an idempotent retry. |
| Trial appeal approval | Transaction re-evaluates safety, reserves unique claims, records audit, and moves to `APPROVING`; subscription creation then occurs through billing; a second transaction finalizes or releases unbound claims and returns to `SUBMITTED`. |
| Location event | Transaction creates the unique client event, conditionally updates request state/counters/latest snapshot, and writes related audit/in-app state. |
| Checkout/webhook | Company idempotency keys, provider event unique indexes, and state checks. |
| Add-on activation | Unique payment-to-purchase index plus completion eligibility checks. The multi-record completion path is not yet one transaction. |
| Verification document | Scan-before-store, private SigV4 object write, conditional record attach, and audit; compensating deletion on conflict/audit failure. Scanner, object storage, and MongoDB cannot share a transaction, so orphan reconciliation is still required. |

MongoDB must support transactions. The current repository has no standalone
schema migration command; index rollout must be verified explicitly during
deployment.

Transaction-aware in-app notifications may share the database session. External
email/provider delivery is deliberately skipped inside a transaction so no
pre-commit side effect can escape a later rollback; post-commit delivery must
use an explicit retryable outbox/job when added.

## Current implementation limits

These are boundaries to resolve or accept before a broad commercial launch:

- The FMCSA provider class intentionally routes to manual review until an
  approved response schema is implemented.
- Private scan-before-store document intake and secured admin download API are
  implemented, but storage/scanner configuration is external; the adapter has
  no S3 session-token support, cross-system orphan reconciliation/retention jobs
  are absent, legacy document rows need migration, and the administrator UI has
  no download button.
- Most public/operational rate limits use process memory and are not durable
  across Vercel instances. Authentication/trial paths also use Mongo-backed
  buckets, but a distributed limiter is still required for full coverage.
- `LOCATION_STALE` and `RECIPIENT_OFFLINE` are persisted by sender-list refresh
  and scheduled maintenance, but the updater does not yet create one
  notification/audit event per transition.
- The dashboard uses server-side text/status filtering, a 30-row default, and
  an opaque `(updatedAt, _id)` cursor over the denormalized latest snapshot.
  Branch, dispatcher, request-type, freshness, accuracy, and the full requested
  date-filter UI remain incomplete.
- Notification preference management and suspicious-jump detection are not
  implemented.
- Optional server-side reverse geocoding and its TTL cache are implemented but
  unavailable when the provider URL/key are absent. Outbound coordinate
  APIs/webhooks, coordinate-history exports, and route replay are not
  implemented.
- Browser background GPS and perfect physical-device recognition are not
  reliable web capabilities.
- Automated tests are mainly unit and static contract tests; database-backed
  transaction, provider sandbox, and real-device E2E suites remain required.

Deployment owners should treat [Deployment](DEPLOYMENT.md) and
[Security](SECURITY.md) as release gates, not optional reading.
