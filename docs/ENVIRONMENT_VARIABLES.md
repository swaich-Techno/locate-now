# Environment variables

Status: source-aligned configuration reference
Last reviewed: 2026-07-29

## Rules

- Commit `.env.example` only. `.env*` files are ignored.
- Use independent secrets for independent purposes.
- Store Vercel values in Project Settings or another approved secret manager.
- Set separate Preview and Production values.
- Never prefix a secret with `NEXT_PUBLIC_`; that prefix exposes it to browser
  bundles.
- Redeploy after changing a Vercel variable.
- Do not paste real values into chat, issues, screenshots, logs, or runbooks.

Only `NEXT_PUBLIC_APP_URL` is intentionally public. Every other variable below
is server-only.

## Core application and database

| Variable | Requirement | Format/default | Purpose and notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Required | Absolute origin; HTTPS in production | Canonical source for shared links, OAuth callbacks, email links, checkout callbacks, and metadata. Must not contain an untrusted path/query. |
| `MONGODB_URI` | Required | MongoDB/SRV URI | Dedicated transaction-capable Locate Now database user. Never expose to the browser. |
| `MONGODB_DB_NAME` | Optional | `locate_now` | Database selected by Mongoose when not encoded/selected elsewhere. Preview deployments must use an isolated name such as `locate_now_preview`; when `VERCEL_ENV=preview`, the default `locate_now` name is rejected. |
| `PREVIEW_DATABASE_GUARD` | Optional | unset | When set to `true` outside production, applies the same preview database isolation check locally even if `VERCEL_ENV` is not `preview`. |

Production example:

```dotenv
NEXT_PUBLIC_APP_URL=https://locate-now.vercel.app
MONGODB_URI=mongodb+srv://APP_USER:URL_ENCODED_PASSWORD@HOST/locate_now?retryWrites=true&w=majority
MONGODB_DB_NAME=locate_now
```

## Sessions and request security

| Variable | Requirement | Format/default | Purpose and rotation |
| --- | --- | --- | --- |
| `AUTH_SECRET` | Required | At least 32 random characters | Signs session JWTs. Rotation immediately signs out every user. Development-only trial/rate fallbacks may also depend on it. |
| `AUTH_COOKIE_NAME` | Optional | `locate_now_session` | Session cookie name. Changing it leaves old cookies until expiry unless explicitly cleared. |
| `AUTH_SESSION_TTL_SECONDS` | Optional | `604800`; valid 900–2,592,000 | Session lifetime from 15 minutes through 30 days. Invalid values fall back to 7 days. |
| `COOKIE_SECURE` | Optional locally | `true` or `false` | Forces Secure cookies outside production. Production enables Secure regardless. |
| `AUTH_RATE_LIMIT_SECRET` | Strongly recommended | At least 32 random characters | HMACs durable rate-bucket keys. Falls back to `AUTH_SECRET`; rotation temporarily resets matching buckets. |

## Trial identity

| Variable | Requirement | Format/default | Purpose and rotation |
| --- | --- | --- | --- |
| `TRIAL_IDENTITY_HMAC_SECRET` | Required in production | Dedicated random value, at least 32 characters | HMACs trusted-cookie/recovery IDs, business identities, limited device signals, and IP support signals. Rotation breaks matching to all historical claims and requires a versioned migration. |

