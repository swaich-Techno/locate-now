# Security

Status: security design, implemented controls, and release gaps
Last reviewed: 2026-07-29

## Security objectives

Locate Now handles live commercial location data and must:

- collect location only after explicit recipient action;
- limit access to the verified sender's tenant;
- make bearer links high entropy, expiring, and non-recoverable;
- let the recipient revoke device sharing without surrendering sender control of
  the service request;
- prevent trial, billing, role, and lifecycle rules from being bypassed through
  forged API calls;
- keep credentials, provider secrets, tax data, verification evidence, and
  token hashes out of browser responses and logs;
- record security-sensitive and administrator actions.

This document describes application controls. It does not replace a threat
model, penetration test, privacy impact assessment, or incident-response plan.

## Threat model summary

Primary risks include:

- a malicious sender using the product for stalking or covert tracking;
- a recipient link being disclosed to an unintended party;
- cross-tenant object access;
- CSRF against a signed-in dispatcher or administrator;
- credential stuffing, reset abuse, or 2FA replay;
- trial identity evasion;
- forged billing checkout/webhook completion;
- duplicate/offline location events;
- sensitive data leakage through logs, URLs, object storage, or API responses;
- compromised provider or application secrets;
- a suspended business continuing to use an open bearer link.

Product policy, legal prohibitions, business verification, consent UI, and
technical controls all contribute. None is sufficient alone.

## Browser security headers

`next.config.ts` applies:

| Header | Current policy |
| --- | --- |
| Content-Security-Policy | Self by default; no objects, frames, or third-party form actions; same-origin base; HTTPS connections/images as configured. |
| Strict-Transport-Security | Two years, include subdomains, preload in production. |
| X-Content-Type-Options | `nosniff`. |
| Referrer-Policy | `strict-origin-when-cross-origin`. |
| X-Frame-Options | `DENY`. |
| Permissions-Policy | Geolocation allowed only for self; camera, microphone, USB, and browsing topics disabled; payment self. |
| Cross-Origin-Opener-Policy | `same-origin-allow-popups` for OAuth/payment popups. |
| Cross-Origin-Resource-Policy | `same-site`. |

The CSP blocks arbitrary framing and object content, but currently includes
`'unsafe-inline'` for scripts/styles and development adds `'unsafe-eval'`.
Production should migrate framework-compatible scripts/styles to nonces or
hashes where practical and verify the policy with report-only telemetry before
tightening it.

Geolocation must remain `self` so the same-origin `/track/:token` page can use
the browser API. Do not broaden it to arbitrary origins.

## Cookie and session security

### User session

The session cookie is:

- HTTP-only;
- Secure in production or when `COOKIE_SECURE=true`;
- `SameSite=Lax`;
- path `/`;
- high priority;
- signed as HS256 JWT with fixed issuer and audience;
- limited to 7 days by default, configurable from 15 minutes to 30 days.

Protected requests reload the user from MongoDB and compare role, email, and
`sessionVersion` with signed claims. Disabling/enabling 2FA and password reset
increment `sessionVersion`, revoking existing sessions.

The session JWT is signed, not encrypted. It contains user ID, company ID,
email, name, role, authentication method/time, 2FA time, and session ID. Keep it
only in the HTTP-only cookie and do not log it.

The default production session-cookie name is configurable but is not
automatically given a `__Host-` prefix. A future hardening change should use a
host-only production name after confirming migration/logout behavior.

### Trusted installation

The production trial cookie is
`__Host-locate_now_device` with Secure, HTTP-only, SameSite Lax, path `/`, and a
one-year life. The browser-storage recovery mirror is a separate random value
and is not an authentication credential.

Only purpose-separated HMACs are stored. See
[Trial abuse prevention](TRIAL_ABUSE_PREVENTION.md).

### OAuth and 2FA cookies

OAuth uses a one-time state value, browser binding, encrypted transaction
secrets, nonce, and PKCE where supported. 2FA uses short-lived one-time
challenge records and a separate challenge cookie. Production cookie security
follows the same HTTPS rule.

## CSRF and request-origin validation

Mutating browser APIs call `assertSameOrigin`:

- GET, HEAD, and OPTIONS are exempt;
- other methods require `Origin`, or same-origin `Referer` when Origin is
  unavailable;
- the candidate origin must exactly match the configured application origin,
  absolute request origin, or validated forwarded host/protocol;
- malformed, missing, cross-origin, and protocol-downgrade attempts return
  `403`.

This origin check, SameSite cookies, strict JSON parsing, and OAuth state are the
current CSRF defense. There is no separate synchronizer-token system. Any future
cross-origin API client must use a different explicit authentication design; do
not weaken `assertSameOrigin`.

Provider webhooks and scheduled maintenance do not use browser-origin checks.
They require provider signatures or dedicated bearer secrets.

## Authentication

