import { describe, expect, it } from "vitest";
import {
  shouldDeliverTrackingReading,
  trackingDistanceMeters,
} from "../lib/tracking-adaptive";
import {
  TRACKING_RECIPIENT_ACTIONS,
  activeTrackingDeliveryMutation,
  classifyTrackingDeliveryFailure,
  recipientTrackingActionMutation,
} from "../lib/tracking-delivery";
import {
  canManageTrackingRequest,
  classifyTrackingAccessTokenHash,
  createTrackingAccessToken,
  senderActionAllowedStatuses,
  senderActionFields,
} from "../lib/tracking-lifecycle";
import {
  TRACKING_QUEUE_MAX_AGE_MS,
  TRACKING_QUEUE_MAX_EVENTS,
  pruneTrackingQueue,
  trackingQueueScope,
} from "../lib/tracking-queue";
import {
  LocationPing,
  TRACKING_REQUEST_STATUSES,
  TrackingRequest,
} from "../models/core";

describe("consent-safe tracking lifecycle", () => {
  it("does not expose a recipient action that completes the sender request", () => {
    expect(TRACKING_RECIPIENT_ACTIONS).toEqual([
      "START_SHARING",
      "GRANT_PERMISSION",
      "DENY_PERMISSION",
      "STOP_SHARING",
    ]);
    expect(TRACKING_RECIPIENT_ACTIONS).not.toContain("COMPLETE");

    const occurredAt = new Date("2026-07-29T12:00:00.000Z");
    const mutation = recipientTrackingActionMutation(
      { _id: "request-id", status: "ACTIVE" },
      "STOP_SHARING",
      occurredAt,
    );

    expect(mutation.update.$set).toMatchObject({
      status: "RECIPIENT_STOPPED",
      recipientStoppedAt: occurredAt,
      lastRecipientEvent: "RECIPIENT_STOPPED_SHARING",
    });
    expect(mutation.update.$set).not.toHaveProperty("endedAt");
    expect(mutation.update.$set).not.toHaveProperty("cancelledById");
  });

  it("persists consent and permission denial without closing the request", () => {
    const occurredAt = new Date("2026-08-24T12:00:00.000Z");
    const consented = recipientTrackingActionMutation(
      { _id: "request-id", status: "WAITING_FOR_PERMISSION" },
      "GRANT_PERMISSION",
      occurredAt,
    );
    expect(consented.update.$set).toMatchObject({
      status: "CONSENTED",
      consentedAt: occurredAt,
      lastRecipientEvent: "PERMISSION_GRANTED",
    });

    const denied = recipientTrackingActionMutation(
      { _id: "request-id", status: "WAITING_FOR_PERMISSION" },
      "DENY_PERMISSION",
      occurredAt,
    );
    expect(denied.update.$set).toMatchObject({
      status: "PERMISSION_DENIED",
      lastRecipientEvent: "PERMISSION_DENIED",
    });
    expect(denied.update.$set).not.toHaveProperty("endedAt");
  });

  it("allows a stopped recipient to restart without replacing the request", () => {
    const occurredAt = new Date("2026-07-29T12:05:00.000Z");
    const mutation = recipientTrackingActionMutation(
      { _id: "request-id", status: "RECIPIENT_STOPPED" },
      "START_SHARING",
      occurredAt,
    );

    expect(mutation.update.$set).toMatchObject({
      status: "WAITING_FOR_PERMISSION",
      lastRecipientEvent: "RECIPIENT_RESTARTED_SHARING",
      recipientSharingResumedAt: occurredAt,
    });
    expect(mutation.filter.status.$in).toContain("RECIPIENT_STOPPED");
  });

  it("stores the latest accepted coordinate snapshot atomically", () => {
    const receivedAt = new Date("2026-07-29T12:00:10.000Z");
    const capturedAt = new Date("2026-07-29T12:00:09.000Z");
    const mutation = activeTrackingDeliveryMutation(
      {
        _id: "request-id",
        consentedAt: null,
        firstLocationAt: null,
      },
      receivedAt,
      {
        latitude: 40.712776,
        longitude: -74.005974,
        accuracy: 8,
        altitude: 12,
        heading: 180,
        speed: 14,
        capturedAt,
        source: "BROWSER_GEOLOCATION",
        clientEventId: "1a4cb31d-9e29-49c1-9e0a-fd682cec7377",
        queuedOffline: true,
      },
    );

    const setStage = mutation.update[0].$set;
    expect(setStage.latestLocation).toMatchObject({
      $cond: [
        expect.any(Object),
        {
          latitude: 40.712776,
          longitude: -74.005974,
          accuracy: 8,
          altitude: 12,
          heading: 180,
          speed: 14,
          capturedAt,
          receivedAt,
          source: "BROWSER_GEOLOCATION",
          clientEventId: "1a4cb31d-9e29-49c1-9e0a-fd682cec7377",
          queuedOffline: true,
        },
        "$latestLocation",
      ],
    });
    expect(setStage).toMatchObject({
      pingCount: { $add: [{ $ifNull: ["$pingCount", 0] }, 1] },
      locationCount: { $add: [{ $ifNull: ["$locationCount", 0] }, 1] },
    });
  });

  it("adds lifecycle statuses and database idempotency indexes", () => {
    expect(TRACKING_REQUEST_STATUSES).toEqual(
      expect.arrayContaining([
        "WAITING_FOR_PERMISSION",
        "CONSENTED",
        "PERMISSION_DENIED",
        "RECIPIENT_STOPPED",
        "ENDED_BY_SENDER",
        "LINK_REPLACED",
        "ARCHIVED",
      ]),
    );
    expect(TrackingRequest.schema.path("latestLocation")).toBeDefined();
    expect(
      TrackingRequest.schema.path("replacedAccessTokenHashes"),
    ).toBeDefined();
    expect(TrackingRequest.schema.path("accessTokenHash")?.options.select).toBe(
      false,
    );
    expect(
      TrackingRequest.schema.path("replacedAccessTokenHashes")?.options.select,
    ).toBe(false);
    expect(
      TrackingRequest.schema.indexes().some(
        ([fields, options]) =>
          fields.replacedAccessTokenHashes === 1 &&
          options.name === "replaced_tracking_access_tokens",
      ),
    ).toBe(true);
    expect(
      LocationPing.schema.indexes().some(
        ([fields, options]) =>
          fields.trackingRequestId === 1 &&
          fields.clientEventId === 1 &&
          options.unique === true &&
          options.name === "unique_tracking_client_event",
      ),
    ).toBe(true);
    expect(
      TrackingRequest.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          fields.status === 1 &&
          fields.lastLocationAt === 1 &&
          options.name === "company_tracking_freshness",
      ),
    ).toBe(true);
  });

  it("authorizes only the sender or a company administrator in the same tenant", () => {
    const request = { companyId: "company-1", createdById: "sender-1" };
    expect(
      canManageTrackingRequest(
        {
          id: "sender-1",
          companyId: "company-1",
          role: "DISPATCH",
        },
        request,
      ),
    ).toBe(true);
    expect(
      canManageTrackingRequest(
        {
          id: "admin-1",
          companyId: "company-1",
          role: "COMPANY_ADMIN",
        },
        request,
      ),
    ).toBe(true);
    expect(
      canManageTrackingRequest(
        {
          id: "dispatcher-2",
          companyId: "company-1",
          role: "DISPATCH",
        },
        request,
      ),
    ).toBe(false);
    expect(
      canManageTrackingRequest(
        {
          id: "admin-2",
          companyId: "company-2",
          role: "COMPANY_ADMIN",
        },
        request,
      ),
    ).toBe(false);
  });

  it("ends and archives requests only through sender lifecycle transitions", () => {
    const occurredAt = new Date("2026-07-29T13:00:00.000Z");
    expect(senderActionAllowedStatuses("END")).toContain("RECIPIENT_STOPPED");
    expect(senderActionAllowedStatuses("END")).toContain("LINK_REPLACED");
    expect(senderActionFields("END", "sender-1", occurredAt)).toEqual({
      status: "ENDED_BY_SENDER",
      endedAt: occurredAt,
      endedById: "sender-1",
    });
    expect(senderActionAllowedStatuses("ARCHIVE")).toEqual([
      "ENDED_BY_SENDER",
      "COMPLETED",
      "CANCELLED",
      "EXPIRED",
    ]);
    expect(senderActionFields("ARCHIVE", "admin-1", occurredAt)).toEqual({
      status: "ARCHIVED",
      archivedAt: occurredAt,
      archivedById: "admin-1",
    });
  });

  it("rotates opaque tokens without storing or accepting the raw value", () => {
    const first = createTrackingAccessToken();
    const replacement = createTrackingAccessToken();

    expect(first.token).not.toBe(first.hash);
    expect(first.hash).toHaveLength(64);
    expect(replacement.hash).not.toBe(first.hash);
    const record = {
      accessTokenHash: replacement.hash,
      replacedAccessTokenHashes: [first.hash],
    };
    expect(classifyTrackingAccessTokenHash(record, replacement.hash)).toBe(
      "ACTIVE",
    );
    expect(classifyTrackingAccessTokenHash(record, first.hash)).toBe(
      "REPLACED",
    );
    expect(
      classifyTrackingAccessTokenHash(record, "0".repeat(64)),
    ).toBe("NO_MATCH");
  });
});