Do not casually rotate this key. See
[Trial abuse prevention](TRIAL_ABUSE_PREVENTION.md#hmac-protection-and-key-rotation).

## Two-factor authentication

| Variable | Requirement | Format/default | Purpose and rotation |
| --- | --- | --- | --- |
| `TWO_FACTOR_ENCRYPTION_SECRET` | Required for 2FA | Dedicated random value, at least 32 characters | Encrypts TOTP secrets with user binding. Rotation makes existing authenticator enrollments unreadable. |
| `TWO_FACTOR_RECOVERY_SECRET` | Required for 2FA | Separate random value, at least 32 characters | HMAC pepper for one-time recovery codes and factor helpers. Rotation invalidates existing recovery codes. |

If either value is missing, the 2FA service reports unavailable. Both are
required for the intended production feature set.

## OAuth

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `OAUTH_TRANSACTION_SECRET` | Required when social sign-in is enabled | Dedicated random value, at least 32 characters | Protects transient state, nonce, verifier, and browser-binding material. Rotation invalidates in-flight authorization, not linked identities. |
| `GOOGLE_CLIENT_ID` | Optional feature | Provider value | Enables Google only with its secret and transaction secret. |
| `GOOGLE_CLIENT_SECRET` | Optional feature | Provider secret | Server-side only. |
| `LINKEDIN_CLIENT_ID` | Optional feature | Provider value | Enables LinkedIn only with its secret and transaction secret. |
| `LINKEDIN_CLIENT_SECRET` | Optional feature | Provider secret | Server-side only. |

Callbacks:

```text
https://YOUR_DOMAIN/api/auth/oauth/google/callback
https://YOUR_DOMAIN/api/auth/oauth/linkedin/callback
```

## Email delivery and work-email verification

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `RESEND_API_KEY` | Required for production verification/reset email | Resend secret | Shared server-side delivery credential. |
| `EMAIL_VERIFICATION_EMAIL_FROM` | Recommended | RFC-style sender on verified domain | Work-email verification sender. Falls back to password-reset, then billing sender. |
| `VERIFICATION_REVIEW_EMAIL_TO` | Required for emailed manual review | Comma-separated administrator email addresses; maximum 5 | Receives company-review notifications with authenticated document links. Private documents are never attached. Falls back to `SUPER_ADMIN_EMAIL`. |
| `VERIFICATION_REVIEW_EMAIL_FROM` | Recommended | RFC-style sender on verified domain | Sender for administrator company-review notifications. Falls back to the existing verification/security sender chain. |
| `EMAIL_VERIFICATION_TTL_MINUTES` | Optional | Default 60; integer 10–1,440 | Single-use email-verification lifetime. Invalid values use 60. |
| `EMAIL_VERIFICATION_EXPOSE_DEV_LINK` | Development only | Default false | When `true` outside production, returns a diagnostic verification URL. Production ignores the diagnostic behavior. Never enable in Production. |
| `PASSWORD_RESET_EMAIL_FROM` | Required for reset delivery | Sender on verified domain | Password-reset sender. Falls back to billing sender. |
| `BILLING_EMAIL_FROM` | Required for billing notices | Sender on verified domain | Billing lifecycle sender and final fallback for security emails. |

Example:

```dotenv
RESEND_API_KEY=
EMAIL_VERIFICATION_EMAIL_FROM=Locate Now Verification <verify@example.com>
VERIFICATION_REVIEW_EMAIL_TO=
VERIFICATION_REVIEW_EMAIL_FROM=Locate Now Verification Review <review@example.com>
EMAIL_VERIFICATION_TTL_MINUTES=60
EMAIL_VERIFICATION_EXPOSE_DEV_LINK=false
PASSWORD_RESET_EMAIL_FROM=Locate Now Security <security@example.com>
BILLING_EMAIL_FROM=Locate Now Billing <billing@example.com>
```

From addresses must be authorized by the Resend account and domain SPF/DKIM
setup. A missing provider/sender fails delivery safely but leaves users unable
to complete flows that depend on email.

## Business verification provider

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `FMCSA_VERIFICATION_API_URL` | Optional/future | Approved HTTPS endpoint | Selects the FMCSA provider boundary only when paired with the API key. |
| `FMCSA_VERIFICATION_API_KEY` | Optional/future | Provider secret | Server-side authentication. |

The current `FmcsaBusinessVerificationProvider` does not parse or approve a
provider response. It still returns Manual Review. Leaving both variables empty
is the correct configuration until an approved adapter is implemented. Never
point the URL at a scraped public page.

## Private verification documents

Upload fails closed unless private S3-compatible storage and the HTTP malware
scanner are both configured.

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `VERIFICATION_DOCUMENT_MAX_BYTES` | Optional | 65,536–10,485,760; default 5,242,880 | Maximum file bytes. The multipart envelope permits an additional 256 KiB. |
| `VERIFICATION_DOCUMENT_MAX_FILES` | Optional | Integer 1–10; default 5 | Maximum attached documents per verification. |
| `VERIFICATION_DOCUMENT_S3_ENDPOINT` | Required for upload/download | Absolute HTTPS URL; no user info, query, or fragment | Private path-style S3-compatible endpoint used only by the server. |
| `VERIFICATION_DOCUMENT_S3_BUCKET` | Required | Lowercase DNS-style name, 3–63 characters | Private bucket with public access denied. |
| `VERIFICATION_DOCUMENT_S3_REGION` | Optional | Default `auto` | SigV4 credential scope. Use the storage provider's required value. |
| `VERIFICATION_DOCUMENT_S3_ACCESS_KEY_ID` | Required | Storage credential | Server-side identity restricted to the configured bucket/prefix. |
| `VERIFICATION_DOCUMENT_S3_SECRET_ACCESS_KEY` | Required | Storage secret | SigV4 signing secret; server-side only. |
| `VERIFICATION_DOCUMENT_STORAGE_PREFIX` | Optional | Default `verification-documents`; lowercase path up to 100 characters | Object-key namespace. |
| `VERIFICATION_DOCUMENT_STORAGE_TIMEOUT_MS` | Optional | Integer 1,000–30,000; default 10,000 | PUT/GET/DELETE timeout. |
| `VERIFICATION_DOCUMENT_SCAN_URL` | Required for upload | Absolute HTTPS URL; no user info, query, or fragment | Private scanner endpoint receiving the file before storage. |
| `VERIFICATION_DOCUMENT_SCAN_BEARER_TOKEN` | Required | Scanner secret | Server-side Bearer credential. |
| `VERIFICATION_DOCUMENT_SCAN_PROVIDER_NAME` | Optional | Default `PRIVATE_HTTP_SCANNER`; first 80 characters | Non-secret label stored with the clean result. |
| `VERIFICATION_DOCUMENT_SCAN_TIMEOUT_MS` | Optional | Integer 1,000–30,000; default 15,000 | Malware scanner timeout. |

The scanner receives `application/octet-stream`, `x-content-sha256`, and
`x-document-content-type`, and must return JSON with exact status `CLEAN` or
`INFECTED` plus an optional `reference`. Locate Now stores only a SHA-256 hash
of that reference. Never configure a scanner that logs or retains applicant
documents contrary to the approved data-processing terms.

The S3 adapter uses path-style SigV4 and does not support a session token; there
is intentionally no `VERIFICATION_DOCUMENT_S3_SESSION_TOKEN` variable. Use a
dedicated long-lived credential scoped to Get/Put/Delete under the configured
prefix, and rotate it through a controlled provider/Vercel cutover. Each upload
is held in memory only within the configured bound, so keep the maximum within
the function's reviewed memory/body limits.

## Optional reverse geocoding

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `REVERSE_GEOCODING_PROVIDER_URL` | Optional feature | Absolute HTTPS URL in production | Server-side endpoint. Locate Now adds `latitude` and `longitude` query parameters and expects JSON containing a non-empty `formattedAddress`, `display_name`, or `address` string. HTTP is accepted only outside production. |
| `REVERSE_GEOCODING_API_KEY` | Optional feature | Provider secret | Sent only as `Authorization: Bearer …` from the server. Both URL and key are required; otherwise the feature is unavailable. |
| `REVERSE_GEOCODING_CACHE_TTL_HOURS` | Optional | Integer 1–720; default 168 | Lifetime of the approximate-address cache. Invalid values use seven days. |

Results are cached by coordinates rounded to five decimal places and are always
labeled approximate. Confirm that the selected provider contract permits this
cache, retention period, and business use before configuring it.

## Tracking freshness

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `TRACKING_STALE_AFTER_SECONDS` | Optional | Integer 30–3,600; default 30 | Age of the last accepted location at which an Active request becomes Location Stale. |
| `TRACKING_OFFLINE_AFTER_SECONDS` | Optional | Integer 60–86,400; default 120 | Age at which Active/Location Stale becomes Recipient Offline. The effective value is always at least Stale + 30 seconds. |
| `TRACKING_MAINTENANCE_BATCH_SIZE` | Optional | Integer 4–200; default 40 | Caps each scheduled tracking-maintenance run. Work advances through CAS-protected state transitions and a durable expiring-soon marker. |
| `TRACKING_LINK_ENCRYPTION_SECRET` | Strongly recommended | Dedicated random value, at least 32 characters | AES-GCM encrypts the replay record used to make sender link regeneration idempotent. Falls back to `AUTH_SECRET`; rotation invalidates pending replay recovery only. |

Freshness is persisted when the sender list is loaded and by scheduled
maintenance. A new accepted location returns either freshness state to Active.
Changing thresholds affects future evaluations; it does not rewrite timestamps.

## Platform-administrator bootstrap

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `SUPER_ADMIN_EMAIL` | Required for first bootstrap | Normalized administrator email | Must exactly match the initial login. |
| `SUPER_ADMIN_PASSWORD_HASH` | Required in production | bcrypt hash, cost 12 recommended | Production bootstrap credential. Not an alternate password after the database user exists. |
| `SUPER_ADMIN_PASSWORD` | Local development only | Strong plaintext | Ignored for bootstrap in production. Leave unset in Vercel Production. |
| `SUPER_ADMIN_NAME` | Optional | `Locate Now Administrator` | Initial display name, limited by the user schema. |

After bootstrap, enroll TOTP and use password reset to rotate the temporary
password. Restrict access to these variables as break-glass credentials.

## Billing mode and providers

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `BILLING_TEST_MODE` | Required explicit choice | Keep `true` until approved | Any value except exact `"false"` selects the Test gateway. |
| `BILLING_GRACE_PERIOD_DAYS` | Optional | Positive integer; default 7 | Failed-payment grace-period length used by billing lifecycle processing. Review any non-default value as a commercial/access policy change. |
| `STRIPE_SECRET_KEY` | Required for live USD/CAD | Stripe secret | Creates live Stripe checkout sessions. |
| `STRIPE_WEBHOOK_SECRET` | Required for Stripe webhooks | Stripe signing secret | Validates timestamped webhook signatures. Coordinate rotation with endpoint retries. |
| `RAZORPAY_KEY_ID` | Required for live INR | Razorpay key ID | Creates subscriptions/payment links with its secret. Treat as server-only even though provider terminology calls it an ID. |
| `RAZORPAY_KEY_SECRET` | Required for live INR | Razorpay secret | Server-side API credential. |
| `RAZORPAY_WEBHOOK_SECRET` | Required for Razorpay webhooks | Webhook signing secret | Validates HMAC webhook signatures. |

Live recurring checkout also requires Stripe price IDs or Razorpay plan IDs on
each `PlanPrice` record through the platform-admin catalog.

Never set `BILLING_TEST_MODE=false` merely because keys are present. Complete
the provider checklist in [Deployment](DEPLOYMENT.md#11-configure-billing-providers).

## Maintenance

| Variable | Requirement | Format/default | Purpose |
| --- | --- | --- | --- |
| `CRON_SECRET` | Required on Vercel | Independent high-entropy value | Bearer secret for `/api/cron/maintenance`, the route scheduled by `vercel.json`. |
| `BILLING_CRON_SECRET` | Conditional | Different high-entropy value | Protects the separate `POST /api/billing/maintenance` route if used. |

Do not reuse session, provider, or trial secrets for cron authorization.

## Platform-managed variables

`NODE_ENV` is read to choose production-only security behavior. Next.js/Vercel
sets it. Do not add a conflicting `NODE_ENV` in Vercel Project Settings.

Vercel also provides deployment metadata variables, but the application does
not currently use them as a canonical origin. `NEXT_PUBLIC_APP_URL` remains
required.

## Secret generation

Generate a 48-byte base64url value:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Run separately for:

- `AUTH_SECRET`;
- `AUTH_RATE_LIMIT_SECRET`;
- `TRIAL_IDENTITY_HMAC_SECRET`;
- both 2FA secrets;
- `OAUTH_TRANSACTION_SECRET`;
- both cron secrets.

Do not derive values by adding suffixes to one master string.

## Vercel scope guidance

| Environment | Guidance |
| --- | --- |
| Development | `.env.local`, ignored by Git. Test database and providers only. |
| Preview | Separate Atlas database/user and provider sandbox callbacks. `NEXT_PUBLIC_APP_URL` must match the Preview strategy used for callbacks; a stable staging domain is easiest. |
| Production | Canonical HTTPS domain, production database, verified email sender, and explicit billing mode. |

Because arbitrary Vercel Preview URLs change, OAuth/email/payment callbacks
should use a stable Preview/staging domain or environment-specific provider
applications.

## Configuration validation checklist

Before deploy:

- every variable referenced by source appears in this file and `.env.example`;
- no variable contains an example placeholder;
- production URL is exact HTTPS;
- each secret is independent and at least 32 characters where required;
- Preview and Production databases differ;
- `SUPER_ADMIN_PASSWORD` is absent from production;
- work-email, reset, and billing senders are verified;
- dev email-link exposure is false/absent in production;
- verification storage is private/least-privilege and storage/scanner variables
  are configured as one reviewed set;
- reverse-geocoding URL and key are either both absent or both valid, and the
  provider URL uses HTTPS in production;
- tracking freshness thresholds are within bounds and Offline remains later
  than Stale;
- billing remains Test until live review;
- provider IDs in MongoDB match seeded amounts/currencies;
- cron secrets differ;
- no secret appears in client bundles or `NEXT_PUBLIC_*`.

After changing any key, follow the rotation impact table in
[Security](SECURITY.md#key-rotation-impact) and redeploy.
