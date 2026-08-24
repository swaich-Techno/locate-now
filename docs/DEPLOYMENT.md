# Deployment

Status: manual production and test-environment runbook
Last reviewed: 2026-07-29

## Deployment target

The repository remote is:

```text
https://github.com/swaich-Techno/locate-now.git
```

The local checkout is linked to a Vercel project named `locate-now`. The
expected current canonical application URL is:

```text
https://locate-now.vercel.app
```

A local `.vercel/project.json` link does not prove that the current commit is
deployed. A release is complete only after the exact tested commit is pushed,
deployed, reaches Vercel Ready state, and passes the post-deploy checks below.

## Environment classes

Use separate resources for:

- local development;
- Vercel Preview/staging;
- Vercel Production.

Do not point Preview at the production MongoDB database. Use separate provider
webhooks, OAuth callbacks, Resend senders where needed, and billing test/live
keys for each environment.

## 1. Release preflight

From a clean checkout:

```powershell
git fetch origin
git status --short
git log -1 --oneline
npm ci
npm run lint
npm run typecheck
npm test
npm run build
git diff --check
```

Expected:

- no unexpected working-tree changes;
- the intended commit at `HEAD`;
- zero lint warnings;
- zero TypeScript errors;
- all tests passing;
- successful production build;
- no whitespace errors.

`npm install` is the specification's required dependency check;
`npm ci` is preferred in release automation because it honors the lockfile
exactly. Run `npm install` when intentionally updating dependencies, then commit
the resulting lockfile.

Do not deploy:

- a dirty or uncommitted source tree;
- a build with ignored failures;
- a branch that has not been pushed to the intended GitHub remote;
- live billing before provider sandbox review;
- real verification documents before the private bucket/scanner, access,
  encryption, retention, and incident controls are reviewed and configured.

## 2. MongoDB Atlas setup

### M0 for rapid functional testing

MongoDB Atlas M0 can be used for a quick non-production functional environment.
Atlas labels and screens can change, but the required actions are:

1. Create or select an Atlas project named **Locate Now**.
2. Open **Database** / **Build a Database** and create a Free M0 deployment.
3. Select a region near the Vercel deployment and name it
   `locate-now-m0`.
4. Create a dedicated database user. Generate the password in a password
   manager; do not reuse an Atlas account password.
5. Grant only the permissions needed for the `locate_now` database. Avoid Atlas
   project-owner credentials in the application.
6. Configure Network Access.
7. Choose the Node.js driver connection method and copy the SRV URI.
8. Replace the username/password placeholders and percent-encode reserved
   characters.
9. Set database name `locate_now`.

M0 is suitable for a functional trial, not a commercial production guarantee.
Free-tier capacity, backup, observability, support, connection, and network
features are limited. Verify the current Atlas plan capabilities and move to a
production tier with backups and an approved recovery objective before storing
commercial location/verification data.

### Network access

Prefer private networking or fixed approved Vercel egress. Standard serverless
egress and an Atlas free tier may not provide a small stable IP allowlist.

If a temporary test must use `0.0.0.0/0`, document the exception and compensate
with:

- a unique high-entropy database password;
- least-privilege database user;
- TLS/SRV connection;
- no credential in source, shell history, screenshots, or logs;
- immediate credential rotation after testing;
- Atlas access alerts and review;
- a plan to replace public access before production.

Do not describe a globally open Atlas allowlist as production-ready.

### Required MongoDB behavior

Registration, request creation plus usage/audit, location ingest plus latest
snapshot/audit, recipient/sender lifecycle, link-open, token regeneration,
trial identity, and trial-appeal reservation/finalization use transactions. The
deployment must be a replica set or another MongoDB topology that supports
transactions. Atlas M0 uses a replica-set topology and is suitable for
functional transaction testing, subject to its free-tier operating limits.

Use a dedicated connection string:

```dotenv
MONGODB_URI=mongodb+srv://APP_USER:URL_ENCODED_PASSWORD@HOST/locate_now?retryWrites=true&w=majority
MONGODB_DB_NAME=locate_now
```

Test from the application environment, not only from a desktop whose IP is
already allowed.

### Indexes and migrations

