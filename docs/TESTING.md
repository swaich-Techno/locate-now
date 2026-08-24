# Locate Now testing guide

Status: release test plan; record actual results for each release
Last reviewed: 2026-07-29

## Test strategy

Use four layers:

1. **Static/unit contracts** for validation, normalization, lifecycle,
   entitlement, cryptography, and schema/index invariants.
2. **Database integration** against a disposable transaction-capable MongoDB
   database for routes, transactions, unique-index races, TTL/index creation,
   and tenant isolation.
3. **Browser E2E** for sender and recipient workflows, permissions, IndexedDB,
   responsive layout, accessibility, and cross-browser behavior.
4. **Provider/deployment smoke tests** for Vercel, Atlas, Resend, OAuth,
   Stripe/Razorpay sandboxes, webhooks, and scheduled maintenance.

The repository's current Vitest suite is primarily layer 1. Passing `npm test`
does not prove database, real browser, provider, or deployment behavior.

Never run destructive abuse, duplicate, billing, or retention tests against
production data.

## Required quality gates

From the repository root:

```powershell
npm install
npm run lint
npm run typecheck
npm test
npm run build
git diff --check
```

For a lockfile-reproducible CI run, use `npm ci` in addition to the required
`npm install` dependency review:

```powershell
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Do not:

- suppress TypeScript errors with `any`;
- disable lint rules to make the gate green;
- accept lint warnings;
- update snapshots without reviewing behavior;
- claim a pass based on an earlier commit.

Record command, UTC time, commit SHA, Node/npm versions, exit code, and test
count in release evidence.

Useful diagnostics:

```powershell
node --version
npm --version
git rev-parse HEAD
npx vitest run tests/tracking-core.test.ts
npx vitest run tests/business-verification.test.ts tests/verification-operations.test.ts
npx vitest run tests/billing.test.ts tests/billing-catalog.test.ts tests/entitlements.test.ts
```

## Current automated coverage

The test files cover:

| File | Coverage |
| --- | --- |
| `business-verification.test.ts` | Supported categories, identifier/phone/domain normalization, HMAC readiness, secure device-cookie naming, and identity indexes. |
| `verification-operations.test.ts` | Response redaction, review transition policy, sensitive schema fields, and verified-company API guard contracts. |
| `verification-documents.test.ts` | File signature/limit validation, fail-closed provider configuration, opaque keys, SigV4 requests, scan verdicts, tenant/admin route contracts, and clean-evidence submission gate. |
| `trial-eligibility.test.ts` | Trial decision, strong/supporting matches, idempotency, and reuse behavior added by the production upgrade. |
| `trial-appeal.test.ts` | One-appeal indexes, private fields, fail-closed approval safety, reason bounds, route guards, and company/admin workflow contracts. |
| `entitlements.test.ts` | Canonical policy, verification gate, Free Trial owner-only behavior, and legacy-key mapping. |
| `billing.test.ts` | Lifecycle, limits, usage, coupons, provider signatures, idempotency indexes, features, and Trial/Starter add-on denial. |
| `billing-catalog.test.ts` | Trial allowance, launch prices, request packs, and plan eligibility. |
| `tracking-core.test.ts` | Consent-safe state machine, sender authority, token rotation, adaptive delivery, retry classification, queue policy, and indexes. |
| `tracking-freshness.test.ts` | Default/bounded Stale and Offline thresholds, ordering invariant, and time-boundary state classification. |
| `tracking-localization.test.ts` | Five-language detection/completeness and stable localized error mapping. |
| `tracking-recipient-context.test.ts` | Safe verified sender context and recipient-route verification gate. |
| `location-coordinates.test.ts` | Validation, stable formatting, Google Maps URLs, satellite URL, and parser safety. |
| `reverse-geocoding.test.ts` | Provider configuration, production HTTPS rule, coordinate cache buckets, server-side Bearer authentication, bounded result, and unique/TTL cache indexes. |
| `request-origin.test.ts` | Exact origin/referer acceptance and missing/cross-origin rejection. |
| `security-headers.test.ts` | CSP, framing, referrer, and geolocation policy. |
| `oauth.test.ts` | Callback construction, state/nonce/PKCE, encrypted transaction, verified-email consistency, and provider gating. |
| `two-factor.test.ts` | RFC TOTP, encryption/tamper handling, clock/replay basis, recovery-code entropy, and configuration. |
| `email-verification.test.ts` | Token hash/expiry/single-use behavior, enumeration safety, verified OIDC match, route guards, fragment exchange, and schema indexes. |
| `countries.test.ts` | Full ISO list, launch-order selector, and regional data. |
| `admin-test-tracking.test.ts` | Isolated platform-admin short-lived test links. |

Some tests inspect source/model contracts rather than issuing live HTTP requests
or connecting to MongoDB. Review each test before describing it as integration
coverage.

## Disposable integration environment

Create:

- a dedicated non-production Atlas project/deployment or local replica set;
- a database such as `locate_now_integration_<run-id>`;
- non-production Resend/OAuth/payment credentials only when testing providers;
- stable test phone/business identifiers that do not belong to real companies.

Set:

```dotenv
NEXT_PUBLIC_APP_URL=http://localhost:3000
MONGODB_URI=mongodb+srv://TEST_USER:TEST_PASSWORD@TEST_HOST/
MONGODB_DB_NAME=locate_now_integration
AUTH_SECRET=...
AUTH_RATE_LIMIT_SECRET=...
TRIAL_IDENTITY_HMAC_SECRET=...
TWO_FACTOR_ENCRYPTION_SECRET=...
TWO_FACTOR_RECOVERY_SECRET=...
OAUTH_TRANSACTION_SECRET=...
BILLING_TEST_MODE=true
CRON_SECRET=...
BILLING_CRON_SECRET=...
SUPER_ADMIN_EMAIL=admin.integration@example.test
SUPER_ADMIN_PASSWORD=local-only-strong-password
EMAIL_VERIFICATION_EXPOSE_DEV_LINK=true
```

`SUPER_ADMIN_PASSWORD` and the development verification link are accepted only
outside production. Never copy this integration configuration to Vercel
Production.

Seed:

```powershell
npm run billing:seed
npm run dev
```

Use a separate browser profile for the platform administrator and one profile
per company tenant. Use a real phone over an HTTPS Preview deployment for
geolocation tests; many browsers restrict geolocation on non-secure origins
other than localhost.

## Registration, email, and business verification

### Valid motor carrier

1. Register a US Motor Carrier with legal name, USDOT digits, registration
   state, business contact, address, representative, and authority agreement.
2. Confirm Company, owner User, Draft BusinessVerification, and TrustedDevice
   are created together.
3. Confirm no Subscription or trial exists.
4. Confirm operational pages/API are blocked.
5. Verify work email through the single-use link.
6. Submit and confirm Manual Review.
7. Approve in `/admin/verifications`.
8. Confirm Verified and operational navigation.

### Valid repair business

Register each non-carrier category with state registration plus website/public
profile. Confirm an MC number is not required. Confirm missing registration or
public presence is rejected.

### Validation and conflicts

Test:

- invalid USDOT characters;
- wrong MC/MX/FF prefix;
- invalid international phones;
- unsupported business category;
- duplicate submitted/verified USDOT;
- duplicate submitted/verified state registration;
- duplicate verified/suspended business phone;
- a request-more-information transition back to Draft and resubmission;
- rejection with a reason;
- applicant appeal from Rejected/Suspended;
- suspension blocking authenticated and recipient operations;
- search/status/pagination in the administrator queue;
- admin internal notes and complete audit history;
- company/admin responses never containing normalized match values, document
  object keys, encrypted metadata, or internal fields.

### Email verification

Test:

- resend response is identical for unknown, already verified, and pending
  accounts;
- only one active token exists per user;
- a resend invalidates the older token;
- token is carried in a URL fragment and removed before same-origin exchange;
- valid token verifies the current email once;
- consumed, expired, malformed, and email-changed tokens fail;
- configured TTL boundaries 10 and 1,440 minutes;
- an OIDC claim verifies only an exact matching email with provider
  `email_verified=true`;
- successful OIDC verification invalidates an outstanding email-link token;
- normal/production registration queues delivery without returning the raw
  token, while explicit non-production diagnostic mode returns the fragment URL;
- missing Resend configuration does not expose a token in production;
- business submission/operational access rejects unverified work email.

### Verification documents

With disposable private storage and scanner:

- missing/partial credentials and invalid HTTP/query/user-info endpoints fail
  closed before storage;
- `VERIFICATION_DOCUMENT_MAX_BYTES` boundaries 65,536 and 10,485,760, maximum
  file counts 1 and 10, and invalid configuration;
- missing/invalid/oversized `Content-Length`, extra multipart fields, duplicate
  file/type fields, empty file, and in-memory byte-count mismatch;
- valid PDF/JPEG/PNG plus extension, declared MIME, and magic-byte mismatch;
- scanner request Bearer/hash/MIME headers, timeout, non-2xx, malformed JSON,
  unknown verdict, Clean, and Infected;
- scanner/provider reference is hashed and raw reference/file name/object key is
  absent from normal responses/logs;
- random object keys reveal no tenant, business, or filename and storage
  requests contain no public ACL;
- upload/delete require same origin, verified work email, company-admin role,
  same tenant, Draft status, and the documented process-local limits;
- concurrent max-file uploads cannot exceed the configured count;
- storage failure writes no document record; record-attach conflict or audit
  failure attempts object cleanup;
- Draft deletion removes object/reference and writes audit; cross-system failure
  is surfaced for reconciliation;
- non-carrier submission requires at least one Clean document;
- admin download is `SUPER_ADMIN`-only, audited, attachment-only, no-store,
  sandboxed, frame-denied, and `nosniff`;
- the current admin page has no download button, so test the secured API with an
  approved client and record the UI gap;
- legacy rows without document ID/MIME/size/Clean evidence are migrated safely;
- orphan and retention jobs identify/delete only approved private objects.

## Trial abuse prevention

Use fresh, synthetic verified companies.

Test:

- explicit activation after verification;
- unverified and email-unverified company blocked;
- one eligible decision and one subscription;
- same company and new idempotency key returns the existing trial;
- same idempotency key is safe;
- same trusted cookie with a different account email;
- cleared localStorage but same secure cookie;
- missing cookie but preserved recovery mirror;
- same verified business phone with another email/device;
- same representative phone;
- same normalized USDOT on another device;
- same country/state/business registration;
- company domain alone does not hard block;
- shared IP alone does not block unrelated businesses;
- supporting overlap produces Manual Review;
- concurrent strong-claim attempts allow at most one;
- raw installation, cookie, IP, and identity inputs/hashes are absent from
  responses and logs;
- HMAC service fails closed in production without its dedicated secret;
- trial has 14 days, 10 links, one admin, zero dispatchers;
- a tenth link exhausts the trial;
- an eleventh link fails;
- no request/add-on usage is created by a denied activation.

For trial appeal/review, verify:

- only the company administrator of a Verified company can inspect/submit;
- only a company-owned Blocked Previous Trial or Manual Review decision is
  appealable;
- one 40–2,000 character appeal is accepted per company/decision and duplicate
  or concurrent submission remains one record;
- three-per-day company limits work across instances through the durable
  bucket;
- company responses omit raw/matched values, HMACs, internal notes, and
  activation error details;
- the paged administrator queue/detail is `SUPER_ADMIN`-only and status filters
  cannot escape the enum;
- approve/deny rejects a review reason shorter than 20 characters;
- internal notes are administrator-only and audited;
- an original or reevaluated confirmed previous-trial identity always blocks
  approval;
- a safe original Manual Review can reserve unique claims, start exactly one
  14-day/10-link trial, link claims to it, and finish Approved;
- concurrent approvals and duplicate requests do not create a second
  subscription;
- simulated failure after claim reservation releases only unbound claims,
  returns the appeal to Submitted, and records a safe error code;
- simulated success-before-finalization is recovered idempotently on retry;
- denial is idempotent and cannot race an Approving decision;
- audit responses expose only allowlisted metadata and never internal
  identities.

## Tracking and lifecycle

Use one verified sender profile and a separate real phone.

### Consent and first location

1. Create a request and record usage increment by exactly one.
2. Verify the raw token is shown once and only a hash exists in MongoDB.
3. Open the link; confirm GPS has not been called and the assignment shows the
   Verified legal name/badge, requester/department, job number, unit, reason,
   sharing duration, expiry, and support phone when supplied.
4. Confirm the public response omits driver phone, internal notes, account
   email, verification documents/results, billing data, and internal company
   fields.
5. Switch through English, Spanish, Hindi, Punjabi, and French; inspect every
   visible state.
6. Select live sharing, read the permission instruction, then grant precise
   location.
7. Confirm Waiting for Permission then Active, first location, latest snapshot,
   capture/receive times, accuracy, and audit events.

### Permission/device errors

Test:

- permission denied;
- permission revoked after starting;
- GPS disabled/unavailable;
- browser without Geolocation;
- poor first accuracy;
- request expired;
- request ended by sender;
- old replaced link;
- business suspended;
- page backgrounded and phone locked.

No state should imply guaranteed background tracking.

### Adaptive and offline delivery

Test with controlled/mocked readings and a throttled network:

- first usable reading sends immediately;
- fast movement approximately every 9 seconds and distance threshold;
- normal movement approximately every 15 seconds;
- stationary approximately every 45 seconds;
- significant accuracy improvement sends immediately;
- every browser callback is not transmitted;
- network/timeout/429/5xx events enter IndexedDB;
- invalid/unauthorized/expired/replaced/stopped events do not queue;
- queue deduplicates, caps at 100, expires at 24 hours, and flushes batches of
  20;
- reconnection flushes the newest valid data;
- duplicate `clientEventId` returns success without duplicate storage;
- capture time over 24 hours old or over 5 minutes future is rejected;
- invalid latitude, longitude, accuracy, heading, and speed are rejected.

### Recipient stop/restart

1. Go offline and accumulate queued readings.
2. Select Stop Sharing.
3. Confirm watcher cleared, queue cleared, state Recipient Stopped, audit event,
   and request remains open.
4. Reconnect and prove the discarded coordinates never arrive.
5. Attempt a forged location while stopped; expect `409 RECIPIENT_STOPPED`.
6. Restart explicitly, grant permission, and confirm Active resumes.
7. Test one-time sharing sends one event then reaches Recipient Stopped.

### Sender-only lifecycle

Test creator, another dispatcher, company administrator, another tenant, and
recipient:

- creator/admin can mark sent, end, complete, cancel, or expire open requests;
- unrelated dispatcher cannot manage another dispatcher's request;
- another tenant cannot read or mutate;
- recipient has no close/delete/complete action and forged calls fail;
- end confirmation is shown;
- terminal token rejects GET, location POST, and recipient PATCH;
- terminal request archives only from an allowed state;
- request/audit transition is atomic under concurrent updates.

### Regeneration

Test:

- creator/admin only;
- open/unexpired only;
- new 256-bit raw token shown once;
- old hash retained only for rejection;
- old token returns `410 LINK_REPLACED`;
- new request state is Link Replaced until new link open, then Link Opened;
- no additional usage consumption;
- audit includes actor/version/no usage;
- concurrent/retried regeneration cannot leave an unknown usable token.

### Stale/offline maintenance

With controlled clocks:

- defaults are Delayed after 30 seconds and Offline after 120 seconds;
- Stale accepts only 30–3,600 seconds and Offline only 60–86,400;
- an Offline value earlier than Stale + 30 is raised to that minimum;
- sender-list GET persists the current tenant's states and scheduled maintenance
  persists all tenants;
- an Active request becomes Location Stale at the configured threshold;
- accepted-location age becomes Recipient Offline according to policy;
- a fresh accepted location returns to Active;
- Recipient Stopped is never overwritten by stale/offline maintenance;
- terminal and expired requests are untouched;
- repeated updater runs are idempotent;
- the current updater does not create transition notifications/audits, so tests
  and product copy must not claim that delivery.

## Coordinates

Test:

- boundaries -90/90 latitude and -180/180 longitude;
- NaN/infinity/out-of-range rejection;
- comma and whitespace formats;
- supported HTTPS Google Maps query/path forms;
- rejection of JavaScript, HTML/control characters, HTTP, and non-Google hosts;
- six-decimal copy latitude, longitude, both, and full details;
- safe point and satellite URLs;
- static sharing contains no tracking token;
- manual pin is visibly distinct and does not change `latestLocation`;
- return-to-live action;
- captured vs received time and offline label.

For optional reverse geocoding, verify:

- both provider URL and key are required; production rejects an HTTP endpoint;
- an unconfigured environment returns `REVERSE_GEOCODING_UNAVAILABLE` and does
  not expose a misleading address action;
- cross-origin, unverified-company, and non-entitled requests fail;
- the provider receives finite coordinates as query parameters and a
  server-only Bearer key;
- `formattedAddress`, `display_name`, and `address` response variants work;
- empty, malformed, timeout, non-2xx, and provider-rate-limit responses map to
  safe failures without leaking payload/key data;
- repeated points in the same five-decimal bucket use the cached approximate
  address;
- cache TTL accepts 1–720 hours, defaults to 168, and expired records are
  refreshed;
- every returned/displayed value is labeled **approximate address** and never
  overwrites `latestLocation`.

Paid outbound coordinate APIs/webhooks, history export, and route replay are not
implemented. Record those cases as Not Implemented.

## Billing and entitlements

### Catalog

Verify:

- all 249 country options, with India/Canada/US first;
- INR, CAD, and USD assignment from server-owned company country;
- no self-service paid price outside launch markets;
- exact seeded plan limits/prices;
- trial allowance reconciled to 10;
- request packs in all three launch currencies;
- default pack eligibility only Business/Professional.

### Direct paid and lifecycle

Test:

- a newly Verified company can view regional catalog and start paid checkout
  without accepting a trial;
- Pending Payment has no feature access;
- Test completion activates the selected plan visibly as Test;
- upgrade, downgrade capacity blocker, scheduled downgrade, period-end and
  immediate cancellation, reactivation, payment failure, grace expiry, refund,
  and manual subscription;
- duplicate checkout and completion idempotency;
- annual monthly window and optional pooled usage;
- usage warnings at 70/90/100;
- request creation consumes once; ping/regeneration do not.

### Add-on invariant

Forge API calls in addition to checking UI:

- Free Trial checkout blocked;
- Starter checkout blocked;
- Free Trial/Starter completion of a previously created payment blocked;
- Free Trial/Starter consumption ignores stored pack value;
- inactive/suspended/unverified company blocked;
- wrong region/currency/pack/plan blocked;
- Business/Professional active same-currency pack succeeds;
- duplicate payment cannot create two PurchasedAddOn rows;
- included allowance is consumed before add-on;
- pack expiry/exhaustion;
- country change after checkout requires manual review.

### Provider sandbox

For Stripe and Razorpay separately:

- valid signature accepted;
- invalid/stale signature rejected;
- duplicate event ignored safely;
- supported success/failure/subscription/cancellation/refund events reconcile;
- mismatched payment/company/region cannot activate;
- provider IDs match the catalog;
- no Test record is presented as live.

Do not enable live billing based only on pure HMAC unit tests.

## Authentication and security

Test:

- password success/failure and unknown-account timing path;
- login, registration, reset, email, device, and 2FA durable limits;
- exact Origin and Referer acceptance;
- missing, malformed, cross-origin, and protocol downgrade rejection;
- safe methods unaffected;
- secure/HTTP-only/SameSite cookies in production;
- session expiry and `sessionVersion` revocation;
- 2FA enrollment, current TOTP, replay rejection, one-use recovery code, disable,
  and session revocation;
- password reset enumeration safety, 30-minute expiry, one-time use, old
  password rejection, and old-session revocation;
- Google/LinkedIn linking and login, state/nonce/PKCE, mismatched email, and
  2FA handoff;
- CSP, HSTS, MIME, referrer, frame, and geolocation policy on production;
- raw tokens/hashes and secrets absent from HTML, JSON, browser storage,
  telemetry, and logs;
- cross-tenant requests, billing, branches, users, coordinates, invoices, and
  audit access blocked;
- platform-admin actions audited;
- cron endpoints reject missing/invalid secrets.

Use an intercepting proxy or browser network panel for response/header review,
but redact raw bearer links before saving evidence.

## Dashboard, responsive, and accessibility

Check widths 375, 768, 1024, and 1440 pixels:

- no horizontal page scroll;
- no content hidden by navigation;
- touch targets at least 44 by 44 CSS pixels;
- keyboard-only operation and visible focus;
- logical headings and landmarks;
- labels for icon-only controls;
- status is not communicated by color alone;
- error/loading/empty/success feedback for every async operation;
- modal focus and Escape/close behavior;
- reduced-motion preference disables nonessential motion;
- WCAG AA text contrast;
- all five recipient languages fit without clipping;
- 200 percent zoom and mobile orientation change.

The dashboard requests 30 rows per page, uses server-side text/status filtering,
and exposes cursor-based **Load more**. The API also accepts `from`/`to` and
caps a page at 100. Test stable cursor ordering under concurrent updates,
escaped text search, invalid cursors, cross-tenant filters, and large-company
query plans. Dispatcher, branch, request-type, freshness, accuracy, and complete
date-filter controls remain separate UI work.

## Real-device/browser matrix

Run at minimum:

| Platform | Browser | Cases |
| --- | --- | --- |
| Android current supported | Chrome | Permission, precise/coarse, live, offline, stop/restart, background, lock, reopen. |
| iPhone current supported | Safari | Permission, precise toggle, live, offline, stop/restart, background, lock, reopen. |
| Windows/macOS | Chrome/Edge | Sender dashboard, sharing, clipboard, QR download, keyboard. |
| macOS/iOS | Safari | Sender/recipient rendering, IndexedDB, native share. |
| Firefox supported desktop/mobile | Firefox | Geolocation, IndexedDB, clipboard fallback, CSP. |

Also test slow 3G/high latency, intermittent loss, airplane mode, provider
timeouts, and browser storage restrictions.

Expected limitation: background/locked-screen GPS may pause. The test passes
when the UI explains this honestly and safely recovers in the foreground, not
when it pretends uninterrupted delivery.

## Performance and data-access checks

- inject failure after each request-creation write and confirm request,
  base/add-on/overage allowance, and audit all commit or all roll back;
- inject failure during location ingest and confirm ping, latest
  snapshot/counters/state, and related audit/in-app state all commit or all roll
  back;
- inject failure during recipient stop/restart and confirm state, audit, and
  in-app notification all commit or all roll back;
- retry the same usage/client-event idempotency key without duplicate value;
- confirm external email/provider delivery is not attempted before transaction
  commit;
- confirm a standalone/non-transaction MongoDB topology fails preflight instead
  of silently degrading atomicity;
- request-list response time at realistic tenant volume;
- index use for company/status, token hash, expiry, latest received, verification
  queue, trial claim, subscription, and audit queries;
- no unbounded response or collection scan;
- latest snapshot avoids full history on summary paths;
- retention TTL and maintenance lag;
- Vercel function duration/memory and MongoDB connection reuse;
- queue flush respects event rate/batch limits;
- no N+1 provider or database calls on dashboard polling.

The request list reads `TrackingRequest.latestLocation` rather than aggregating
retained pings. It uses a 30-row default, 100-row maximum, server filtering, and
an opaque cursor. Benchmark first page, deep cursor, text/status/date filters,
freshness updates, and polling under realistic per-tenant volume.

## Release evidence template

```text
Release commit:
Preview URL:
Production deployment ID/URL:
Node/npm:
MongoDB environment:

npm install:
npm run lint:
npm run typecheck:
npm test (count):
npm run build:
git diff --check:

Database integration:
Android Chrome:
iPhone Safari:
Accessibility:
Security headers/origin:
Email/Resend:
Google:
LinkedIn:
Stripe test:
Razorpay test:
Cron:

Known failures/blockers:
Risk owner/decision:
Tested by:
UTC completed:
```

Do not mark the release complete while any safety, tenant-isolation,
verification, trial-reuse, sender-only lifecycle, add-on, email, or raw-token
test is failing or untested.
