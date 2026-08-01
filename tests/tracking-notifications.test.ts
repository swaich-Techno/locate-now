import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRACKING_NOTIFICATION_PREFERENCES,
  SUSPICIOUS_JUMP_DEDUPE_WINDOW_MS,
  SUSPICIOUS_JUMP_MAX_ACCURACY_METERS,
  assessSuspiciousLocationJump,
  greatCircleDistanceMeters,
  trackingNotificationCopy,
  trackingNotificationDedupeKey,
  trackingNotificationPreferences,
  suspiciousJumpOccurrenceKey,
} from "../lib/tracking-notifications";
import {
  Notification,
  NotificationPreference,
  TRACKING_NOTIFICATION_EVENTS,
} from "../models/core";

describe("sender tracking notifications", () => {
  it("supports the complete event set with safe defaults enabled", () => {
    expect(TRACKING_NOTIFICATION_EVENTS).toEqual([
      "LINK_OPENED",
      "PERMISSION_GRANTED",
      "FIRST_LOCATION",
      "LOCATION_STALE",
      "RECIPIENT_STOPPED",
      "RECIPIENT_OFFLINE",
      "EXPIRING_SOON",
      "EXPIRED",
      "LINK_REGENERATED",
      "SUSPICIOUS_JUMP",
    ]);
    expect(DEFAULT_TRACKING_NOTIFICATION_PREFERENCES).toEqual(
      Object.fromEntries(
        TRACKING_NOTIFICATION_EVENTS.map((event) => [event, true]),
      ),
    );
  });

  it("treats missing preferences as on and preserves explicit opt-outs", () => {
    const preferences = trackingNotificationPreferences({
      LOCATION_STALE: false,
      EXPIRED: false,
    });
    expect(preferences.LOCATION_STALE).toBe(false);
    expect(preferences.EXPIRED).toBe(false);
    expect(preferences.LINK_OPENED).toBe(true);
    expect(preferences.SUSPICIOUS_JUMP).toBe(true);
  });

  it("uses an accuracy-adjusted conservative jump policy", () => {
    const previous = {
      latitude: 34.0522,
      longitude: -118.2437,
      accuracy: 15,
      capturedAt: new Date("2026-07-29T12:00:00.000Z"),
    };
    const jump = assessSuspiciousLocationJump(previous, {
      latitude: 36.1699,
      longitude: -115.1398,
      accuracy: 15,
      capturedAt: new Date("2026-07-29T12:10:00.000Z"),
    });
    expect(jump.suspicious).toBe(true);
    expect(jump.reason).toBe("SUSPICIOUS");
    expect(jump.adjustedDistanceMeters).toBeGreaterThan(300_000);

    const plausible = assessSuspiciousLocationJump(previous, {
      latitude: 34.1522,
      longitude: -118.1437,
      accuracy: 15,
      capturedAt: new Date("2026-07-29T12:30:00.000Z"),
    });
    expect(plausible.suspicious).toBe(false);
    expect(plausible.reason).toBe("PLAUSIBLE_SPEED");
  });

  it("does not alert on imprecise or out-of-order readings", () => {
    const previous = {
      latitude: 34.0522,
      longitude: -118.2437,
      accuracy: 10,
      capturedAt: new Date("2026-07-29T12:00:00.000Z"),
    };
    expect(
      assessSuspiciousLocationJump(previous, {
        latitude: 40.7128,
        longitude: -74.006,
        accuracy: SUSPICIOUS_JUMP_MAX_ACCURACY_METERS + 1,
        capturedAt: new Date("2026-07-29T12:01:00.000Z"),
      }).reason,
    ).toBe("LOW_ACCURACY");
    expect(
      assessSuspiciousLocationJump(previous, {
        latitude: 40.7128,
        longitude: -74.006,
        accuracy: 10,
        capturedAt: new Date("2026-07-29T11:59:59.000Z"),
      }).reason,
    ).toBe("INSUFFICIENT_TIME");
  });

  it("computes distance without exposing raw location in notification copy", () => {
    expect(
      greatCircleDistanceMeters(
        { latitude: 43.6532, longitude: -79.3832 },
        { latitude: 43.6532, longitude: -79.3832 },
      ),
    ).toBe(0);
    const copy = trackingNotificationCopy(
      "SUSPICIOUS_JUMP",
      "Repair dispatch #184",
    );
    expect(copy.message).toContain("GPS readings can jump");
    expect(copy.message).not.toMatch(/latitude|longitude|phone/i);
  });

  it("creates stable opaque event dedupe keys", () => {
    const input = {
      companyId: "66aa11111111111111111111",
      trackingRequestId: "66bb22222222222222222222",
      event: "FIRST_LOCATION" as const,
      occurrenceKey: "recipient-event-id-that-must-stay-private",
    };
    const first = trackingNotificationDedupeKey(input);
    expect(trackingNotificationDedupeKey(input)).toBe(first);
    expect(first).not.toContain(input.occurrenceKey);
    expect(
      trackingNotificationDedupeKey({
        ...input,
        event: "PERMISSION_GRANTED",
      }),
    ).not.toBe(first);
  });

  it("coalesces suspicious jumps into a bounded anti-spam window", () => {
    const first = new Date("2026-07-29T12:00:00.000Z");
    const sameWindow = new Date(
      first.getTime() + SUSPICIOUS_JUMP_DEDUPE_WINDOW_MS - 1,
    );
    const nextWindow = new Date(
      first.getTime() + SUSPICIOUS_JUMP_DEDUPE_WINDOW_MS,
    );
    expect(suspiciousJumpOccurrenceKey(first)).toBe(
      suspiciousJumpOccurrenceKey(sameWindow),
    );
    expect(suspiciousJumpOccurrenceKey(nextWindow)).not.toBe(
      suspiciousJumpOccurrenceKey(first),
    );
  });

  it("enforces idempotency and tenant lookup indexes", () => {
    const notificationIndexes = Notification.schema.indexes();
    expect(notificationIndexes).toEqual(
      expect.arrayContaining([
        expect.arrayContaining([
          { companyId: 1, userId: 1, dedupeKey: 1 },
          expect.objectContaining({
            unique: true,
            name: "unique_user_notification_event",
          }),
        ]),
      ]),
    );
    expect(NotificationPreference.schema.indexes()).toEqual(
      expect.arrayContaining([
        expect.arrayContaining([
          { companyId: 1, userId: 1 },
          expect.objectContaining({
            unique: true,
            name: "unique_user_notification_preferences",
          }),
        ]),
      ]),
    );
  });

  it("keeps notification reads scoped to both user and tenant", () => {
    const listRoute = readFileSync(
      new URL("../app/api/notifications/route.ts", import.meta.url),
      "utf8",
    );
    const readRoute = readFileSync(
      new URL(
        "../app/api/notifications/[id]/read/route.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(listRoute).toContain("companyId: session.companyId");
    expect(listRoute).toContain("userId: session.id");
    expect(listRoute).not.toContain("metadata:");
    expect(readRoute).toContain("companyId: session.companyId");
    expect(readRoute).toContain("userId: session.id");
    expect(readRoute).toContain("assertSameOrigin(request)");
  });

  it("emits transition notifications inside existing route transactions", () => {
    const trackRoute = readFileSync(
      new URL("../app/api/track/[token]/route.ts", import.meta.url),
      "utf8",
    );
    const regenerateRoute = readFileSync(
      new URL(
        "../app/api/requests/[id]/regenerate/route.ts",
        import.meta.url,
      ),
      "utf8",
    );
    for (const event of [
      "LINK_OPENED",
      "PERMISSION_GRANTED",
      "FIRST_LOCATION",
      "RECIPIENT_STOPPED",
      "SUSPICIOUS_JUMP",
    ]) {
      expect(trackRoute).toContain(`event: "${event}"`);
    }
    expect(trackRoute).toContain("session: transaction");
    expect(trackRoute).toContain('completionMode: z.literal("ONE_TIME")');
    expect(trackRoute).toContain(
      'lastRecipientEvent: "RECIPIENT_SHARED_LOCATION_ONCE"',
    );
    expect(trackRoute).toContain(
      'action: "RECIPIENT_SHARED_LOCATION_ONCE"',
    );
    expect(regenerateRoute).toContain('event: "LINK_REGENERATED"');
    expect(regenerateRoute).toContain("session: transaction");
  });

  it("renders real dashboard states and a settings-only in-app channel", () => {
    const center = readFileSync(
      new URL("../components/notification-center.tsx", import.meta.url),
      "utf8",
    );
    const preferences = readFileSync(
      new URL(
        "../components/notification-preferences.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    expect(center).toContain('role="dialog"');
    expect(center).toContain("Loading notifications");
    expect(center).toContain("No notifications yet");
    expect(center).toContain("Mark all read");
    expect(center).toContain("Try again");
    expect(preferences).toContain("In-app notifications");
    expect(preferences).not.toMatch(/type=.?(email|sms|whatsapp|webhook)/i);
  });
});