The repository currently has no standalone migration/index command. Mongoose
initializes indexes as models are used, but production index rollout must be
observed and verified rather than assumed.

At minimum confirm:

- unique company/user/business-verification indexes;
- current and replaced tracking-token indexes;
- unique tracking client-event index;
- location retention TTL;
- unique trusted installation/cookie and strong trial claim indexes;
- trial activation idempotency;
- email verification, password reset, OAuth, and 2FA TTL indexes;
- one subscription per company and usage cycle;
- payment and webhook idempotency;
- unique purchased add-on payment.

Before applying a new unique index to existing data, aggregate for duplicates
and resolve them through an audited migration. Do not delete conflicting
billing or identity records merely to make index creation pass.

Use Atlas **Collections** / **Indexes** or `mongosh` with an approved
administrator account:

```javascript
use("locate_now")
db.trackingrequests.getIndexes()
db.locationpings.getIndexes()
db.businessverifications.getIndexes()
db.trialidentities.getIndexes()
db.subscriptions.getIndexes()
db.paymentWebhookEvents.getIndexes()
```

Collection casing can differ from a manually chosen name; inspect
`db.getCollectionNames()` first.

### Existing-data rollout

For an existing database:

1. Take a tested backup or snapshot.
2. Put billing providers in Test mode.
3. Identify existing businesses without `BusinessVerification`.
4. Create Manual Review records through an audited migration; do not silently
   mark real companies Verified.
5. Preserve existing valid trial dates, but do not create new implicit trials.
6. Run the billing seed to set the 10-link trial limit and remove Trial/Starter
   from default add-on eligibility.
7. Audit duplicate purchased-add-on payment IDs before enabling the unique
   index.
8. Confirm legacy request states map safely to the new lifecycle.
9. Verify a suspended company/verification invalidates open recipient access.
10. Inspect index build status and query plans before restoring traffic.

No migration script for steps 3, 4, 7, or 8 is included in this repository.
Prepare and review a one-off migration before applying these steps to live
data.

## 3. Generate secrets

Generate each secret independently. A portable Node.js command is:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Run it once for each HMAC/encryption/session/cron secret and store the results
directly in the organization's secret manager or Vercel. Do not paste generated
values into chat, source, issue trackers, or documentation.

Create the production platform-admin bcrypt hash on a controlled workstation:

```powershell
node -e "const b=require('bcryptjs'),r=require('node:readline').createInterface({input:process.stdin,output:process.stdout});r.question('Temporary bootstrap password: ',p=>b.hash(p,12).then(h=>{console.log(h);r.close()}))"
```

The prompt may echo input in some terminals. Prefer an approved secret-management
tool if that is unacceptable. Put only the resulting bcrypt hash in
`SUPER_ADMIN_PASSWORD_HASH`. Do not configure `SUPER_ADMIN_PASSWORD` in
production.

See [Environment variables](ENVIRONMENT_VARIABLES.md) for required settings and
rotation impact.

## 4. Link Vercel and configure variables

Install/authenticate the CLI without adding it to application dependencies:

```powershell
npx vercel@latest login
npx vercel@latest link --project locate-now
```

Verify the linked project:

```powershell
Get-Content .vercel\project.json
git remote -v
```

`.vercel` is ignored and must not be committed.

Add variables from the Vercel dashboard under **Project Settings →
Environment Variables**, or interactively:

```powershell
npx vercel@latest env add NEXT_PUBLIC_APP_URL production
npx vercel@latest env add MONGODB_URI production
npx vercel@latest env add MONGODB_DB_NAME production
npx vercel@latest env add AUTH_SECRET production
npx vercel@latest env add AUTH_RATE_LIMIT_SECRET production
npx vercel@latest env add TRIAL_IDENTITY_HMAC_SECRET production
npx vercel@latest env add TWO_FACTOR_ENCRYPTION_SECRET production
npx vercel@latest env add TWO_FACTOR_RECOVERY_SECRET production
npx vercel@latest env add OAUTH_TRANSACTION_SECRET production
npx vercel@latest env add CRON_SECRET production
```

Repeat all required variables for Preview with non-production values.
`NEXT_PUBLIC_APP_URL` must be the exact canonical HTTPS origin in production:

