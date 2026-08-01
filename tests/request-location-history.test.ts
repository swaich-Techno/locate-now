import { readFileSync } from "node:fs";
import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  buildLocationHistoryFilter,
  decodeLocationHistoryCursor,
  encodeLocationHistoryCursor,
  LOCATION_HISTORY_DEFAULT_LIMIT,
  LOCATION_HISTORY_MAX_LIMIT,
  paginateLocationHistoryRows,
  parseLocationHistoryQuery,
  serializeLocationHistoryItem,
  serializeRequestLocationContext,
} from "../lib/request-location-history";

const routeSource = readFileSync(
  new URL(
    "../app/api/requests/[id]/locations/route.ts",
    import.meta.url,
  ),
  "utf8",
);
const pageSource = readFileSync(
  new URL("../app/dashboard/requests/[id]/page.tsx", import.meta.url),
  "utf8",
);
const clientSource = readFileSync(
  new URL(
    "../app/dashboard/requests/[id]/request-location-detail.tsx",
    import.meta.url,
  ),
  "utf8",
);

describe("request location history query contracts", () => {
  it("defaults to a bounded page and rejects oversized pages", () => {
    expect(parseLocationHistoryQuery(new URLSearchParams()).limit).toBe(
      LOCATION_HISTORY_DEFAULT_LIMIT,
    );
    expect(
      parseLocationHistoryQuery(
        new URLSearchParams({ limit: String(LOCATION_HISTORY_MAX_LIMIT) }),
      ).limit,
    ).toBe(LOCATION_HISTORY_MAX_LIMIT);
    expect(() =>
      parseLocationHistoryQuery(
        new URLSearchParams({
          limit: String(LOCATION_HISTORY_MAX_LIMIT + 1),
        }),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "INVALID_LOCATION_QUERY",
        status: 422,
      }),
    );
  });

  it("validates date order and retains optional boundaries", () => {
    const from = "2026-07-01T00:00:00.000Z";
    const to = "2026-07-02T00:00:00.000Z";
    const query = parseLocationHistoryQuery(
      new URLSearchParams({ from, to }),
    );
    expect(query.from?.toISOString()).toBe(from);
    expect(query.to?.toISOString()).toBe(to);

    expect(() =>
      parseLocationHistoryQuery(
        new URLSearchParams({ from: to, to: from }),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "INVALID_LOCATION_QUERY",
        status: 422,
      }),
    );
  });

  it("builds an exact tenant and request filter with a stable cursor", () => {
    const companyId = new Types.ObjectId();
    const requestId = new Types.ObjectId();
    const pingId = new Types.ObjectId();
    const capturedAt = new Date("2026-07-01T12:30:00.000Z");
    const cursor = encodeLocationHistoryCursor({
      capturedAt,
      id: pingId,
    });
    const query = parseLocationHistoryQuery(
      new URLSearchParams({ cursor }),
    );
    const filter = buildLocationHistoryFilter({
      companyId,
      requestId,
      query,
    });

    expect(filter).toMatchObject({
      companyId,
      trackingRequestId: requestId,
      $and: [
        {
          $or: [
            { capturedAt: { $lt: capturedAt } },
            {
              capturedAt,
              _id: { $lt: pingId },
            },
          ],
        },
      ],
    });
    expect(decodeLocationHistoryCursor(cursor)).toEqual({
      capturedAt,
      id: pingId,
    });
  });
});