### Passwords

- Registration requires 12 to 128 characters with uppercase, lowercase, and a
  number.
- Passwords use bcrypt cost 12.
- Login always performs a bcrypt comparison, including a dummy hash for unknown
  users.
- Public reset and email-verification responses are enumeration-safe.

The current policy does not require a symbol, breached-password screening, or
password-manager integration. Add those only with usability and recovery
testing.

### Email verification

New work-email verification uses:

- 32 random bytes encoded as base64url;
- SHA-256 token hash and current-email hash at rest;
- one active token per user;
- single-use conditional consumption;
- 60-minute default expiry, configurable from 10 to 1,440 minutes;
- TTL cleanup;
- invalidation of older tokens;
- durable per-IP, per-account, and per-token limits;
- a URL fragment so the raw token is not sent in the initial HTTP request,
  origin access log, or referrer;
- a same-origin POST after the client removes/exchanges the fragment;
- generic resend responses and audit events.

An OIDC provider can mark the account email verified only when it supplies a
verified email claim that exactly matches the account email. Successful OIDC
verification invalidates outstanding email-link tokens for that user.

Business-verification submission calls `assertVerifiedEmail`, and operational,
billing, trial, team, branch, and request routes use the verified-company guard,
which also requires `emailVerifiedAt`. Password login redirects an unverified
company user to `/verify-email`; route-level authorization remains authoritative
if a client bypasses that redirect.

The optional development verification URL is returned only outside production
when `EMAIL_VERIFICATION_EXPOSE_DEV_LINK=true`. Never enable or emulate this in
production.

### Password reset

- Request responses do not reveal whether an account exists.
- Tokens are 32 random bytes and only SHA-256 hashes are stored.
- Tokens expire after 30 minutes and can be consumed once.
- The token is bound to `sessionVersion` at issue.
- Successful reset changes the bcrypt password, increments session version,
  invalidates other reset tokens, and records an audit event.

The reset token currently appears as a query parameter on the reset page. The
global referrer policy limits cross-origin disclosure, but operators must keep
application/proxy query logging under review and avoid third-party resources on
that page.

### Two-factor authentication

The application implements RFC 6238 TOTP with:

- a dedicated encryption key for TOTP secrets;
- user-bound authenticated encryption;
- a one-step clock window;
- replay prevention using the accepted time-step counter;
- short-lived, attempt-limited challenges;
- 128-bit one-time recovery codes stored only as HMACs;
- session revocation on enrollment or disable.

Users receive recovery codes once. Support must never request an authenticator
secret or recovery code.

### Google and LinkedIn

Provider controls include:

- exact HTTPS callback origin in production;
- credential-gated availability;
- state and one-time database transaction;
- nonce and Google S256 PKCE;
- encrypted nonce/verifier material at rest;
- provider issuer/subject identity, not email alone;
- verified-email consistency across claims;
- explicit linking from a recent authenticated session;
- globally unique provider identity and one identity per provider/user;
- the same TOTP challenge after OAuth when 2FA is enabled.

## Authorization and tenant isolation

The authenticated user supplies no trusted `companyId`. The server derives it
from the user record/session and applies it to every company query.

Operational routes require an active company and Verified business. Sender
lifecycle additionally requires request creator or company administrator.
Billing completion derives company and subscription from the stored Payment.
The public recipient route derives company from the hashed-token request.

Platform-administrator routes require `SUPER_ADMIN` explicitly and do not
reuse company authorization.

Trial appeals preserve the original eligibility decision. A company sees only
its own decision summary, appeal, and public review reason. Platform-only
internal notes are excluded by default. Manual approval rechecks eligibility
and refuses any original or reevaluated confirmed prior-trial identity; the
administrator cannot use the API to override a strong identity collision.

Review every new query for:

- session-derived `companyId`;
- object ID plus company filter in the same query;
- role and feature/capacity check;
- no client-controlled tenant override;
- redaction of selected-false fields.

## Tracking-link and location security

- Tokens contain 256 bits of randomness.
- Only SHA-256 current/replaced hashes persist.
- Raw tokens are returned only at creation/regeneration.
- Replaced hashes are retained only to return a specific terminal response.
- Expiry and lifecycle state are checked on every GET, POST, and PATCH.
- Company and verification availability are rechecked on recipient access.
- Latitude, longitude, accuracy, heading, speed, timestamp, request state, and
  payload shape are validated.
- Client event IDs and sequence indexes reject duplicates.
- Recipient stop clears watcher and queued coordinates.
- Sender end makes all token operations terminal.
- Location records receive retention expiry and tenant IDs from server state.

A bearer link can be forwarded. Recipient context and expiry reduce harm but do
not authenticate a specific driver. Do not put the raw link in logs, analytics,
support tickets, or public messages.

## Input and response handling

`readJson`:

- accepts JSON media type;
- rejects content length over the route maximum;
- checks encoded body length again;
- rejects invalid JSON;
- applies strict Zod schemas on critical routes.

The default maximum is 32 KiB; registration uses 16 KiB and identity/reset
flows use smaller limits.

API success/error responses use `Cache-Control: no-store` and
`X-Content-Type-Options: nosniff`. Errors expose stable codes and safe messages,
not stack traces or provider payloads.

Coordinate parsing accepts only finite values or supported HTTPS Google Maps
coordinate URLs and rejects HTML/control characters, JavaScript schemes, and
other hosts.

Reverse geocoding is server-only and unavailable unless both provider URL and
key are configured. Production accepts only an absolute HTTPS endpoint, adds
validated coordinates as query parameters, uses a five-second timeout, sends
the key as a Bearer credential, and exposes neither the key nor raw provider
payload to the browser. Returned strings are length-bounded, cached in
five-decimal coordinate buckets, and labeled approximate.

## Rate limits

MongoDB-backed durable buckets protect login, registration, device
installation, email verification, password reset, 2FA, trial activation, and
trial appeal/review actions. Keys are HMACed before storage and bucket records
have TTL cleanup.

Process-local limits additionally cover:

| Operation | Current limit |
| --- | ---: |
| Registration | 5/IP/hour plus durable 8/IP/hour |
| Login | 10/IP/15 min plus durable IP/account limits |
| Password-reset request | 5/IP/hour plus durable IP/account limits |
| Email-verification resend | 5/IP/hour plus durable IP/account limits |
| Trial activation | 10/company+IP/hour plus durable company/IP limits |
| Trial appeal submission | 3/company/day plus a process-local company+IP limit |
| Trial appeal administration | 60/admin+appeal/hour plus durable 120/admin/hour |
| Verification submission | 5/user/hour |
| Verification appeal | 3/user/day |
| Verification document upload | 15/user/hour |
| Verification document delete | 30/user/hour |
| Verification document admin download | 120/admin/hour |
| Tracking request creation | 30/company+IP/hour |
| Link regeneration | 10/company+user/hour |
| Location events | 900/token+IP/hour |
| Recipient state actions | 60/token+IP/hour |
| Reverse geocoding | 60/company+user+IP/hour |

The in-memory limiter is not reliable across Vercel instances, cold starts, or
regions. Before a high-volume launch, move all abuse-sensitive operational and
tracking limits to a distributed store or MongoDB-backed design with bounded
cardinality and monitoring.

Verification-document intake is fail-closed:

- exact same-origin multipart POST, verified work email, company-admin role, and
  Draft verification status;
- required bounded `Content-Length`, one file/form category, in-memory byte
  limit, and total envelope limit;
- PDF/JPEG/PNG extension, declared MIME, and magic-byte agreement;
- SHA-256 content digest and private HTTPS raw-body malware scan before storage;
- only exact Clean is stored; scanner error, invalid response, or Infected
  stores no object;
- random filename-free object key and server-side SigV4 PUT/GET/DELETE with
  redirect rejection and timeout;
- clean file available only as an audited, no-store, sandboxed attachment to
  `SUPER_ADMIN`.

Public bucket access must be denied. The current S3 adapter does not support a
session token, so use a dedicated prefix-scoped Get/Put/Delete key, not a broad
account key. The scanner, object store, MongoDB, and audit log cannot share one
transaction; compensating cleanup exists, but production still needs orphan
reconciliation, retention/deletion, legal-hold, and outage procedures.

## Billing and webhook security

- Test mode is the default.
- Live provider choice is server-owned by region.
- Stripe checkout uses a server secret and idempotency key.
- Razorpay uses server-only key ID/secret.
- Stripe webhook signatures include a five-minute timestamp tolerance.
- Razorpay webhook signatures use HMAC-SHA-256.
- Provider/event IDs have a unique idempotency index.
- Checkout and completion recheck company, verification, region/currency,
  subscription, plan, and add-on eligibility.
- Trial and Starter add-ons fail on checkout, completion, and consumption.
- Test records carry `isTest` and visible Test status.

Do not expose webhook secrets or accept a browser “payment complete” flag in
live mode.

## Sensitive-data handling

Never expose or log:

- `MONGODB_URI`;
- session, HMAC, encryption, OAuth, cron, billing, or provider secrets;
- raw session/2FA/OAuth/reset/email-verification/tracking tokens;
- raw tracking-token hashes;
- trial identity/device/IP hashes;
- trial-appeal internal notes and protected identity-match values;
- full tax identifiers;
- private verification object keys or encrypted metadata;
- verification scanner-reference hashes, source filenames, and raw file bytes;
- reverse-geocoding provider credentials or unnecessary response fields;
- unneeded provider responses.

