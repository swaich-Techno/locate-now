# Locate Now testing guide

## Automated checks

Run:

```bash
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

The billing suite covers domain calculations, trial and grace access, quotas, monthly windows, annual allowances, downgrade blockers, coupon math, add-on entitlement, regional pricing, webhook signatures, idempotent consumption behavior, and required model isolation/indexes.

The authentication suite also checks the RFC 6238 TOTP profile, clock window,
user-bound secret encryption, tamper rejection, and high-entropy recovery-code
normalization.

## Account security

1. Log in with a password and open `/account/security`.
2. Scan the QR code with a standards-based authenticator and confirm a current
   six-digit code.
3. Save the recovery codes, sign out, and verify password login pauses at the
   two-factor screen before any dashboard session is created.
4. Confirm a current authenticator code works once and cannot be replayed in
   the same 30-second step.
5. Confirm one recovery code works once and is rejected on reuse.
6. If Google or LinkedIn is configured, verify social sign-in also pauses at
   the same second-factor screen.
7. Disable 2FA with the current password and a fresh factor code; confirm all
   previous sessions are revoked.
8. Request a reset from `/forgot-password`. The visible response must be
   identical for registered and unknown email addresses.
9. Use the emailed link once, verify it expires after 30 minutes, and confirm
   the old password and all pre-reset sessions stop working.

Password-reset email delivery requires `RESEND_API_KEY` and a verified
`PASSWORD_RESET_EMAIL_FROM` sender.

## Live tracking

Use two devices or two browser windows.

1. Register a company at `/signup`.
2. Create a request from `/dashboard`.
3. Copy the resulting link.
4. Open it on a phone using the deployed HTTPS URL.
5. Verify the page identifies the requesting company, the assignment, and the expiry before GPS starts.
6. Tap **Start live sharing** and approve precise browser location.
7. Verify the dashboard changes from awaiting response to live, shows
   latitude/longitude to six decimal places, and uses the capture time for
   freshness.
8. Use **Copy coordinates** and **Share latest point**. Confirm the shared
   Google Maps URL represents the same static point and does not expose the
   private driver tracking token.
9. Disable the phone network briefly, move, and restore connectivity. Verify
   the page reports queued updates, later sends them, and labels the dashboard
   point as captured offline.
10. Repeat the offline step, but press **Stop sharing** before reconnecting.
    Confirm the queued coordinates are discarded and never delivered later.
11. End sharing. Verify the token returns a closed state and rejects more pings.
12. Verify another company account cannot read or modify this request.

Expected browser behavior: foreground updates continue while the page is visible. Background/locked-screen behavior is not guaranteed.

## Subscription scenarios

Test each scenario with test mode enabled:

1. New account starts a 14-day free trial.
2. Trial has a 10-link hard limit.
3. Expired trial cannot create links.
4. Usage resets at the next monthly cycle.
5. Server rejects a link after a hard limit.
6. Upgrade creates a clearly labeled simulated checkout and activates after confirmation.
7. Downgrade schedules for the next billing date and rejects capacity conflicts.
8. Cancellation supports period-end and immediate behavior.
9. Failed payment enters the configured grace workflow.
10. Grace expiration restricts new links.
11. Coupon validation checks eligibility, dates, currency, and company limits.
12. Add-on credits are used after regular allowance.
13. Super admin can activate a manual subscription.
14. Company data remains tenant-isolated.
15. Stripe HMAC signatures are accepted/rejected correctly.
16. Razorpay HMAC signatures are accepted/rejected correctly.
17. Duplicate webhook and usage keys are idempotent.
18. Annual subscriptions retain monthly allowance unless configured as pooled.
19. Company country maps to server-assigned regional pricing.
20. Team, branch, CSV, integration, and branding features are enforced by server services.
21. India, Canada, and the United States show INR, CAD, and USD prices respectively.
22. Another ISO country can start the trial but cannot enter paid checkout.
23. Each launch currency offers 100, 500, 1,000, and 5,000-link add-on packs.

## Billing UI

- Validate 70%, 90%, and 100% usage notices.
- Confirm invoices and payments show a `TEST` marker for simulations.
- Print an invoice and verify the tax-review notice is present.
- Confirm Enterprise cannot be self-purchased.
- Confirm dispatch users cannot access company billing.
- Confirm only the Locate Now platform admin can access `/admin/billing`.

## Responsive and accessibility

Check 375, 768, 1024, and 1440 pixel widths.

- No horizontal page scroll
- No content behind fixed navigation
- At least 44×44 pixel touch targets
- Visible keyboard focus
- Meaningful labels for icon buttons
- Loading and error feedback for every async operation
- Reduced-motion preference disables nonessential motion
- Light-mode text contrast meets WCAG AA targets
