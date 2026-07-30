# Locate Now production upgrade plan

Status: implementation plan approved for incremental execution  
Audit date: 2026-07-29  
Baseline commit: `1012eb3` (`Add company coordinate sharing`)

## Purpose

This plan upgrades the existing Locate Now application in place. It preserves the
working Next.js, MongoDB, authentication, billing, tracking-link, localization,
and company-dashboard foundations while making the product business-only,
verification-gated, consent-first, and suitable for a reviewed production
launch.

The launch audience is limited to legitimate trucking, fleet, roadside,
towing, recovery, and commercial truck-repair organizations. The product must
not be positioned or opened for general consumer, family, dating, surveillance,
or covert-tracking use.

## Architecture found

- Next.js App Router and TypeScript provide the web UI and route handlers.
- MongoDB/Mongoose models contain company, user, session, tracking, audit,
  notification, billing, plan, payment, invoice, and usage records.
- Authentication supports password login, password reset, TOTP two-factor
  authentication, and explicit Google/LinkedIn account linking.
- Sessions use HTTP-only cookies and server-side session-version checks.
- Tracking uses high-entropy recipient tokens whose hashes, rather than raw
  tokens, are stored. Browser geolocation posts tenant-associated location
  records through a public token route.
- Billing has regional catalog support, local currency assignment for India,
  Canada, and the United States, plan lifecycles, request usage, add-on packs,
  test payments, and Stripe/Razorpay provider abstractions.
- English and Spanish recipient strings exist; other required recipient
  languages do not yet exist.
- Unit and contract tests use Vitest. The audit baseline is 77 passing tests;
  lint and type-check also pass. The production build will be rerun after the
  planned changes.

## Audit findings

### Critical

1. Registration creates an active company and immediately starts a trial before
   business verification.
2. Billing and entitlement reads can implicitly create a trial when a
   subscription is missing.
3. There is no durable business, verified-phone, registration-number, domain,
   or trusted-installation trial-reuse decision.
4. Trial and Starter add-on denial is not a hard server invariant. Starter is
   explicitly included in seeded pack eligibility, while a trial can pass when
   an unrestricted pack is created.
5. Payment completion does not recheck current plan, verification, company
   suspension, pack, or subscription eligibility before activating an add-on.
6. Previously purchased add-on credits remain consumable after a move to Free
   Trial or Starter.
7. The recipient currently completes the whole request when pressing its stop
   control, violating the sender-only lifecycle and consent-revocation rule.
8. Add-on activation is a read-then-create/write sequence without a unique
   purchase-payment invariant or transaction, so concurrent provider events
   can double-activate credit.

### High

1. Company authorization has no verification-aware guard. Unverified companies
   can reach tracking, team, branch, export, billing, API, and add-on operations.
2. Tracking status values cannot represent link-open, permission, stale,
   recipient-stopped, sender-ended, replaced, or archived states.
3. Location events have device sequence deduplication but no stable client event
   ID and no denormalized latest-location snapshot for efficient dashboards.
4. Retryable tracking events use `localStorage`, not bounded IndexedDB storage.
5. Request creation, usage consumption, trial activation, link regeneration,
   audit creation, and add-on activation are not consistently transactional.
6. Password registration has no business-email verification.
7. Rate limiting is process-memory based in key public flows, which is not
   reliable across Vercel instances.
8. Existing tests are mostly pure contracts; database-backed route,
   transaction, abuse, lifecycle, and browser flows are largely uncovered.

### Medium

1. `next.config.ts` does not set the required browser security headers.
2. Same-origin validation permits requests without an Origin header.
3. The landing page is general dispatch marketing rather than a verified,
   trucking/repair-focused B2B proposition.
4. Legal pages are labelled as a test release and the required policy
   structures are missing.
5. Some header/help/notification controls do not lead to a complete operational
   flow.
6. Recipient translations do not yet cover Hindi, Punjabi, and French.
7. The current static coordinate share is useful, but manual coordinate search,
   distinct manual pins, reverse-geocoding abstraction, and paid export
   entitlement paths are incomplete.
8. Garbled punctuation exists in current metadata/legal copy and must be
   normalized to UTF-8-safe text.

## Non-negotiable lifecycle

- Only an authenticated sender or authorized company administrator can end,
  expire, complete, archive, delete, or regenerate a request.
