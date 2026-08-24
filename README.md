# Locate Now

Locate Now is a consent-first B2B location-request and dispatch platform for
motor carriers, private fleets, commercial truck and trailer repair, reefer
repair, roadside assistance, towing and recovery, and fleet maintenance
providers.

An authenticated sender creates a private, expiring link. The driver or other
recipient opens that link and must explicitly choose one-time or continuous
foreground sharing before the browser requests geolocation permission. Locate
Now is not intended for personal tracking, employee surveillance, stalking, or
covert location collection.

## Current production-candidate behavior

- Business-only registration with eight supported industry categories.
- Single-use work-email verification before business-review submission, trial
  activation, billing, or operational workspace access.
- Business verification draft, submission, manual review, approval, rejection,
  request-more-information, suspension, and applicant appeal flows.
- Scan-before-store PDF/JPEG/PNG verification evidence in private
  S3-compatible storage, with server-proxied audited administrator download.
- Operational APIs are restricted to verified, active companies.
- An explicit free-trial activation step after verification. Registration does
  **not** automatically start a trial.
- One trial per matched verified business identity or trusted browser
  installation, enforced by server-side keyed hashes and durable decisions,
  with a reasoned company appeal and fail-closed platform review workflow.
- A 14-day Free Trial with 10 location-request links after approval and
  eligibility.
- Central feature entitlements and server-side usage enforcement.
- Request-pack add-ons are unavailable on both Free Trial and Starter. Default
  add-on packs are limited to Business and Professional.
- Currency and launch pricing for India (INR), Canada (CAD), and the United
  States (USD), while registration accepts the full ISO country list.
- Password login, linked Google and LinkedIn sign-in, authenticator-app 2FA,
  one-time recovery codes, and enumeration-safe password reset. OAuth actions
  are hidden whenever the corresponding provider is not fully configured.
- Opaque 256-bit tracking tokens stored only as SHA-256 hashes.
- Sender-only end, complete, expire, cancel, archive, and link-regeneration
  transitions.
- Explicit Pending, Consented, Live, Delayed, Offline, Ended, Expired, and
  Denied presentation states. Live defaults to a server-received update no
  older than 30 seconds; Offline begins after 120 seconds. Both thresholds are
  configurable.
- Persisted Location Stale/Recipient Offline states, denormalized latest
  coordinates, server-side request search/status filtering, and cursor loading.
- Recipient-controlled **Stop sharing from this device**, which stops the
  browser and clears queued coordinates without closing the sender's service
  request. Sharing can restart while the request remains valid.
- One-time sharing and adaptive continuous sharing with an idempotent, bounded
  IndexedDB retry queue.
- Recipient localization in English, Spanish, Hindi, Punjabi, and French.
- A public `/demo` consent walkthrough that requests location only after an
  explicit click and keeps the reading entirely on the visitor's device.
- Latest-coordinate display, copying, safe Google Maps and satellite links,
  static-point sharing, a separate manual coordinate-search pin, and optional
  provider-backed approximate reverse geocoding with a TTL cache.
- Stripe, Razorpay, and clearly marked test-payment gateways with signed,
  idempotent webhook handling.

The homepage publishes informational MVP pricing for Trial, Solo, Dispatch,
Operations, Pay As You Go, and Enterprise. The pre-existing regional billing
catalog remains test-gated until those public packages are reconciled with live
provider products; the marketing cards do not activate or charge a plan.

## Product and browser boundaries

Locate Now is a web application. Continuous updates are expected only while the
tracking page is open in the foreground. Mobile operating systems can suspend
browser GPS when the screen locks or the browser is backgrounded. Guaranteed
background tracking requires a future native application.

A secure cookie and a browser-storage recovery mirror identify a trusted
installation. A browser cannot reliably prove that a clean browser profile or
another browser is the same physical phone after all site data is erased. The
trial service therefore combines the trusted installation with verified
business, phone, registration, USDOT, representative, and domain signals. It
does not claim perfect physical-device identity.