describe("request location history serialization contracts", () => {
  it("serializes only the approved location fields", () => {
    const serialized = serializeLocationHistoryItem({
      _id: new Types.ObjectId(),
      latitude: 43.6532,
      longitude: -79.3832,
      accuracy: 8.4,
      altitude: 75,
      heading: 140,
      speed: 7,
      capturedAt: new Date("2026-07-01T12:30:00.000Z"),
      receivedAt: new Date("2026-07-01T12:30:04.000Z"),
      source: "BROWSER_GEOLOCATION",
      queuedOffline: true,
      deviceId: "private-device-id",
      clientEventId: "private-event-id",
      sequence: 8,
      expiresAt: new Date("2026-08-01T00:00:00.000Z"),
      companyId: new Types.ObjectId(),
      trackingRequestId: new Types.ObjectId(),
    } as Parameters<typeof serializeLocationHistoryItem>[0] & {
      deviceId: string;
      clientEventId: string;
      sequence: number;
      expiresAt: Date;
      companyId: Types.ObjectId;
      trackingRequestId: Types.ObjectId;
    });

    expect(Object.keys(serialized).sort()).toEqual(
      [
        "accuracy",
        "altitude",
        "capturedAt",
        "heading",
        "id",
        "latitude",
        "longitude",
        "queuedOffline",
        "receivedAt",
        "source",
        "speed",
      ].sort(),
    );
    expect(JSON.stringify(serialized)).not.toContain("private-device-id");
    expect(JSON.stringify(serialized)).not.toContain("private-event-id");
  });

  it("redacts ownership, token, and internal note fields from request context", () => {
    const requestId = new Types.ObjectId();
    const serialized = serializeRequestLocationContext({
      _id: requestId,
      publicId: "req_public_123",
      title: "Repair arrival",
      driverName: "A. Driver",
      driverPhone: "+1 555 0100",
      vehicleLabel: "Truck 28",
      jobNumber: "WO-28",
      reasonForLocation: "Coordinate roadside repair",
      requesterName: "Dispatch",
      requesterDepartment: "Operations",
      supportPhone: "+1 555 0199",
      status: "ACTIVE",
      startsAt: new Date("2026-07-01T12:00:00.000Z"),
      expiresAt: new Date("2026-07-02T12:00:00.000Z"),
      consentedAt: new Date("2026-07-01T12:05:00.000Z"),
      firstLocationAt: new Date("2026-07-01T12:06:00.000Z"),
      lastLocationAt: new Date("2026-07-01T12:30:00.000Z"),
      endedAt: null,
      locationCount: 12,
      pingCount: 12,
      createdAt: new Date("2026-07-01T12:00:00.000Z"),
      latestLocation: null,
      companyId: new Types.ObjectId(),
      createdById: new Types.ObjectId(),
      accessTokenHash: "secret-hash",
      notes: "internal note",
    } as Parameters<typeof serializeRequestLocationContext>[0] & {
      companyId: Types.ObjectId;
      createdById: Types.ObjectId;
      accessTokenHash: string;
      notes: string;
    });

    expect(serialized.id).toBe(String(requestId));
    expect(serialized.locationCount).toBe(12);
    expect(JSON.stringify(serialized)).not.toContain("secret-hash");
    expect(JSON.stringify(serialized)).not.toContain("internal note");
    expect(serialized).not.toHaveProperty("companyId");
    expect(serialized).not.toHaveProperty("createdById");
  });
});

describe("request location history pagination and authorization contracts", () => {
  it("returns one bounded page and a cursor anchored to the last returned row", () => {
    const rows = [
      {
        _id: new Types.ObjectId(),
        capturedAt: new Date("2026-07-01T12:03:00.000Z"),
      },
      {
        _id: new Types.ObjectId(),
        capturedAt: new Date("2026-07-01T12:02:00.000Z"),
      },
      {
        _id: new Types.ObjectId(),
        capturedAt: new Date("2026-07-01T12:01:00.000Z"),
      },
    ];
    const page = paginateLocationHistoryRows(rows, 2);

    expect(page.rows).toEqual(rows.slice(0, 2));
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBeTruthy();
    expect(decodeLocationHistoryCursor(page.nextCursor!)).toEqual({
      capturedAt: rows[1].capturedAt,
      id: rows[1]._id,
    });
  });

  it("ends pagination without manufacturing another cursor", () => {
    const rows = [
      {
        _id: new Types.ObjectId(),
        capturedAt: new Date("2026-07-01T12:03:00.000Z"),
      },
    ];
    expect(paginateLocationHistoryRows(rows, 25)).toEqual({
      rows,
      hasMore: false,
      nextCursor: null,
    });
  });

  it("requires verified tenant auth and lifecycle-equivalent ownership checks", () => {
    expect(routeSource).toContain("requireVerifiedCompanySession(request)");
    expect(routeSource).toContain("companyId: session.companyId");
    expect(routeSource).toContain("canManageTrackingRequest");
    expect(routeSource).toContain('featureKey: "ROUTE_TRAIL"');
    expect(routeSource).toContain("canUseFeature");
    expect(routeSource).toContain("assertRateLimit");
    expect(routeSource).toContain("LocationPing.find(filter)");
    expect(routeSource).toContain(".sort({ capturedAt: -1, _id: -1 })");
    expect(routeSource).not.toContain("LocationPing.aggregate");

    expect(pageSource).toContain("canManageTrackingRequest");
    expect(pageSource).toContain("companyId");
  });

  it("does not read or render tracking tokens or private ping identifiers", () => {
    const combinedSource = `${routeSource}\n${pageSource}\n${clientSource}`;
    expect(combinedSource).not.toContain("accessToken");
    expect(combinedSource).not.toContain("deviceId");
    expect(combinedSource).not.toContain("clientEventId");
    expect(combinedSource).not.toContain("expiresAt: {");
  });
});