- “Stop sharing from this device” stops that browser watcher, drops its queued
  events, records `RECIPIENT_STOPPED_SHARING`, changes the sender-visible state
  to `RECIPIENT_STOPPED`, and keeps the request active.
- The same recipient may restart while the request and current token remain
  valid.
- Ending by the sender invalidates every active token and rejects future
  locations.
- Link regeneration never exposes an old raw token, does not consume another
  request allowance, and returns the new raw token once.

## Dependency order

1. Data contracts, normalization, verification models, and trial identity
   models.
2. Verification-aware access policy and onboarding/admin review.
3. Trusted installation binding and explicit, idempotent trial activation.
4. Central entitlements and billing enforcement at checkout, completion, and
   consumption.
5. Tracking state machine, recipient consent stop/restart, token replacement,
   event idempotency, and latest-location snapshot.
6. IndexedDB retry queue and adaptive tracking.
7. Sender dashboard, coordinate tools, notification settings, and recipient
   localization.
8. Landing, legal structures, browser security headers, documentation, and full
   validation.

## Planned modifications

Every application change must correspond to an entry below. New files may be
split when that keeps concerns testable, but must not broaden the stated scope.

| File | Current problem | Proposed correction | Risk | Test required |
| --- | --- | --- | --- | --- |
| `models/core.ts` | Company and request records lack verification and the required tracking states/snapshots. | Add business-verification projection, complete request lifecycle, sender/recipient event fields, latest-location snapshot, token-generation metadata, source and client event ID. Add compound indexes for tenant/status/freshness/expiry. | Critical: migration compatibility and state transitions. | Schema/index contracts, legacy-record defaults, valid/invalid transitions, duplicate location event. |
| `models/business-verification.ts` (new) | No structured business verification exists. | Add allowed business types, required legal/representative/registration fields, normalized and display values, document metadata, provider result, status, risk, review, appeal, and audit fields. | Critical: sensitive business data and false decisions. | Carrier/repair validation, invalid prefixes, duplicate identifiers, review transitions, redacted serialization. |
| `models/trial.ts` (new) | No durable trial identity or trusted-device records exist. | Add `TrustedDevice`, `TrialIdentity`, `TrialEligibilityDecision`, and `TrialRiskEvent`; store keyed hashes only; use unique indexes for strong claims and immutable decisions. | Critical: false blocks, race conditions, privacy. | Same installation/phone/USDOT/registration, domain-plus-match, shared IP, unique-index race, redaction. |
| `models/billing.ts` | Add-on payment uniqueness and explicit tier policy are incomplete. | Add unique purchased-add-on payment index, canonical feature keys, activation/idempotency fields, and a non-destructive paused/ineligible representation. | Critical: double credit or lost paid value. | Concurrent completion, one pack grants exactly one quantity, downgrade pause. |
| `models/index.ts` | New models are not exported. | Export verification and trial models without circular imports. | Low. | Import/compile contract. |
| `lib/business/normalization.ts` (new) | Identity input is not normalized consistently. | Normalize USDOT, MC/MX/FF, jurisdictional registration, E.164-like phone input, work domain, and display values; reject unsupported business types. | High: duplicate evasion or collision. | Normalization tables, Unicode/punctuation, invalid prefix/digits, public email domains. |
| `lib/business/providers.ts` (new) | No provider boundary exists. | Define `BusinessVerificationProvider`; implement manual fallback and server-only FMCSA adapter with no request-time scraping. | High: external data mismatch. | Manual fallback, configured provider, timeout/error to manual review, comparison rules. |
| `lib/business/service.ts` (new) | Verification submission/review rules are scattered or absent. | Centralize submit, risk evaluation, approve, reject, request-more-information, suspend, appeal, document redaction, and audit behavior. | Critical: unauthorized approval or tenant leak. | Role/tenant matrix, transition table, duplicate identifiers, provider failure, audit creation. |
| `lib/trial/identity.ts` (new) | No privacy-preserving identity hashing exists. | Use a dedicated HMAC secret for business/device/IP claims; parse only limited browser/OS/device/locale/timezone/screen buckets; never use canvas/audio/font signals. | Critical: secret misuse and invasive data collection. | Stable HMAC, secret absence, IP supporting-only, no raw components returned. |
| `lib/trial/service.ts` (new) | Trial creation checks only company subscription existence. | Implement `evaluateTrialEligibility` and idempotent activation after verification. Hard-block confirmed company, phone, USDOT, registration, representative phone, or trusted installation reuse; domain requires another match; IP never hard-blocks alone. | Critical: free-trial abuse or legitimate-company denial. | All requested reuse scenarios, shared IP, manual review, appeal, paid conversion, concurrent activation. |
| `lib/trial/device.ts` (new) | No trusted browser installation binding exists. | Issue a random installation binding in a `Secure`, HTTP-only, SameSite cookie; accept a separate browser recovery mirror; persist server hashes and bounded supporting signals. | Critical: cookie theft/tampering and overclaiming physical-device identity. | Cleared storage with cookie, recovery mirror, tampering, expiry/revocation, different email. |
| `lib/entitlements.ts` (new) | Feature checks are split across plan flags, numeric limits, and UI inference. | Define canonical feature keys and one `canUseFeature` result with allowed/code/message/limits. Hard-deny add-on purchase and consumption for `FREE_TRIAL` and `STARTER`. Require verified, active, paid base subscription for every add-on. | Critical: billing bypass. | Plan/status/verification/provider matrix, quantity limits, structured denial messages. |
| `lib/auth.ts` | Session checks know only active/suspended company state; legacy trial hook duplicates billing behavior. | Add onboarding-safe and verified-company guards; preserve security/settings access pre-verification; remove implicit/unused trial paths only after caller migration. | Critical: operational access bypass. | Verification status access matrix, company suspension, role checks, session revocation. |
| `lib/http.ts` | Important limits are memory-local and same-origin writes may omit Origin. | Add strict browser-write origin/CSRF policy and route durable rate-limit callers through a shared backing store while retaining explicit webhook/cron exceptions. | High: serverless bypass or blocked legitimate clients. | Same/foreign/missing Origin, webhook exception, multi-instance rate-limit contract. |
| `lib/db.ts` / `lib/db-transaction.ts` (new if needed) | Multi-record invariants are not consistently transactional. | Provide transaction wrapper for replica-set deployments and a documented, fail-closed production policy; allow explicit test fallback only. | High: partial writes and unsupported topology. | Commit/rollback/retry, duplicate key mapping, unsupported production topology. |
| `lib/billing/domain.ts` | Base subscription access is incorrectly reused as add-on eligibility. | Keep lifecycle access separate and add pure paid-base/add-on decisions or delegate to central entitlement service. | Critical: Trial/grace eligibility leak. | Table tests for all plan and lifecycle combinations. |
| `lib/billing/seed.ts` | Default packs include Starter and trial permits an extra dispatcher. | Seed request packs only for Business/Professional eligible tiers, keep trial to the verified owner, and idempotently reconcile catalog records. | High: existing catalog drift. | Seed idempotency, every currency excludes Trial/Starter, preserved paid catalog. |
| `lib/billing/service.ts` | Trial starts implicitly; add-on creation/completion/consumption have bypasses and non-atomic writes. | Remove implicit trial creation; invoke central entitlement at duplicate checkout, new checkout, completion, and credit consumption. Revalidate stale checkouts and atomically claim/activate payments. Preserve ineligible purchased value as paused, not deleted. | Critical: unauthorized or double entitlement. | Trial/Starter forged checkout, unrestricted pack, downgrade/suspend before webhook, duplicate provider event, credit pause. |
| `lib/billing/api.ts` | Trial/add-on handlers do not expose verification-aware structured decisions. | Require verified company for operational billing, route trial activation through explicit eligibility, validate add-on tiers, and return stable denial codes. | High. | Route tests for verification, paid plan, inactive subscription, provider unavailable. |
| `lib/billing/webhooks.ts` | Event-ID dedupe cannot prevent two event types activating one payment. | Keep signature/event validation and delegate to atomically claimed, eligibility-rechecked completion. Mark ineligible paid events for review/refund handling. | Critical: duplicate credit. | Stripe/Razorpay concurrency, stale eligibility, invalid signature. |
| `app/api/auth/register/route.ts` | Signup creates full operational access and a trial. | Validate allowed B2B category and authority agreement; create company, owner, and verification draft transactionally; bind trusted installation; do not start trial. | Critical: compliance and partial account creation. | Valid carrier/repair, unsupported category, rollback, no subscription after registration. |
| `components/auth-form.tsx` | Signup collects insufficient business evidence. | Add accessible staged business fields, validation, clear verification/trial wording, device-recovery mirror, and no unfinished social controls. | High: signup abandonment and inconsistent server payload. | Form validation, keyboard/mobile, server errors, legal links, OAuth linking behavior. |
| `app/signup/page.tsx` | Page implies immediate generic company access. | Reframe as verified trucking/repair business application and explain approval and one-trial rules. | Medium. | Copy and accessibility assertions. |
| `app/api/device/installation/route.ts` (new) | No secure trusted-installation endpoint. | Bind/recover installation cookie with rate limits and return only non-sensitive status. | Critical: trial identity takeover. | Cookie flags, tamper/recovery, no raw server hash, rate limit. |
| `app/api/verification/**` (new) | Companies cannot submit or inspect verification. | Add company-scoped draft/submission/status/appeal endpoints with strict schemas, upload-provider boundary, and redacted responses. | Critical: document exposure and tenant leaks. | Access matrix, validation, upload limits/types, cross-tenant denial. |
| `app/api/admin/verifications/**` (new) | Platform has no verification queue. | Add super-admin queue, review actions, notes, provider results, appeal, and immutable audit timeline. | Critical: unauthorized approval. | Admin auth, pagination/filter, transition rules, action audit. |
| `app/verification/**` (new) | No pre-approval onboarding/status UI exists. | Build business-specific onboarding, status, request-more-information, rejection/appeal, and support experiences. | High: confusing blocked accounts. | Responsive/keyboard/screen-reader states and direct URL guards. |
| `app/admin/verifications/**` (new) | No review UI exists. | Build operational queue with risk indicators, comparisons, document signed-link actions, notes, and explicit confirmations. | Critical: sensitive data. | Admin-only, redaction, confirmation, audit, pagination. |
| `components/workspace-frame.tsx` and dashboard layouts | Navigation exposes forbidden operations pre-verification. | Render a verification-aware navigation allowlist while retaining server enforcement. Make Help and notifications functional destinations. | High. | All verification states, roles, mobile navigation. |
| `app/api/trial/activate/route.ts` (new) | Trial activation is not explicit or idempotent. | Require verified owner, trusted installation, origin/CSRF, durable rate limit, and idempotency key; call transactional eligibility service. | Critical: abuse and races. | Reuse signals, retry, shared IP, manual review, standard denial copy. |
| `app/api/requests/route.ts` | Request creation can trigger implicit trial and lacks verification/explicit feature guard. | Require verified company and `BASIC_LOCATION_REQUEST`; preserve tenant and usage idempotency; create request/usage/audit transactionally. | Critical. | Unverified/no-subscription blocked, eligible trial/paid allowed, retry consumes once. |
| `app/api/requests/[id]/route.ts` | Lifecycle supports only cancel/complete and does not cover sender-only end/archive/expiration. | Implement authenticated transition service with role/company filters, confirmation inputs, actor/timestamp audit, and token invalidation. | Critical: unauthorized request ending. | Cross-tenant/recipient denial, transition table, open-recipient result. |
| `app/api/requests/[id]/regenerate/route.ts` (new) | Secure token regeneration is absent. | Authenticated, confirmed, idempotent regeneration; hash new token, invalidate old generation, audit, return raw token once, consume no request. | Critical: token recovery/replay. | Old token 410, new token works, duplicate idempotency, no extra usage, raw old token unavailable. |
| `app/api/track/[token]/route.ts` | Recipient stop completes request; statuses are limited; timestamps allow excessive skew; event ID is absent. | Restrict recipient transitions, add open/waiting/active/stopped/offline events, stop only device sharing, accept restart, enforce token generation/state, tighter clock skew, idempotent client event IDs, and latest snapshot update. | Critical: privacy violation and duplicate/stale data. | Stop/restart, ended/replaced/expired token, invalid coordinates/skew, duplicate event, rate burst. |
| `lib/tracking-delivery.ts` | Delivery mutation updates only a small active-state subset. | Make status/freshness/latest-location mutation atomic and generation-aware; never reopen sender-ended requests. | Critical: race with sender close. | Concurrent ping/end/regenerate, stale state, latest snapshot. |
| `lib/tracking-state.ts` (new) | State rules are implicit across client and API. | Define sender/recipient transition tables and terminal/token validity semantics. | Critical. | Exhaustive pure transition tests. |
| `lib/tracking-queue.ts` and `lib/tracking-adaptive.ts` (new client modules) | Queue and send cadence are embedded in a large component and use localStorage. | Add bounded IndexedDB queue, age limit, retry classification, batching/dedupe, and time+distance adaptive scheduling. | High: lost location or battery/network overuse. | Queue persistence/flush/drop rules, 429 retry, non-retry 4xx, stationary/moving cadence. |
| `app/track/[token]/tracking-client.tsx` | Stop completes the request; queue is localStorage; only English/Spanish; hard-coded states remain. | Use refs for watcher/latest/queue/stop/request state; explicit consent; stop and restart device sharing; adaptive sends; IndexedDB; all strings translated in EN/ES/HI/PA/FR; mobile status guidance. | Critical: consent and reliability. | Permission states, first position, stop/restart, offline/background/reopen, locale coverage. |
| `app/track/[token]/page.tsx` | Recipient assignment lacks full verified-sender/service context. | Return redacted verified legal name/logo/dispatcher/job/unit/reason/duration/support details without exposing secrets. | High: misleading identity or PII leak. | Redaction, expired/replaced/suspended sender, localization. |
| `public/sw.js` | Service worker behavior is not designed around the new queue lifecycle. | Limit it to safe static/app-shell behavior; do not imply background GPS; coordinate cache invalidation with releases. | Medium. | Update/offline shell and no background-location claim. |
| `components/dashboard-pages.tsx` and request detail components | Dashboard does not expose the complete dispatch state/search/filter/action set and can aggregate histories. | Use latest snapshot for paginated rows; add status/freshness/accuracy, coordinate actions, sender-only end/regenerate/reshare, and details-only history loading. | High: operational mistakes and query load. | Search/filter/pagination, action auth, empty/loading/error states, no history scan on list. |
| `app/api/dashboard/route.ts` or current dashboard data route | Current list contract is not cursor-oriented and lacks all operational fields. | Add tenant-scoped cursor pagination, indexed filters/search, latest snapshot, creator, expiration, and entitlement locks. | High: cross-tenant/query performance. | Cursor stability, filters, index-supported query shape, cross-tenant denial. |
| `lib/location-coordinates.ts` | Format/map helpers exist but paste parsing and manual-pin rules are incomplete. | Add strict coordinate and supported Google Maps URL parser, URL-safe map/satellite builders, and manual-vs-live model helpers. | Medium: wrong map or injection. | Accepted formats, invalid ranges, JavaScript/HTML rejection, URL encoding. |
| Coordinate UI/API files (new or current request details) | No “Go to coordinates,” manual pin, or reverse-geocoding boundary. | Add a labelled, non-destructive manual pin; copy latitude/longitude/details; paid-gated exports/API; server-only cached/rate-limited reverse-geocoding provider. | High: confusing manual data with live GPS or exposing keys. | Manual/live distinction, provider failure/rate limit, entitlement and tenant checks. |
| Notification model/API/settings pages | Preferences and requested operational event types are incomplete. | Add per-user in-app preferences for link opened, permission, first location, stale, stopped, offline, expiry, regeneration, and jump. Hide unavailable paid providers. | Medium: alert fatigue or misleading controls. | Preference persistence, event delivery/dedupe, absent provider UI. |
| `app/dashboard/billing/billing-client.tsx` | Starter is treated as add-on eligible and client logic can drift. | Render the server entitlement decision; lock Trial and Starter with “Available on Business or higher”; expose actionable denial messages. | High: misleading purchase path. | Trial/Starter/Business/suspended/unverified/provider states. |
| `app/api/team/route.ts` | Trial and unverified accounts can invite users. | Require verification plus `TEAM_MEMBERS`; Free Trial remains owner-only. | High. | Trial/unverified blocked, paid quantity enforced. |
| `app/api/branches/route.ts` | Numeric limit alone controls branch creation. | Require verification plus `MULTIPLE_BRANCHES`. | High. | Trial/unverified blocked, paid plan accepted. |
| `app/api/requests/export/route.ts` | Feature check lacks verification and canonical entitlement result. | Require verified company and central `CSV_EXPORT`; preserve server tenant filtering. | High. | Trial/Starter/unverified/cross-tenant blocked, eligible paid allowed. |
| `next.config.ts` | Required response security headers are absent. | Add CSP, HSTS in production, `nosniff`, strict referrer policy, frame ancestors, and Permissions Policy that permits same-origin geolocation. | High: XSS/clickjacking or broken tracking. | Header contract and real geolocation prompt on tracking route. |
| `app/layout.tsx` | Metadata is generic and contains garbled punctuation. | Use trucking/repair B2B metadata and UTF-8-safe copy. | Medium. | Metadata snapshot and social-card paths. |
| `app/page.tsx`, `app/globals.css`, and landing components | Landing page is generic and does not explain verification, consent, trial/add-on, or browser limitations. | Build the required operational sections using the existing trust teal/blue design system, large touch targets, reduced-motion support, accessible status colors, and modest animations. | Medium: conversion/accessibility regressions. | Responsive visual QA, keyboard, reduced motion, performance and links. |
| `app/privacy/page.tsx`, `app/terms/page.tsx`, `app/legal.css` | Pages are test-release placeholders and contain encoding errors. | Replace test-release language with counsel-review-ready structures and clear consent/prohibited-use/trial limitations. | High: legal copy must not be represented as final advice. | No “test release,” legal-review notice present, nav/link checks. |
| New legal policy routes | Required policy structures are absent. | Add Location Consent, Acceptable Use, Data Retention, Refund/Cancellation, Business Verification, Trial Fair Use, DPA, and Prohibited Use pages with consistent navigation and counsel-review labels. | High: jurisdiction-specific review remains external. | Route/link/heading/accessibility checks and prohibited-use content. |
| `README.md` | Does not describe the production verification/trial/lifecycle design or setup. | Update product scope, local setup, architecture links, scripts, limitations, and production checklist. | Low. | Command/link review. |
| `.env.example` | Verification, trial HMAC, upload/scanning, durable limits, and reverse geocoding variables are absent. | Add placeholders only, group server-only/public variables, and document rotation/required status. | Critical if a secret is accidentally exposed. | Secret-name scan and environment validation tests. |
| `docs/ARCHITECTURE.md` | Missing. | Document trust boundaries, route/model flow, tenancy, transactions, and provider boundaries. | Low. | Link and architecture review. |
| `docs/BUSINESS_VERIFICATION.md` | Missing. | Document categories, country/provider rules, manual review, documents, retention, and admin operations. | Medium. | Policy/code consistency review. |
| `docs/TRIAL_ABUSE_PREVENTION.md` | Missing. | Document signals, HMAC storage, hard/soft matches, appeal, retention, and browser limitations. | High. | Policy/code consistency and privacy review. |
| `docs/TRACKING_LIFECYCLE.md` | Missing. | Document state machine, consent, recipient stop/restart, sender end, regeneration, and token semantics. | High. | Transition tests match document. |
| `docs/BILLING_ENTITLEMENTS.md` | Missing. | Document canonical features and exact Trial/Starter/add-on policy. | High. | Entitlement matrix test matches document. |
| `docs/SECURITY.md` | Missing. | Document headers, cookies, CSRF/origin, rates, audit, secret/data handling, incident and key rotation notes. | High. | Security test/checklist review. |
| `docs/DEPLOYMENT.md` | Missing. | Document Mongo replica-set/Atlas, Vercel variables, indexes/migrations, providers, billing webhooks, email, rollback, and post-deploy smoke test. | High. | Clean-environment rehearsal. |
| `docs/ENVIRONMENT_VARIABLES.md` | Missing. | Define every variable, server/public exposure, required/optional status, and rotation owner. | High. | Compare automatically with `.env.example`/source references. |
| `docs/TESTING.md` | Existing coverage does not include the production flows. | Expand commands, fixtures, Mongo integration, E2E device matrix, security checks, and manual browser limitations. | Medium. | Documentation command rehearsal. |
| `tests/billing*.test.ts` | Catalog tests do not assert Trial/Starter exclusion and service bypasses are untested. | Add central policy, catalog, checkout, completion, downgrade, webhook, and idempotency cases. | Critical. | Required billing scenarios from the specification. |
| `tests/business-verification.test.ts` and route/integration tests (new) | Verification has no coverage. | Test normalization, validation, provider fallback, admin decisions, access restrictions, tenant isolation, and redaction. | Critical. | Required registration/verification matrix. |
| `tests/trial-eligibility.test.ts` and integration tests (new) | Trial reuse has no coverage. | Test every strong/supporting signal, cookie/storage recovery, shared IP, appeal, conversion, concurrency, and immutable decision log. | Critical. | Required trial-abuse matrix. |
| `tests/tracking*.test.ts` and E2E tests | Consent/lifecycle/adaptive/queue/regeneration flows are uncovered. | Add pure state/cadence/queue tests, API integration tests, and mobile browser E2E coverage. | Critical. | Required tracking, coordinate, security, Android/iOS/manual scenarios. |
| `tests/security.test.ts` (new) | Headers, origin, redaction, cross-tenant, and unauthorized transitions are not comprehensively tested. | Add route/header/secret/token/tenant/rate contract coverage. | Critical. | Required security matrix. |

