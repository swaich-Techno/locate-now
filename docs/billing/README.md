# Billing and payment setup

Locate Now defaults to `BILLING_TEST_MODE=true`. Simulated transactions are stored with `isTest: true`, surfaced as test data in the UI, and never presented as real charges.

## Stripe

Before enabling Stripe:

1. Create Stripe products and recurring monthly/annual prices for each enabled region/currency.
2. Store the price IDs on the corresponding plan-price records from the Locate Now platform-admin plan editor.
3. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in Vercel.
4. Register `https://YOUR_DOMAIN/api/webhooks/stripe`.
5. Subscribe to checkout completion, invoice payment success/failure, subscription updates/cancellation, and refund events supported by the handler.
6. Send signed Stripe test events and verify idempotency before using live keys.

Stripe secrets are used only by server modules. The webhook handler validates the timestamped `Stripe-Signature` HMAC and rejects stale or invalid signatures.

## Razorpay

Before enabling Razorpay:

1. Create recurring plans for each enabled regional price.
2. Store monthly/annual plan IDs from the super-admin plan editor.
3. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in Vercel.
4. Register `https://YOUR_DOMAIN/api/webhooks/razorpay`.
5. Enable the payment/subscription events supported by the handler.
6. Validate signed Razorpay test events and duplicates before using live credentials.

Razorpay signatures are verified server-side with HMAC SHA-256.

## Production checklist

Do not set `BILLING_TEST_MODE=false` until all of the following are complete:

- Provider products and recurring price identifiers match the configured currency and billing period.
- Success/cancel URLs use the production domain.
- Webhook retry and duplicate-event behavior has been tested.
- Upgrade, downgrade, cancellation, renewal, refund, and failed-payment state are reconciled with provider records.
- Coupons and proration charged by the provider match Locate Now’s invoice calculations.
- Overage collection/invoicing behavior is explicitly configured.
- Money/accounting policy and integer minor-unit migration are reviewed.
- Tax-inclusive/exclusive settings, invoice wording, registrations, and local tax compliance are reviewed.
- Refund, cancellation, privacy, and commercial terms are published.

## Offline payments

The super admin can record bank transfer, UPI, cash, cheque, manual invoice, or other payments. Internal notes are stored on the manual-payment record and are not included in company billing summaries.

## Webhook idempotency

Every provider event is keyed by provider event ID. Successfully processed duplicates return safely without applying billing changes twice. Failed attempts record failure details and may be retried according to the handler’s retry-safe state.
