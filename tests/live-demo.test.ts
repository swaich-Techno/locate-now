import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_MAX_LOCATION_UPDATES,
  DEMO_SESSION_DURATION_MS,
  createDemoAccessToken,
  demoLocationSchema,
  demoRecipientActionAllowed,
  demoSenderEndAllowed,
  demoSessionExpiresAt,
  demoSessionIsExpired,
  hashDemoAccessToken,
  isDemoAccessToken,
} from "../lib/demo-session";
import { DemoSession } from "../models/demo-session";

const createRoute = readFileSync(
  join(process.cwd(), "app/api/demo/sessions/route.ts"),
  "utf8",
);
const recipientRoute = readFileSync(
  join(process.cwd(), "app/api/demo/recipient/[token]/route.ts"),
  "utf8",
);
const senderRoute = readFileSync(
  join(process.cwd(), "app/api/demo/sender/[token]/route.ts"),
  "utf8",
);
const senderClient = readFileSync(
  join(process.cwd(), "app/demo/demo-client.tsx"),
  "utf8",
);
const recipientClient = readFileSync(
  join(process.cwd(), "app/demo/share/[token]/recipient-client.tsx"),
  "utf8",
);

describe("two-device live demo", () => {
  it("creates independent high-entropy sender and recipient tokens for 15 minutes", () => {
    const senderToken = createDemoAccessToken();
    const recipientToken = createDemoAccessToken();
    const now = new Date("2026-08-26T12:00:00.000Z");

    expect(senderToken).not.toBe(recipientToken);
    expect(isDemoAccessToken(senderToken)).toBe(true);
    expect(senderToken).toHaveLength(43);
    expect(hashDemoAccessToken(senderToken)).not.toContain(senderToken);
    expect(DEMO_SESSION_DURATION_MS).toBe(15 * 60 * 1_000);
    expect(demoSessionExpiresAt(now).toISOString()).toBe(
      "2026-08-26T12:15:00.000Z",
    );
    expect(createRoute).toContain("for (let attempt = 0; attempt < 3");
  });

  it("marks a valid recipient link opened without exposing coordinates", () => {
    expect(recipientRoute).toContain('status: "OPENED"');
    expect(recipientRoute).toContain("throwForUnavailableDemoRecipient");
    expect(recipientRoute).toContain("temporaryNotice");
    expect(recipientRoute).not.toContain("location: session.latestLocation");
  });

  it("records an explicit decline and makes it terminal", () => {
    expect(demoRecipientActionAllowed("OPENED", "DECLINE")).toBe(true);
    expect(demoRecipientActionAllowed("LOCATION_RECEIVED", "DECLINE")).toBe(
      false,
    );
    expect(recipientRoute).toContain('DECLINE: "DECLINED"');
    expect(recipientClient).toContain('sendAction("DECLINE")');
  });

  it("requests consent before invoking browser geolocation", () => {
    const startSharing = recipientClient.slice(
      recipientClient.indexOf("async function startSharing()"),
      recipientClient.indexOf("async function declineSharing()"),
    );
    expect(startSharing.indexOf('sendAction("REQUEST_CONSENT")')).toBeLessThan(
      startSharing.indexOf("navigator.geolocation.watchPosition"),
    );
    expect(recipientClient).toContain("Share My Location");
  });

  it("calculates and validates location values on the server boundary", () => {
    expect(
      demoLocationSchema.safeParse({
        deviceId: "dc6d5c61-498e-4ac3-a3d0-f4bb46018923",
        clientEventId: "b136db2d-cae9-4dad-ac48-6bd9011b6d0c",
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 8,
        capturedAt: Date.now(),
      }).success,
    ).toBe(true);
    expect(
      demoLocationSchema.safeParse({
        deviceId: "dc6d5c61-498e-4ac3-a3d0-f4bb46018923",
        clientEventId: "b136db2d-cae9-4dad-ac48-6bd9011b6d0c",
        latitude: 91,
        longitude: -181,
        accuracy: -1,
        capturedAt: Date.now(),
      }).success,
    ).toBe(false);
    expect(recipientRoute).toContain('status: "LOCATION_RECEIVED"');
    expect(recipientRoute).toContain('"latestLocation.clientEventId"');
  });

  it("returns the latest coordinates and freshness only to the sender token", () => {
    expect(senderRoute).toContain('resolveDemoSession(token, "sender")');
    expect(senderClient).toContain("location.latitude.toFixed(6)");
    expect(senderClient).toContain("location.longitude.toFixed(6)");
    expect(senderClient).toContain("location.secondsSinceUpdate");
  });

  it("expires sessions and purges the latest location", () => {
    expect(
      demoSessionIsExpired(
        new Date("2026-08-26T12:15:00.000Z"),
        new Date("2026-08-26T12:15:00.000Z"),
      ),
    ).toBe(true);
    expect(
      DemoSession.schema.indexes().some(
        ([fields, options]) =>
          fields.expiresAt === 1 && options.expireAfterSeconds === 0,
      ),
    ).toBe(true);
    expect(senderRoute).toContain("latestLocation: null");
  });

  it("stops recipient sharing and clears the temporary coordinates", () => {
    expect(demoRecipientActionAllowed("LOCATION_RECEIVED", "STOP")).toBe(true);
    expect(demoRecipientActionAllowed("STOPPED", "STOP")).toBe(false);
    expect(recipientRoute).toContain('STOP: "STOPPED"');
    expect(recipientRoute).toContain("latestLocation: null");
    expect(recipientClient).toContain("Stop Sharing");
  });

  it("lets the sender end only an open demo and clears coordinates", () => {
    expect(demoSenderEndAllowed("CREATED")).toBe(true);
    expect(demoSenderEndAllowed("LOCATION_RECEIVED")).toBe(true);
    expect(demoSenderEndAllowed("STOPPED")).toBe(false);
    expect(senderRoute).toContain('status: "ENDED"');
    expect(senderRoute).toContain("latestLocation: null");
  });

  it("rejects malformed or predictable-looking access tokens", () => {
    expect(isDemoAccessToken("short-token")).toBe(false);
    expect(isDemoAccessToken("a".repeat(42))).toBe(false);
    expect(isDemoAccessToken("a".repeat(44))).toBe(false);
    expect(recipientRoute).toContain("resolveDemoSession");
  });

  it("prevents terminal token reuse and binds mutations to one recipient device", () => {
    for (const status of ["DECLINED", "STOPPED", "ENDED", "EXPIRED"] as const) {
      expect(demoRecipientActionAllowed(status, "REQUEST_CONSENT")).toBe(false);
      expect(demoSenderEndAllowed(status)).toBe(false);
    }
    expect(recipientRoute).toContain("recipientDeviceIdHash: deviceHash");
    expect(recipientRoute).toContain("DEMO_RECIPIENT_MISMATCH");
  });

  it("rate-limits creation, polling, actions, and coordinate updates", () => {
    expect(DEMO_MAX_LOCATION_UPDATES).toBe(900);
    expect(createRoute).toContain("assertDurableAuthRateLimit");
    expect(createRoute).toContain("demo-create");
    expect(senderRoute).toContain("assertRateLimit");
    expect(recipientRoute).toContain("assertRateLimit");
    expect(recipientRoute).toContain("DEMO_MAX_LOCATION_UPDATES");
  });

  it("renders direct map and copyable location links without a new dependency", () => {
    expect(senderClient).toContain("https://www.google.com/maps?q=");
    expect(senderClient).toContain("Copy Coordinates");
    expect(senderClient).toContain("Copy Map Link");
    expect(recipientClient).toContain("Copy Map Link");
  });
});