## Data migration and rollout

1. Add new fields with backward-compatible defaults and deploy indexes before
   enforcing every new query.
2. Mark existing real companies for manual verification review. Do not silently
   call them verified. A narrowly scoped, audited administrator migration may
   preserve the designated platform test workspace.
3. Do not auto-create trials during reads. Existing valid trials continue under
   their recorded end date, but new trials require verification and eligibility.
4. Seed catalog changes idempotently. Pause, rather than delete, add-on value
   held by an account whose current base tier is Free Trial or Starter.
5. Deploy tracking status compatibility before switching the client. Legacy
   `ACTIVE/CANCELLED` records must map deterministically to the new lifecycle.
6. Create indexes in a monitored migration window and verify query plans for
   dashboard, verification queue, token lookup, and identity matching.
7. Keep provider integrations disabled until credentials, signatures, callback
   URLs, data-processing terms, and production smoke tests are complete.

## Security and privacy decisions

- Raw recipient tracking tokens are returned only at creation/regeneration and
  never made recoverable through an API.
- Trial identity uses keyed hashes. Raw installation/fingerprint/IP material is
  not stored as a reusable identity.
- A shared IP is supporting risk evidence only.
- Verification documents require private object storage, short-lived signed
  access, type/size validation, and a malware-scanning provider boundary.
