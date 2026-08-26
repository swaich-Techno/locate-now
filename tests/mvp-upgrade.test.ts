import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeTrackingDeliveryMutation } from "../lib/tracking-delivery";
import {
  lastUpdatedSeconds,
  trackingSessionState,
} from "../lib/tracking-session-state";
import {
  DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS,
  DEFAULT_TRACKING_STALE_AFTER_SECONDS,
} from "../lib/tracking-freshness";
import { canManageTrackingRequest } from "../lib/tracking-lifecycle";

const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const authForm = readFileSync(
  new URL("../components/auth-form.tsx", import.meta.url),
  "utf8",
);
const demo = readFileSync(
  new URL("../app/demo/demo-client.tsx", import.meta.url),
  "utf8",
);
const demoRecipient = readFileSync(
  new URL(
    "../app/demo/share/[token]/recipient-client.tsx",
    import.meta.url,
  ),
  "utf8",
);
const requestRoute = readFileSync(
  new URL("../app/api/requests/route.ts", import.meta.url),
  "utf8",
);
const trackingRoute = readFileSync(
  new URL("../app/api/track/[token]/route.ts", import.meta.url),
  "utf8",
);
const loginPage = readFileSync(
  new URL("../app/login/page.tsx", import.meta.url),
  "utf8",
);
const signupPage = readFileSync(
  new URL("../app/signup/page.tsx", import.meta.url),
  "utf8",
);

describe("zero-cost B2B MVP session states", () => {
  const now = new Date("2026-08-24T12:10:00.000Z");
  const expiresAt = new Date("2026-08-24T13:10:00.000Z");

  it("uses the requested configurable 30/120-second defaults", () => {
    expect(DEFAULT_TRACKING_STALE_AFTER_SECONDS).toBe(30);
    expect(DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS).toBe(120);
  });

  it("distinguishes live, delayed, offline, and last-update age", () => {
    expect(
      trackingSessionState({
        status: "ACTIVE",
        expiresAt,
        latestReceivedAt: new Date("2026-08-24T12:09:30.000Z"),
        now,
      }),
    ).toBe("LIVE");
    expect(
      trackingSessionState({
        status: "ACTIVE",
        expiresAt,
        latestReceivedAt: new Date("2026-08-24T12:09:29.000Z"),
        now,
      }),
    ).toBe("DELAYED");
    expect(
      trackingSessionState({
        status: "ACTIVE",
        expiresAt,
        latestReceivedAt: new Date("2026-08-24T12:07:59.000Z"),
        now,
      }),
    ).toBe("OFFLINE");
    expect(
      lastUpdatedSeconds(new Date("2026-08-24T12:09:29.500Z"), now),
    ).toBe(30);
  });

  it("exposes pending, consented, denied, ended, and expired states", () => {
    expect(trackingSessionState({ status: "CREATED", expiresAt, now })).toBe(
      "PENDING",
    );
    expect(trackingSessionState({ status: "CONSENTED", expiresAt, now })).toBe(
      "CONSENTED",
    );
    expect(
      trackingSessionState({ status: "PERMISSION_DENIED", expiresAt, now }),
    ).toBe("DENIED");
    expect(
      trackingSessionState({ status: "ENDED_BY_SENDER", expiresAt, now }),
    ).toBe("ENDED");
    expect(
      trackingSessionState({
        status: "ACTIVE",
        expiresAt: new Date("2026-08-24T12:09:59.000Z"),
        now,
      }),
    ).toBe("EXPIRED");
  });

  it("never accepts location updates for an ended session", () => {
    const mutation = activeTrackingDeliveryMutation(
      { _id: "request-id" },
      now,
    );
    expect(mutation.filter.status.$in).not.toContain("ENDED_BY_SENDER");
    expect(mutation.filter.status.$in).not.toContain("EXPIRED");
    expect(mutation.filter.status.$in).not.toContain("PERMISSION_DENIED");
  });
});

describe("B2B MVP trust-boundary contracts", () => {
  it("keeps workspace ownership checks fail-closed", () => {
    expect(
      canManageTrackingRequest(
        { id: "sender-a", companyId: "workspace-a", role: "COMPANY_ADMIN" },
        { companyId: "workspace-b", createdById: "sender-b" },
      ),
    ).toBe(false);
    expect(requestRoute).toContain("companyId: session.companyId");
    expect(requestRoute).toContain("requireVerifiedCompanySession(request)");
  });

  it("rejects invalid, replaced, expired, and ended bearer links", () => {
    expect(trackingRoute).toContain("LINK_NOT_FOUND");
    expect(trackingRoute).toContain("LINK_REPLACED");
    expect(trackingRoute).toContain("LINK_EXPIRED");
    expect(trackingRoute).toContain("LINK_CLOSED");
    expect(trackingRoute).toContain("hashTrackingAccessToken(token)");
  });

  it("keeps signup, login, and server-side validation wired", () => {
    expect(loginPage).toContain('<AuthForm');
    expect(loginPage).toContain('mode="login"');
    expect(signupPage).toContain('mode="signup"');
    expect(requestRoute).toContain("readJson(request, createRequestSchema)");
  });
});

describe("B2B MVP public presentation", () => {
  it("renders the exact value proposition, use cases, and pricing cards", () => {
    expect(home).toContain("Exact driver location.");
    expect(home).toContain("One link.");
    expect(home).toContain("Mobile Truck Repair");
    expect(home).toContain("Roadside Assistance");
    expect(home).toContain("Heavy-Duty Towing");
    expect(home).toContain("Fleet Dispatch");
    for (const value of [
      "$0",
      "$9/month",
      "$29/month",
      "$59/month",
      "$0.25/request",
      "Contact us",
    ]) {
      expect(home).toContain(value);
    }
  });

  it("hides unavailable OAuth providers instead of exposing setup copy", () => {
    expect(authForm).toContain("availableSocialProviders.length > 0");
    expect(authForm).not.toContain("Needs setup");
    expect(authForm).not.toContain("activates when provider");
  });

  it("keeps the public demo temporary, two-device, and permission based", () => {
    expect(demo).toContain('fetch("/api/demo/sessions"');
    expect(demo).toContain("Start Live Demo");
    expect(demo).toContain("Copy Coordinates");
    expect(demo).toContain("Copy Map Link");
    expect(demo).not.toContain("navigator.geolocation");
    expect(demoRecipient).toContain("navigator.geolocation.watchPosition");
    expect(demoRecipient).toContain("Share My Location");
    expect(demoRecipient).toContain("Decline");
    expect(demoRecipient).toContain("Stop Sharing");
  });
});