```text
https://locate-now.vercel.app
```

If a custom domain becomes canonical, update:

- `NEXT_PUBLIC_APP_URL`;
- OAuth callback registrations;
- Stripe/Razorpay webhooks;
- Resend links/sender policy;
- CSP/provider tests.

Redeploy after any variable change.

## 5. Seed the billing catalog

Run the seed once against each environment after its MongoDB connection is
available:

```powershell
npm run billing:seed
```

The command expects `MONGODB_URI` and `MONGODB_DB_NAME` in the process
environment. Use a secret-injected CI job or controlled administration shell.
Do not put the URI directly in command history.

The seed is idempotent and creates/updates:

- Free Trial, Starter, Business, Professional, and Enterprise;
- the 10-request, 14-day trial;
- INR, CAD, and USD launch prices;
- Business/Professional request-pack eligibility;
- regional request packs;
- the sample `WELCOME20` coupon.

Never use:

```powershell
npm run billing:seed -- --samples
```

against production. Samples are allowed only outside `NODE_ENV=production` and
must remain isolated/test-labeled.

After seeding, inspect `/admin/billing`, regional prices, pack plan eligibility,
and test markers.

## 6. Bootstrap the platform administrator

Set:

```dotenv
SUPER_ADMIN_EMAIL=admin@your-domain.example
SUPER_ADMIN_PASSWORD_HASH=$2b$12$...
SUPER_ADMIN_NAME=Locate Now Administrator
```

Then:

1. deploy;
2. sign in once using the matching email and temporary password;
3. confirm a `SUPER_ADMIN` user is created;
4. enroll TOTP at `/account/security`;
5. save recovery codes in the organization vault;
6. sign out and verify the TOTP challenge;
7. rotate the temporary password through Forgot Password;
8. verify prior sessions are revoked.

The environment hash is a bootstrap, not a perpetual second password after the
database account exists.

## 7. Configure Resend and email verification

1. Add and verify the sending domain in Resend.
2. Create least-privilege production and non-production API keys.
3. Set:

```dotenv
RESEND_API_KEY=...
EMAIL_VERIFICATION_EMAIL_FROM=Locate Now Verification <verify@your-domain.example>
PASSWORD_RESET_EMAIL_FROM=Locate Now Security <security@your-domain.example>
BILLING_EMAIL_FROM=Locate Now Billing <billing@your-domain.example>
EMAIL_VERIFICATION_TTL_MINUTES=60
```

4. Register SPF, DKIM, and DMARC records.
5. Verify a new registration queues and receives a one-time work-email link.
   Normal/production delivery runs through Next.js `after()`; only the explicit
   non-production diagnostic mode issues synchronously and returns a raw
   fragment URL.
6. Confirm the token is in the URL fragment, is removed before exchange, can be
   used once, and expires.
7. Confirm an OIDC verified claim marks only the exact matching account email
   and invalidates any outstanding email-link token for that user.
8. Test reset delivery, generic unknown-email responses, expiry, and session
   revocation.

`EMAIL_VERIFICATION_EXPOSE_DEV_LINK=true` is for non-production diagnostics
only. Do not set it in Vercel Production.

If Resend is absent, delivery is not configured. Do not approve a commercial
launch that depends on email verification/reset without confirming delivery.

## 8. Configure Google and LinkedIn

Create provider web applications and register exact callbacks:

```text
https://locate-now.vercel.app/api/auth/oauth/google/callback
https://locate-now.vercel.app/api/auth/oauth/linkedin/callback
```

Set:

```dotenv
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...
OAUTH_TRANSACTION_SECRET=...
```

Verify:

- buttons are absent/disabled until configuration exists;
- Google state, nonce, and PKCE succeed;
- LinkedIn state/nonce flow succeeds;
- mismatched/unverified email claims are rejected;
- a provider cannot attach from email alone;
- explicit linking requires a recent signed-in session;
- linked login still requires TOTP.

## 9. Configure business verification

Without a completed approved provider adapter, leave:

```dotenv
FMCSA_VERIFICATION_API_URL=
FMCSA_VERIFICATION_API_KEY=
```