- Full EIN/tax identifiers are not collected; only documented type and final
  four digits may be retained.
- Company ID is derived from the authenticated session or server-owned payment
  record, never trusted from a client body.
- UI locking is explanatory only; every entitlement and lifecycle rule is
  enforced again in the service/API path.

## Known browser limitation

A browser cannot reliably prove that two clean browser profiles, or two
different browsers after all cookies and storage are erased, belong to one
physical phone. Non-invasive browser signals are collision-prone and must not be
used alone as a hard identity claim. Locate Now can enforce one trial per
trusted browser installation and combine that with verified business, phone,
registration, USDOT, representative, and domain evidence. A dependable
physical-device guarantee would require a native application with platform
attestation or device-bound credentials. The web product must not claim more.

Likewise, foreground browser geolocation can be paused by the operating system
when the page is backgrounded or the phone locks. The product will communicate
that limitation and will not imply guaranteed background tracking.

## Quality gates

Before a production handoff:

```text
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

In addition:

- run database-backed transaction/idempotency integration tests;
- run recipient and sender smoke tests at mobile and desktop sizes;
- verify Android Chrome and iPhone Safari manually on real devices;
- verify CSP and Permissions Policy do not block required geolocation;
- verify old and regenerated links return the intended terminal states;
- verify Trial and Starter add-on checkout, activation, and consumption are
  blocked even when requests are forged;
- verify unverified and suspended companies cannot reach operational APIs;
- verify no raw tokens, HMAC inputs, provider secrets, tax identifiers, or
  verification documents appear in responses or logs;
- run the UI/UX accessibility, animation, loading, and z-index review before
  delivery.

## External production dependencies

The code can provide secure abstractions and fail-closed behavior, but launch
still requires:

- approved FMCSA or commercial verification-provider access, or staffed manual
  review;
- private object storage, signed upload/download support, retention policy, and
  malware-scanning provider;
- MongoDB Atlas replica-set transactions, backups, network rules, and monitored
  index creation;
- durable distributed rate limiting;
- verified email domain/provider and sender records;
- live Stripe/Razorpay accounts, product/price mapping, webhook secrets, taxes,
  refund operations, and reconciliation ownership;
- reverse-geocoding provider credentials if that optional feature is enabled;
- qualified legal review for every policy page, consent copy, retention period,
  and launch jurisdiction;
- real-device/browser validation and, for reliable background tracking or
  physical-device attestation, a future native application.