The repository contains manual and FMCSA verification provider boundaries, but
the FMCSA response adapter is intentionally not active until an approved data
service and contract are configured. Verification submissions safely enter
manual review. Private document upload, signed object-storage access,
and malware scanning require the separately configured private providers;
document orphan reconciliation/retention and an administrator download button
remain launch work. Distributed rate limiting also remains a dependency.
Production email delivery requires a verified Resend sender, while reverse
geocoding stays unavailable until an approved provider is configured. See
[Deployment](docs/DEPLOYMENT.md#launch-blockers-and-external-dependencies).

## Stack

- Next.js 16 App Router, React 19, and TypeScript
- MongoDB with Mongoose
- Vercel deployment and scheduled maintenance
- Vitest and ESLint
- Stripe, Razorpay, Resend, Google OIDC, and LinkedIn OIDC provider boundaries

The architecture, trust boundaries, models, and transactions are described in
[Architecture](docs/ARCHITECTURE.md).

## Local setup

Requirements:

- Node.js 20.11 or newer
- npm
- A MongoDB deployment that supports transactions

```powershell
Copy-Item .env.example .env.local
npm install
npm run billing:seed
npm run dev
```

For macOS or Linux:

```bash
cp .env.example .env.local
npm install
npm run billing:seed
npm run dev
```

Set these values in `.env.local` before starting:

```dotenv
NEXT_PUBLIC_APP_URL=http://localhost:3000
MONGODB_URI=mongodb+srv://USER:PASSWORD@HOST/locate_now
MONGODB_DB_NAME=locate_now
AUTH_SECRET=replace-with-at-least-32-random-characters
AUTH_RATE_LIMIT_SECRET=replace-with-another-32-plus-character-secret
TRIAL_IDENTITY_HMAC_SECRET=replace-with-a-dedicated-32-plus-character-secret
TWO_FACTOR_ENCRYPTION_SECRET=replace-with-a-dedicated-32-plus-character-secret
TWO_FACTOR_RECOVERY_SECRET=replace-with-a-second-dedicated-32-plus-character-secret
OAUTH_TRANSACTION_SECRET=replace-with-another-32-plus-character-secret
BILLING_TEST_MODE=true
CRON_SECRET=replace-with-a-random-secret
```

Use independent high-entropy values. Do not copy the example placeholders into
a deployed environment. [Environment variables](docs/ENVIRONMENT_VARIABLES.md)
documents every setting and its rotation impact.

`npm run billing:seed` is idempotent. It creates or updates the plan catalog,
regional prices, request packs, and the sample coupon. Add `-- --samples` only
in a non-production database to create labeled sample billing records.

## First verified workflow

1. Open `/signup`, select a supported business category, and create the company
   administrator.
2. Open the single-use link sent to the work email, or use
   `/verify-email` to request a replacement. Password accounts cannot submit
   business verification until `emailVerifiedAt` is set.
3. Open `/dashboard/verification`, complete the available evidence, and submit
   the application.
4. Sign in as the platform administrator in a separate browser profile and
   approve the application at `/admin/verifications`.
5. Return to `/dashboard/verification` and select **Activate free trial**. The
   server evaluates the verified identities and trusted installation before
   creating the trial.
6. Create a request from `/dashboard`, then open the one-time raw link on an
   HTTPS-capable phone.
7. On the recipient page, choose one-time or live sharing and grant precise
   location only when the browser prompts.

The new raw tracking link is shown only at creation or regeneration. Store or
send it at that time; no API can retrieve it later.

## Social sign-in

Provider buttons are enabled only when the matching credentials and
`OAUTH_TRANSACTION_SECRET` are configured. Register these exact callbacks:

```text
https://YOUR_DOMAIN/api/auth/oauth/google/callback
https://YOUR_DOMAIN/api/auth/oauth/linkedin/callback
```

An existing password user must explicitly link the provider from an
authenticated session. Locate Now does not attach an identity from a matching
email alone. Both password and social login still require the user's second
factor when 2FA is enabled.

## Password reset and 2FA

Users manage authenticator-app 2FA at `/account/security`. Recovery codes are
shown once, stored only as hashes, and accepted once. Enabling or disabling 2FA
increments the user's session version and revokes older sessions.

Password reset starts at `/forgot-password`. Production delivery requires
`RESEND_API_KEY` and a verified `PASSWORD_RESET_EMAIL_FROM` sender.
`NEXT_PUBLIC_APP_URL` is the only origin used to construct production reset
links.

Work-email verification uses the same Resend account and
`EMAIL_VERIFICATION_EMAIL_FROM`, falling back to the password-reset or billing
sender. The raw verification token stays in the URL fragment, is exchanged by a
same-origin `POST`, expires after 60 minutes by default, and can be used once.

## Commands

```bash
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
npm run start
npm run billing:seed
```

Before a release, all four quality gates must pass:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Automated coverage is primarily unit and static contract coverage. A production
release also requires database-backed integration, real-device, provider
sandbox, accessibility, and security smoke testing. Follow
[Testing](docs/TESTING.md).

## Deployment

The repository is linked to the Vercel project named `locate-now` and includes a
daily maintenance schedule in `vercel.json`. Linking a local checkout does not
prove that the current commit is deployed.

Follow [Deployment](docs/DEPLOYMENT.md) for MongoDB Atlas, Vercel, administrator
bootstrap, email, OAuth, billing providers, indexes, rollback, and post-deploy
checks. Keep `BILLING_TEST_MODE=true` until provider products, webhooks,
tax/refund behavior, and lifecycle reconciliation pass their sandbox review.

## Documentation

- [Production upgrade plan](docs/PRODUCTION_UPGRADE_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Business verification](docs/BUSINESS_VERIFICATION.md)
- [Trial abuse prevention](docs/TRIAL_ABUSE_PREVENTION.md)
- [Tracking lifecycle](docs/TRACKING_LIFECYCLE.md)
- [Billing entitlements](docs/BILLING_ENTITLEMENTS.md)
- [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Environment variables](docs/ENVIRONMENT_VARIABLES.md)
- [Testing](docs/TESTING.md)
- [Billing provider setup](docs/billing/README.md)

Legal and consent pages are production-shaped placeholders, not legal advice.
Qualified counsel must review them for each launch jurisdiction before
commercial use.
