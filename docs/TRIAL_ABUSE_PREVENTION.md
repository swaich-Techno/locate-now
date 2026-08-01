# Trial abuse prevention

Status: current implementation and privacy boundary
Last reviewed: 2026-07-29

## Policy

A Locate Now free trial is available only after business verification and only
once for a matched business identity or trusted browser installation. Changing
an email address must not create another trial when a prior trial matches the
same company, business phone, USDOT, business registration, representative
phone, or trusted installation.

The service uses several server-side signals. It does not depend on email or
`localStorage` alone, does not use a shared IP as a hard block, and does not
claim that browser fingerprinting uniquely identifies a physical phone.

Current seeded trial terms are:

- 14 days;
- 10 secure location-request links;
- one verified company administrator;
- no dispatcher seats;
- no separately purchased add-ons.

Registration creates no subscription. A verified company administrator must
explicitly select **Activate free trial**.

## Activation flow

`POST /api/trial/activate` requires:

- an authenticated `COMPANY_ADMIN`;
- an active company;
- a verified work email;
- `BusinessVerification` status `VERIFIED`;
- a trusted installation;
- a UUID-like idempotency key of 16 to 200 characters;
- limited time zone, locale, and screen-size signals;
- an exact same-origin browser request;
- process-local and MongoDB-backed rate-limit allowance.

The server then:

1. resolves the trusted installation from the secure cookie or recovery
   mirror;
2. binds it to the authenticated company/user if not already bound;
3. loads normalized values from the verified business record;
4. HMACs candidates with purpose-separated keys;
5. compares them with prior granted-trial claims;
6. records an immutable-shaped eligibility decision and any strong claims in a
   transaction;
7. records a risk event;
8. starts the Free Trial subscription only when the decision is Eligible;
9. connects the claims to the created subscription;
10. writes an audit event.

An idempotent retry for the same company returns the prior eligible decision
and existing subscription rather than issuing another trial.

## Data records

### `TrustedDevice`

Stores server-side hashes and a limited profile:

- installation recovery ID hash;
- trusted-cookie hash;
- limited device-fingerprint hash;
- first and recent IP hashes;
- browser family;
- operating-system family;
- mobile/tablet/desktop category;
- time zone, locale, and coarse screen-size bucket;
- first/last seen times and trust status;
- optional company and user binding.

Installation and trusted-cookie hashes are uniquely indexed.

### `TrialIdentity`

Stores:

- company and eligibility-decision references;
- optional subscription reference;
- identity kind;
- HMAC value;
- first-claimed time;
- a unique claim key for strong identities.

The raw business phone, USDOT, registration, representative phone, installation
secret, and company domain are not copied into this collection.

### `TrialEligibilityDecision`

Stores:

- company, user, and trusted-device references;
- company-scoped idempotency key;
- eligible flag and decision;
- risk score;
- matched signal types;
- previous-trial match flag;
- reason and manual-review flag;
- creation time.

The application exposes no update path for a recorded decision. The unique
`(companyId, idempotencyKey)` index prevents duplicate activation decisions.
For stronger immutability guarantees, production should also export decisions
to a write-once audit sink.

### `TrialRiskEvent`

Stores minimal supporting evidence: event type, severity, signal categories,
request IP HMAC, risk score, and decision references. It does not store a raw IP
address.

### `TrialAppeal`

Stores one appeal for one company and one eligibility decision:

- company, decision, submitter, and optional approved-subscription references;
- a 40–2,000 character applicant reason;
- `SUBMITTED`, `APPROVING`, `APPROVED`, or `DENIED` status;
- public review reason and timestamps;
- administrator reviewer;
- internal notes and last activation error, both excluded by default.

Unique company and decision indexes prevent multiple appeal records. The
original `TrialEligibilityDecision` is never rewritten.

## Signals and decisions

| Signal | Canonical source | Decision behavior |
| --- | --- | --- |
| Company | Authenticated company ID | Strong hard block when previously claimed. |
| Business phone | Verified normalized international phone | Strong hard block. |
| USDOT | Verified normalized digits | Strong hard block. |
| Business registration | Country + registration state + normalized number | Strong hard block. |
| Representative phone | Verified normalized international phone | Strong hard block. |
| Trusted installation | Server-owned trusted-device ID resolved from cookie/recovery | Strong hard block. |
| Company domain | Verified email/website domain, excluding common free-mail domains | Supporting alone; hard block only with matching limited fingerprint. |
| Limited fingerprint | HMAC of constrained installation profile | Manual review alone; combined with domain can hard block. |
| IP | Purpose-separated request IP HMAC | Supporting only; never a sole hard block. |

The current decision logic is:

- Any prior strong match: `BLOCKED_PREVIOUS_TRIAL`, risk 100.
- Company domain plus limited-fingerprint match: blocked, risk 100.
- Limited-fingerprint match without a domain: `MANUAL_REVIEW`, risk 55.
- Company domain plus prior IP overlap: Manual Review, risk 40.
- Domain alone: Eligible with risk 25.
- IP alone: Eligible with risk 10.
- No match: Eligible with risk 0.
- Unverified business: `INELIGIBLE_UNVERIFIED`, risk 100.

When reuse is confirmed, the user sees:

> This business or device has already used a Locate Now free trial. Select a
> paid plan or contact support if you believe this is incorrect.

The risk score supports review and logging. It must not be presented as proof
of fraud.

## Trusted installation design

On first use, the server creates independent random values for:

- a secure HTTP-only trusted cookie; and
- a browser-storage recovery mirror.

Only hashes are stored in MongoDB. In production, the cookie is named
`__Host-locate_now_device` and uses:

- `Secure`;
- `HttpOnly`;
- `SameSite=Lax`;
- `Path=/`;
- high priority;
- one-year maximum age.