describe("adaptive tracking delivery", () => {
  const base = {
    latitude: 40.712776,
    longitude: -74.005974,
    accuracy: 20,
    speed: 0,
    capturedAt: 1_000_000,
  };

  it("delivers the first accurate reading but not an unusably coarse one", () => {
    expect(
      shouldDeliverTrackingReading({ current: base, lastDelivered: null }),
    ).toBe(true);
    expect(
      shouldDeliverTrackingReading({
        current: { ...base, accuracy: 2_500 },
        lastDelivered: null,
      }),
    ).toBe(false);
  });

  it("uses elapsed time and distance for moving updates", () => {
    const moved = {
      ...base,
      latitude: base.latitude + 0.0002,
      speed: 3,
      capturedAt: base.capturedAt + 15_000,
    };
    expect(trackingDistanceMeters(base, moved)).toBeGreaterThan(20);
    expect(
      shouldDeliverTrackingReading({
        current: { ...moved, capturedAt: base.capturedAt + 10_000 },
        lastDelivered: base,
      }),
    ).toBe(false);
    expect(
      shouldDeliverTrackingReading({ current: moved, lastDelivered: base }),
    ).toBe(true);
  });

  it("sends stationary, improved-accuracy, and reconnect readings correctly", () => {
    expect(
      shouldDeliverTrackingReading({
        current: { ...base, capturedAt: base.capturedAt + 45_000 },
        lastDelivered: base,
      }),
    ).toBe(true);
    expect(
      shouldDeliverTrackingReading({
        current: {
          ...base,
          accuracy: 5,
          capturedAt: base.capturedAt + 1_000,
        },
        lastDelivered: { ...base, accuracy: 40 },
      }),
    ).toBe(true);
    expect(
      shouldDeliverTrackingReading({
        current: { ...base, capturedAt: base.capturedAt + 1_000 },
        lastDelivered: base,
        reconnected: true,
      }),
    ).toBe(true);
  });
});