and staff `/admin/verifications`. Manual Review is the safe default.

Do not set placeholder FMCSA credentials expecting automatic approval. The
current provider class still routes to Manual Review until an approved response
contract is implemented and tested.

### Private document providers

The scan-before-store pipeline is implemented but unavailable until both
providers are configured.

1. Create a private path-style S3-compatible bucket. Deny every public ACL and
   bucket policy, enable provider-side encryption and access logging, and
   configure approved retention/versioning rules.
2. Create a dedicated non-session access key limited to GetObject, PutObject,
   and DeleteObject under one prefix. The adapter does not support an S3 session
   token; do not use temporary credentials or a broad account key.
3. Procure a private HTTPS malware scanner that accepts the raw file body with
   Bearer authentication, `x-content-sha256`, and
   `x-document-content-type`. It must return:

   ```json
   { "status": "CLEAN", "reference": "optional-provider-reference" }
   ```

   or exact status `INFECTED`. Review provider retention, subprocessors,
   residency, incident notification, and deletion terms.
4. Set:

   ```dotenv
   VERIFICATION_DOCUMENT_MAX_BYTES=5242880
   VERIFICATION_DOCUMENT_MAX_FILES=5
   VERIFICATION_DOCUMENT_S3_ENDPOINT=https://storage.example
   VERIFICATION_DOCUMENT_S3_BUCKET=locate-now-verification
   VERIFICATION_DOCUMENT_S3_REGION=auto
   VERIFICATION_DOCUMENT_S3_ACCESS_KEY_ID=...
   VERIFICATION_DOCUMENT_S3_SECRET_ACCESS_KEY=...
   VERIFICATION_DOCUMENT_STORAGE_PREFIX=verification-documents
   VERIFICATION_DOCUMENT_STORAGE_TIMEOUT_MS=10000
   VERIFICATION_DOCUMENT_SCAN_URL=https://scanner.example/scan
   VERIFICATION_DOCUMENT_SCAN_BEARER_TOKEN=...
   VERIFICATION_DOCUMENT_SCAN_PROVIDER_NAME=PRIVATE_HTTP_SCANNER
   VERIFICATION_DOCUMENT_SCAN_TIMEOUT_MS=15000
   ```

5. Upload clean PDF/JPEG/PNG samples and confirm extension, declared MIME, and
   magic bytes must agree. Confirm an infected file, scanner outage, invalid
   response, or storage outage retains no applicant file/record.
6. Confirm repair/roadside/towing/maintenance submission is blocked until at
   least one attached document is Clean.
7. From an authenticated platform-admin client, download through
   `/api/admin/verifications/:verificationId/documents/:documentId` and inspect
   its attachment/no-store/sandbox headers and audit. The current admin page has
   no download button.
8. Create monitored orphan reconciliation and retention/deletion jobs. Scanner,
   object storage, MongoDB, and audit cannot transact together, so compensating
   cleanup cannot prove zero private orphans after every outage.
9. Migrate or remove through an audited procedure any legacy document rows that
   lack opaque document ID, MIME, size, and Clean scan evidence.

## 10. Configure optional reverse geocoding

Leave the feature unconfigured unless an approved provider or internal proxy is
available. Locate Now expects one server-side HTTPS endpoint that:

- accepts a `GET` request with `latitude` and `longitude` query parameters;
- authenticates `Authorization: Bearer YOUR_KEY`;
- returns JSON with a non-empty string in `formattedAddress`,
  `display_name`, or `address`;
- permits business use and caching under the selected contract.

Set in the intended Vercel environment:

```dotenv
REVERSE_GEOCODING_PROVIDER_URL=https://provider.example/v1/reverse
REVERSE_GEOCODING_API_KEY=replace-with-provider-key
REVERSE_GEOCODING_CACHE_TTL_HOURS=168
```

The TTL accepts 1 through 720 hours and falls back to 168. Results are shared by
a five-decimal coordinate bucket and have a MongoDB TTL index. Review the
provider's precision, data-residency, privacy, cache-license, attribution, and
deletion requirements before enabling it.

Validate both configurations:

1. With URL/key absent, the feature is hidden or unavailable and
   `POST /api/coordinates/reverse` returns
   `REVERSE_GEOCODING_UNAVAILABLE`; coordinate display and map links still work.
2. With an approved sandbox, a Verified entitled company receives an explicitly
   approximate address; a repeated bucket returns `cached: true`.
3. Invalid coordinates, cross-origin requests, unavailable entitlements,
   provider timeouts, rate limits, and malformed/empty provider responses fail
   without exposing the key or provider payload.

## 11. Configure billing providers

Keep:

```dotenv
BILLING_TEST_MODE=true
BILLING_GRACE_PERIOD_DAYS=7
```

until both provider and product lifecycle tests pass.

`BILLING_GRACE_PERIOD_DAYS` must be a positive integer and defaults to seven.
Treat a change as an access, collections, customer-communication, and commercial
policy change—not merely an infrastructure setting.

### Stripe

1. Create products and monthly/annual recurring prices for each active
   USD/CAD plan.
2. Enter the price IDs in `/admin/billing`.
3. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`.
4. Register:

```text
https://locate-now.vercel.app/api/webhooks/stripe
```

5. Enable only events handled by the application.
6. Replay valid, invalid, stale, duplicate, failure, cancellation, and refund
   events in Stripe test mode.

### Razorpay

1. Create monthly/annual plans for each active INR plan.
2. Enter plan IDs in `/admin/billing`.
3. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
   `RAZORPAY_WEBHOOK_SECRET`.
4. Register:

```text
https://locate-now.vercel.app/api/webhooks/razorpay
```

5. Replay valid, invalid, duplicate, failed, cancelled, and refunded test
   events.

Before `BILLING_TEST_MODE=false`, review:

- provider IDs after every seed/price change;
- tax inclusion/registration;
- refunds and cancellations;
- proration and coupons;
- failed payment/grace behavior;
- reconciliation ownership;
- minor-unit money storage;
- published commercial policies.

See [Billing provider setup](billing/README.md).

## 12. Scheduled maintenance

`vercel.json` schedules:

```text
17 3 * * *
```

for `/api/cron/maintenance`.

Set a strong `CRON_SECRET`. Vercel Cron sends it as a Bearer authorization
value. The route expires elapsed tracking requests, persists Location Stale and
Recipient Offline states, and advances billing maintenance. Company request-list
loads also run the freshness updater for that tenant, so sender-visible state
does not depend only on the daily backstop.

Optional thresholds:

```dotenv
TRACKING_STALE_AFTER_SECONDS=30
TRACKING_OFFLINE_AFTER_SECONDS=120
```

Stale accepts 30–3,600 seconds. Offline accepts 60–86,400 seconds and is forced
to at least Stale + 30 seconds.

`BILLING_CRON_SECRET` separately protects
`POST /api/billing/maintenance` if an internal scheduler uses that endpoint.
Use a different value.

After deploy, invoke the schedule in an approved Preview/test environment and
confirm:

- missing/incorrect secret returns 401;
- valid run completes once;
- expired trials/requests transition correctly;
- Location Stale/Recipient Offline maintenance behavior matches policy;
- duplicate runs are safe;
- no secret appears in logs.

## 13. Deploy

Create a Preview deployment:

```powershell
npx vercel@latest
```

Record the Preview URL and run the complete smoke test. Then deploy the exact
same source state:

```powershell
npx vercel@latest --prod
```

Alternatively, push the tested commit to the GitHub branch configured for
production:

```powershell
git push origin main
```

Wait for Vercel to report Ready. Confirm the deployed commit SHA in Vercel
before testing. Do not infer success from the command returning a URL.

## 14. Post-deploy smoke test

Use fresh test business data and test providers:

1. Open `/`, `/terms`, `/privacy`, and every `/legal/*` policy.
2. Verify HTTPS, HSTS, CSP, frame denial, and geolocation Permissions Policy.
3. Register a supported business and verify its work email.
4. Confirm the account is restricted to verification/security/settings.
5. For a repair-style business, upload one clean private document, reject one
   infected/mismatched sample, and download the clean file through the secured
   admin API; confirm no object key/credential appears in the browser.
6. Submit verification; approve in `/admin/verifications`.
7. Activate the eligible trial; confirm 14 days, 10 links, no dispatcher seat,
   and locked add-ons.
8. Create a request and open it on a real phone over HTTPS.
9. Confirm no permission prompt before the recipient button.
10. Test one-time, live, stop, restart, offline queue, and sender end.
11. Regenerate; confirm old URL is Link Replaced, new URL works, and usage does
    not increment.
12. Confirm coordinates, static share, satellite link, and manual pin.
13. If reverse geocoding is configured, confirm the address is labeled
    approximate, a repeated coordinate is cached, and the provider key is never
    returned. If unconfigured, confirm the feature is unavailable without
    affecting coordinate/map actions.
14. Test all five recipient languages.
15. Confirm a second email on the same trusted installation cannot obtain a
    second trial.
16. Exercise one synthetic Manual Review trial decision: submit at
    `/dashboard/trial-review`, review at `/admin/trial-reviews`, and confirm a
    safe approval creates exactly one trial while a confirmed prior-trial match
    cannot be approved.
17. Confirm Trial and Starter add-on checkout/completion/consumption are
    rejected.
18. Complete one paid Test checkout and one eligible Business add-on Test
    checkout; verify Test labels.
19. Test password reset and TOTP login/recovery.
20. Suspend the verification/company and confirm open recipient links and all
    operational APIs fail closed.
21. Confirm another tenant cannot read any request, coordinate, member, branch,
    invoice, or payment.
22. Trigger maintenance with valid and invalid secrets.
23. Review Vercel, Atlas, scanner, and storage logs for secrets, raw links,
    hashes, source filenames, object keys, or stack traces.

Follow [Testing](TESTING.md) for full coverage.

## Rollback

Application rollback:

1. stop live billing or return `BILLING_TEST_MODE=true` if billing is affected;
2. end/suspend abusive or unsafe request flows;
3. promote the last known-good Vercel deployment;
4. verify its exact commit and environment variables;
5. rerun security and tracking smoke tests.

Database rollback:

- do not use destructive resets;
- restore only from a tested backup with incident approval;
- prefer forward-compatible fixes because the previous application may not
  understand new states/indexes;
- preserve payments, audit events, trial claims, and tracking evidence;
- reconcile provider events that occurred during rollback.

Secret rollback is normally a second rotation, not restoration of a suspected
compromised value.

## Monitoring

At minimum alert on:

- authentication, email/reset, verification, and trial rate-limit spikes;
- repeated trial hard matches and Manual Review decisions;
- verification queue age;
- verification scanner/storage errors and orphan-reconciliation findings;
- tracking 4xx/5xx and queue retry spikes;
- location ingest latency and stale/offline counts;
- failed/invalid webhooks and duplicate events;
- payment assignment mismatch/manual review;
- maintenance failure;
- MongoDB connection saturation, storage, index builds, and TTL lag;
- unexpected platform-admin actions.

The repository does not include a production observability vendor integration.
Select one, apply data minimization, and ensure raw tracking URLs and secrets are
redacted before export.

## Launch blockers and external dependencies

The following remain outside or incomplete in this repository:

- production-grade MongoDB backups, private networking, monitoring, and
  controlled index migrations;
- approved FMCSA/commercial verification adapter or staffed manual review;
- approved/configured private S3 and scanner providers, encryption/public-access
  evidence, legacy document migration, orphan reconciliation, retention,
  deletion/legal hold, and an administrator download control;
- durable distributed rate limiting for all public/operational routes;
- approved reverse-geocoding provider contract and environment configuration
  if approximate-address lookup will be enabled;
- complete notification preferences and paid SMS/WhatsApp/webhook providers;
- stale/offline transition notifications/audit and proactive closing of request
  records on suspension (recipient token access already fails closed);
- external tamper-evident audit/observability pipeline;
- provider product, tax, refund, and accounting configuration;
- database-backed and real-device E2E evidence;
- penetration, privacy, accessibility, and qualified legal reviews;
- a native application for guaranteed background tracking or physical-device
  attestation.

Do not claim commercial production readiness until the applicable blockers have
owners, evidence, and an accepted residual-risk decision.