The recovery mirror allows a cookie to be rotated after ordinary cookie loss.
Because browser script can read the recovery value, it must not be treated as
an authentication credential. It is only one trial-risk signal.

The limited fingerprint uses browser family, operating-system family, device
category, time zone, locale, and coarse screen bucket. It deliberately avoids
canvas, audio, font, hardware-enumeration, and other invasive techniques.

## HMAC protection and key rotation

`TRIAL_IDENTITY_HMAC_SECRET` is required in production and must contain at
least 32 characters. Development may fall back to `AUTH_SECRET`, but production
fails closed without the dedicated value.

Each value is HMAC-SHA-256 with a purpose prefix, so the same input used for
different purposes produces unrelated hashes.

This key is a long-lived matching key. Rotating it immediately prevents new
lookups from matching historical claims and device records. A production
rotation therefore requires one of:

- an approved dual-key migration with versioned hashes; or
- a deliberate reset of historical matching after legal and fraud review.

Never rotate it as an ordinary session-secret operation.

## Concurrency and idempotency

Strong identity claims have a unique `claimKey`. Two simultaneous companies
cannot both claim the same strong identity: one transaction will fail the
unique index and be reevaluated as prior use.

Decision and strong-claim creation share a MongoDB transaction. The billing
subscription is started after that transaction. If subscription creation fails,
an activation retry can recover using the prior eligible decision, but the
entire identity-plus-subscription flow is not one atomic transaction.

Risk-event creation occurs on each activation attempt, including an idempotent
retry. Operators should expect more than one risk event around one decision.

## Appeals and manual review

`/dashboard/trial-review` and `GET/POST /api/trial/appeal` let a Verified company
administrator inspect the latest appealable decision and submit one reasoned
appeal. The API accepts only a company-owned `BLOCKED_PREVIOUS_TRIAL` or
`MANUAL_REVIEW` decision, rejects a company that already activated a trial, and
limits submission to three attempts per company per day using process-local and
durable rate limits. The company view exposes a reason, risk band, matched
signal count, and status—not raw identities, HMACs, IPs, or internal notes.

Platform administrators review at `/admin/trial-reviews`; its queue/detail APIs
are:

- `GET /api/admin/trial-reviews?status=&page=&limit=`;
- `GET /api/admin/trial-reviews/:id`;
- `PATCH /api/admin/trial-reviews/:id` with `APPROVE`, `DENY`, or
  `SAVE_NOTES`.

Approve/deny requires a review reason of at least 20 characters. Internal notes
are restricted to platform administrators and excluded from ordinary model
queries. Submission, approval reservation, approval, denial, failure rollback,
and note changes write audit events with allowlisted metadata.

An appeal is not permission to bypass a confirmed prior-trial identity:

1. approval re-evaluates eligibility without relying on the review request IP;
2. an original or new `BLOCKED_PREVIOUS_TRIAL` result, or either prior-trial
   match flag, fails closed with `TRIAL_STRONG_IDENTITY_COLLISION`;
3. only an original `MANUAL_REVIEW` decision with a safe Eligible/Manual Review
   reevaluation and at least one claim candidate can proceed;
4. a transaction reserves unique identity claims and moves the appeal to
   `APPROVING`;
5. trial subscription creation follows through the billing service;
6. success links the claims/subscription and marks `APPROVED`; failure releases
   unbound claims and returns the appeal to `SUBMITTED` for investigation.

Because identity reservation and subscription creation cannot be one MongoDB
transaction, the service recovers an already-created trial on retry and records
whether finalization was recovered. Operators must test interruption at every
boundary before relying on manual approval.

## Browser and fraud limitations

A website cannot reliably recognize one physical phone after the user clears
all site data, changes browsers, uses a fresh browser profile, or restores onto
another device. Limited fingerprints can also collide between unrelated
devices. Shared office, carrier, VPN, and cellular IP addresses are common.

Locate Now can reliably enforce:

- one trial per claimed verified company/business identity;
- one trial per recognized trusted browser installation;
- idempotent activation for one company.

It cannot honestly guarantee one trial per physical mobile phone in every
browser scenario. A stronger guarantee requires a native application with
platform attestation or device-bound credentials, plus privacy and legal
review.

Verified business identity is therefore the primary protection. Device and IP
signals supplement it.

## Privacy and retention guidance

- Retain only the minimum trial-risk fields required by approved policy.
- Do not return HMAC values, raw cookie/recovery values, or IP hashes through
  company or administrator APIs.
- Restrict database access to operational staff with a documented need.
- Define retention and deletion periods with privacy counsel; no automated
  deletion policy for trial identity records is currently implemented.
- Treat domain, phone, registration, and device matches as personal or
  business-sensitive data even when hashed.
- Do not use trial-risk records for unrelated tracking or advertising.

## Manual validation

In a non-production database:

1. Verify and activate a first company; confirm one TrialIdentity exists for
   every available candidate.
2. Retry with the same idempotency key; confirm no second subscription or
   strong claim.
3. Sign out and register with another email in the same browser; after business
   approval, confirm the trusted installation blocks another trial.
4. Clear only the recovery mirror but keep the secure cookie; confirm the same
   device resolves.
5. Remove the cookie but preserve the recovery mirror; confirm recovery and
   cookie rotation.
6. Use another device with the same verified USDOT, registration, business
   phone, or representative phone; confirm a hard block.
7. Use the same test IP for two unrelated verified businesses with no other
   match; confirm IP alone does not block.
8. Confirm Free Trial cannot open, complete, or consume add-on checkout.
9. Confirm HMAC inputs and hashes are absent from HTTP responses and logs.

Do not run reuse tests with real organizations or production identifiers.
