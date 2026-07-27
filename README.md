# Locate Now

Locate Now is a consent-first live location and dispatch application built with Next.js, MongoDB, and Vercel.

It creates secure, expiring tracking links, collects foreground browser geolocation updates, shows the latest position in a tenant-scoped dispatch dashboard, and enforces subscription quotas on the server when a link is generated.

## Included

- Company registration with a 14-day / 10-request free trial
- Password authentication with bcrypt and signed HTTP-only session cookies
- Authenticator-app two-factor authentication with encrypted secrets,
  replay protection, and one-time recovery codes
- Enumeration-safe, single-use password reset links with session revocation
- Explicitly linked Google and LinkedIn OpenID Connect sign-in
- Company-admin, dispatcher, and Locate Now platform-admin roles
- Cryptographically random tracking links stored as one-way hashes
- On-device QR generation, native share-sheet support, and QR download
- Continuous foreground geolocation with an offline queue
- Five-second dispatch polling, six-decimal coordinates, and Google Maps links
- Company-side coordinate copying and static-point sharing with native-share
  and clipboard fallbacks
- Automatic plan-based location retention
- Team and branch limits enforced on server APIs
- Starter, Business, Professional, and manual Enterprise plans
- Full ISO country selection with localized paid launch pricing for India
  (INR), Canada (CAD), and the United States (USD)
- Test-mode checkout, coupons, add-ons, upgrade, scheduled downgrade, cancellation, reactivation, payment-failure/grace states, invoices, offline payments, manual subscriptions, usage adjustments, and billing analytics
- Stripe and Razorpay provider abstractions with signed, idempotent webhook processing
- Printable invoice pages and explicit tax-review notices

## Important tracking limitation

This is a web application. It provides live updates while the tracking page remains open in the foreground. Mobile operating systems may suspend browser GPS after the screen locks or the browser moves to the background. Guaranteed background tracking requires a native mobile application.

## Local setup

Requirements:

- Node.js 20.11 or newer
- MongoDB Atlas or another MongoDB deployment

```bash
cp .env.example .env.local
npm install
npm run dev
```

On Windows PowerShell, copy `.env.example` to `.env.local` using File Explorer or:

```powershell
Copy-Item .env.example .env.local
```

Set at minimum:

```dotenv
MONGODB_URI=mongodb+srv://...
MONGODB_DB_NAME=locate_now
AUTH_SECRET=a-random-value-with-at-least-32-characters
AUTH_RATE_LIMIT_SECRET=a-different-random-value-with-at-least-32-characters
TWO_FACTOR_ENCRYPTION_SECRET=a-dedicated-random-value-with-at-least-32-characters
TWO_FACTOR_RECOVERY_SECRET=another-dedicated-random-value-with-at-least-32-characters
OAUTH_TRANSACTION_SECRET=a-different-random-value-with-at-least-32-characters
NEXT_PUBLIC_APP_URL=http://localhost:3000
BILLING_TEST_MODE=true
```

Seed billing plans and prices:

```bash
npm run billing:seed
```

Add `-- --samples` to create clearly labeled sample billing records for development.

## Google and LinkedIn sign-in

Social sign-in is credential-gated: the buttons become active only after the
provider client ID/secret and `OAUTH_TRANSACTION_SECRET` are configured.
Register each exact callback URL in the matching provider console:

```text
https://locate-now.vercel.app/api/auth/oauth/google/callback
https://locate-now.vercel.app/api/auth/oauth/linkedin/callback
```

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LINKEDIN_CLIENT_ID`, and
`LINKEDIN_CLIENT_SECRET` in Vercel, then redeploy. Existing users first log in
with their password and connect the provider under **Settings → Sign-in
methods**. Locate Now never attaches a provider based only on a matching email;
the connection requires a recent authenticated session and the same verified
email address.

## Account security and password reset

Signed-in users can enroll an authenticator app at `/account/security`.
Enrollment shows recovery codes once; store them outside the browser. Enabling
or disabling 2FA revokes prior sessions, and an enabled account must complete
the second factor after either password or social sign-in.

Password reset is available from `/forgot-password`. Production delivery uses
Resend and requires both `RESEND_API_KEY` and
`PASSWORD_RESET_EMAIL_FROM`. The sender must be on a verified domain.
`NEXT_PUBLIC_APP_URL` is the only origin used to construct production reset
links.

## Quality gates

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Quick end-to-end test

1. Open `/signup`, choose a country, and create a company account. Test India,
   Canada, and the United States separately to verify INR, CAD, and USD.
2. Confirm Billing shows `Free Trial`, 10 included requests, and test-payment mode.
3. From `/dashboard`, create a tracking link.
4. Open the link on a phone over HTTPS.
5. Tap **Start live sharing**, allow precise location, and keep the page open.
6. Return to the dashboard and confirm the map, reported coordinates, and
   captured-time freshness update.
7. Copy the coordinates, share the latest static Maps link, and confirm the
   shared point matches the dashboard without exposing the driver tracking
   token.
8. Open Billing, choose a paid plan, and complete the clearly labeled simulated transaction.
9. Sign in with `SUPER_ADMIN_EMAIL` and the one-time password represented by
   `SUPER_ADMIN_PASSWORD_HASH` to provision the platform admin, then enroll 2FA
   from **Login security**. The environment credential is not an alternate
   password after the database account exists.

See [docs/TESTING.md](docs/TESTING.md) for the full checklist and [docs/billing/README.md](docs/billing/README.md) for payment-provider setup.

## Vercel

Create a new Vercel project from this repository and configure all required environment variables. The included `vercel.json` runs daily maintenance for expired tracking requests, scheduled subscription changes, renewal windows, and notification thresholds.

Keep `BILLING_TEST_MODE=true` until Stripe/Razorpay products, webhooks, tax behavior, policies, and the full provider lifecycle have been reviewed.

## Data model

Every operational and billing record is scoped by `companyId`. Location usage is counted once when the server creates a secure link; drafts, GPS pings, retries, expired requests, and cancellations do not refund or add usage.

MongoDB TTL indexes remove expired location pings. The maintenance route also expires stale request records and advances billing lifecycle state.