describe("offline delivery policy", () => {
  it("isolates queued coordinates by regenerated token version", () => {
    expect(trackingQueueScope("request-123", 1)).toBe(
      "request-123:v1",
    );
    expect(trackingQueueScope("request-123", 2)).toBe(
      "request-123:v2",
    );
    expect(() => trackingQueueScope("request-123", 0)).toThrow();
  });

  it("queues only network, timeout, rate-limit, and temporary server failures", () => {
    expect(classifyTrackingDeliveryFailure()).toBe("RETRY");
    expect(classifyTrackingDeliveryFailure(408)).toBe("RETRY");
    expect(classifyTrackingDeliveryFailure(429)).toBe("RETRY");
    expect(classifyTrackingDeliveryFailure(503)).toBe("RETRY");
    expect(classifyTrackingDeliveryFailure(422, "VALIDATION_ERROR")).toBe(
      "DISCARD",
    );
    expect(classifyTrackingDeliveryFailure(410, "LINK_EXPIRED")).toBe(
      "TERMINAL",
    );
    expect(classifyTrackingDeliveryFailure(403)).toBe("TERMINAL");
  });

  it("expires, deduplicates, orders, and bounds IndexedDB queue records", () => {
    const now = 2_000_000_000;
    const fresh = Array.from(
      { length: TRACKING_QUEUE_MAX_EVENTS + 5 },
      (_, index) => ({
        clientEventId: `event-${index}`,
        queuedAt: now - 1_000 + index,
        payload: {
          clientEventId: `event-${index}`,
          capturedAt: now - 1_000 + index,
        },
      }),
    );
    const result = pruneTrackingQueue(
      [
        {
          clientEventId: "expired",
          queuedAt: now - TRACKING_QUEUE_MAX_AGE_MS - 1,
          payload: {
            clientEventId: "expired",
            capturedAt: now - TRACKING_QUEUE_MAX_AGE_MS - 1,
          },
        },
        ...fresh,
        {
          clientEventId: "event-104",
          queuedAt: now + 1,
          payload: {
            clientEventId: "event-104",
            capturedAt: now,
          },
        },
      ],
      now,
    );

    expect(result).toHaveLength(TRACKING_QUEUE_MAX_EVENTS);
    expect(result.some((event) => event.clientEventId === "expired")).toBe(
      false,
    );
    expect(
      result.filter((event) => event.clientEventId === "event-104"),
    ).toHaveLength(1);
    expect(result.at(-1)?.clientEventId).toBe("event-104");
  });
});