Mongoose marks password hashes, 2FA secrets/recovery hashes, normalized
verification claims, trial hashes, OAuth transaction secrets, reset/email token
hashes, and private document metadata `select: false` where applicable. Explicit
admin selects must be reviewed carefully.

Only final-four tax matching is supported in the verification model. Do not add
full EIN storage without a documented legal basis, encryption design, access
policy, and retention schedule.

## Audit logging

Audit events cover authentication-sensitive changes, password reset, email
verification, registration, verification submission/review, trial decisions,
tracking link open/stop/restart, sender lifecycle/regeneration, and billing
administration.

Events include company, actor, role, entity, IP/user agent where available, and
minimal metadata. User agent is excluded by default from reads.

`AuditLog` is append-oriented at the application level, but it is not a
cryptographically immutable ledger. Production should restrict database update
privileges and forward high-value security/admin events to a tamper-evident
external sink.

## Administrator bootstrap

Production accepts only `SUPER_ADMIN_PASSWORD_HASH`, not plaintext
`SUPER_ADMIN_PASSWORD`. The configured email/password bootstrap creates the
database user only when it does not already exist. It is not an alternate
password after provisioning.

After first sign-in:

1. enroll TOTP;
2. store recovery codes in the organization's credential vault;
3. confirm older sessions are revoked;
4. remove plaintext local bootstrap values;
5. keep or rotate the bcrypt bootstrap hash according to the break-glass
   policy;
6. monitor all platform-admin actions.

## Key rotation impact

| Variable | Rotation effect |
| --- | --- |
| `AUTH_SECRET` | Immediately invalidates all session JWTs and any development fallback HMAC use. |
| `AUTH_RATE_LIMIT_SECRET` | Existing rate buckets no longer match; limits temporarily reset. |
| `TRIAL_IDENTITY_HMAC_SECRET` | Historical trial/device hashes no longer match. Requires versioned migration; do not rotate casually. |
| `TWO_FACTOR_ENCRYPTION_SECRET` | Existing TOTP secrets cannot be decrypted; users require recovery/re-enrollment. |
| `TWO_FACTOR_RECOVERY_SECRET` | Existing recovery codes stop working. |
| `OAUTH_TRANSACTION_SECRET` | In-flight OAuth transactions fail; linked identities remain. |
| `RESEND_API_KEY` | New verification, reset, and billing email fails until the deployment uses the new key; already-issued tokens remain valid. |
| `REVERSE_GEOCODING_API_KEY` | New uncached lookups fail until cutover; existing cache entries remain until expiry. |
| Verification S3 access key/secret | Upload, admin download, and Draft deletion fail during a mismatched cutover; private objects remain. Coordinate provider and Vercel changes, then run orphan reconciliation. |
| Verification scanner Bearer token | New upload fails closed until both sides match; no unscanned file is stored. |
| Provider webhook secret | Old signed retries fail after cutover unless provider supports overlap. |
| `CRON_SECRET` / `BILLING_CRON_SECRET` | Scheduled/internal callers must update atomically. |

Maintain a tested rotation runbook and record owner, date, and rollback for each
secret.

## Incident response minimum

For suspected tracking-link disclosure:

1. authenticated sender/admin ends or regenerates the request;
2. verify old-token rejection;
3. preserve the audit trail;
4. notify affected business contacts under policy.

For compromised user credentials:

1. increment `sessionVersion` through password reset/security action;
2. disable/recover 2FA as an audited support procedure;
3. review OAuth identities and recent actions;
4. rotate any exposed recovery credentials.

For compromised provider/application secrets:

1. stop affected deployment/provider flow;
2. rotate with provider and Vercel;
3. redeploy and verify;
4. review logs without copying secrets;
5. reconcile billing/location/admin events;
6. notify affected parties and regulators as required.

For a prohibited-use report:

1. suspend the company and verification;
2. end all open requests;
3. preserve legal/audit evidence under approved access;
4. follow the published abuse and law-enforcement policy.

## Release blockers

Before broad production use, complete:

- approved private S3/scanner providers, public-access denial, encryption,
  prefix-scoped credentials, legacy-row migration, orphan reconciliation,
  retention/deletion, legal-hold, and incident evidence for the implemented
  verification-document pipeline;
- an administrator document-download control, or a documented operator client
  for the secured download API;
- durable distributed limits for tracking and all public operational routes;
- production Resend sender/domain validation plus database-backed
  email-verification expiry, replay, concurrency, and session-renewal tests;
- external tamper-evident security/admin audit forwarding;
- database-backed cross-tenant, transaction, and race-condition tests;
- provider sandbox and real webhook replay tests;
- reverse-geocoding provider contract, privacy, retention, and cache-license
  review before enabling it;
- CSP nonce/hash hardening review;
- dependency and container/build provenance scanning;
- independent penetration test and privacy/security review;
- qualified legal review of policies, consent, retention, and jurisdictions.
