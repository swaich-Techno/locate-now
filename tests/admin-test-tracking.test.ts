import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_TEST_TRACKING_EXPIRY_MINUTES,
  adminTestTrackingExpiresAt,
  adminTestTrackingExpirySchema,
  adminTestTrackingPatchSchema,
  adminTestTrackingPostSchema,
  hashAdminTestTrackingToken,
  resolveAdminTestTrackingOrigin,
} from "../lib/admin-test-tracking";
import { activeTrackingDeliveryMutation } from "../lib/tracking-delivery";
import { Company, TrackingRequest } from "../models/core";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("super-admin test tracking contracts", () => {
  it("accepts only the four short-lived expiry options and defaults to one hour", () => {
    expect(ADMIN_TEST_TRACKING_EXPIRY_MINUTES).toEqual([
      15,
      60,
      240,
      1_440,
    ]);
    expect(
      adminTestTrackingPostSchema.parse({ driverName: "  Test Driver  " }),
    ).toEqual({
      driverName: "Test Driver",
      expiresInMinutes: 60,
    });
    expect(adminTestTrackingExpirySchema.safeParse(30).success).toBe(false);
    expect(adminTestTrackingExpirySchema.safeParse(1_441).success).toBe(false);
  });

  it("rejects unknown POST fields and invalid PATCH actions or IDs", () => {
    expect(
      adminTestTrackingPostSchema.safeParse({
        driverName: "Test Driver",
        expiresInMinutes: 15,
        companyId: "507f1f77bcf86cd799439011",
      }).success,
    ).toBe(false);
    expect(
      adminTestTrackingPatchSchema.safeParse({
        id: "507f1f77bcf86cd799439011",
        action: "COMPLETE",
      }).success,
    ).toBe(true);
    expect(
      adminTestTrackingPatchSchema.safeParse({
        id: "not-an-object-id",
        action: "COMPLETE",
      }).success,
    ).toBe(false);
    expect(
      adminTestTrackingPatchSchema.safeParse({
        id: "507f1f77bcf86cd799439011",
        action: "CANCEL",
      }).success,
    ).toBe(false);
  });

  it("hashes the bearer token deterministically without retaining it", () => {
    expect(hashAdminTestTrackingToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(hashAdminTestTrackingToken("abc")).not.toContain("abc");
  });

  it("derives expiry from an explicit start time", () => {
    const startsAt = new Date("2026-07-27T12:00:00.000Z");
    expect(adminTestTrackingExpiresAt(15, startsAt).toISOString()).toBe(
      "2026-07-27T12:15:00.000Z",
    );
    expect(adminTestTrackingExpiresAt(1_440, startsAt).toISOString()).toBe(
      "2026-07-28T12:00:00.000Z",
    );
  });

  it("uses only a configured HTTPS origin in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "NEXT_PUBLIC_APP_URL",
      "https://locate-now.example/some/path?ignored=true",
    );
    expect(
      resolveAdminTestTrackingOrigin(
        new Request("https://untrusted-host.example/api/admin"),
      ),
    ).toBe("https://locate-now.example");

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://locate-now.example");
    expect(() =>
      resolveAdminTestTrackingOrigin(
        new Request("https://untrusted-host.example/api/admin"),
      ),
    ).toThrow(/valid HTTPS origin/);

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(() =>
      resolveAdminTestTrackingOrigin(
        new Request("https://untrusted-host.example/api/admin"),
      ),
    ).toThrow(/valid HTTPS origin/);
  });

  it("allows a request-origin fallback only outside production", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(
      resolveAdminTestTrackingOrigin(
        new Request("http://localhost:3000/api/admin/test-tracking-links"),
      ),
    ).toBe("http://localhost:3000");
  });

  it("marks normal requests non-test by default and indexes sandbox queries", () => {
    expect(Company.schema.path("isTest")?.options.default).toBe(false);
    expect(TrackingRequest.schema.path("isTest")?.options.default).toBe(false);
    expect(
      TrackingRequest.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          fields.isTest === 1 &&
          fields.status === 1 &&
          fields.createdAt === -1 &&
          options.name === "company_test_tracking_requests",
      ),
    ).toBe(true);
  });

  it("accepts a ping only while the request remains open and unexpired", () => {
    const receivedAt = new Date("2026-07-27T12:00:00.000Z");
    const mutation = activeTrackingDeliveryMutation(
      {
        _id: "request-id",
        consentedAt: null,
        firstLocationAt: null,
      },
      receivedAt,
    );

    expect(mutation.filter).toEqual({
      _id: "request-id",
      status: {
        $in: expect.arrayContaining(["ACTIVE", "WAITING_FOR_PERMISSION"]),
      },
      expiresAt: { $gt: receivedAt },
    });
    expect(mutation.filter.status.$in).not.toContain("RECIPIENT_STOPPED");
    expect(mutation.update[0].$set).toHaveProperty("status", "ACTIVE");
    expect(mutation.update[0].$set).toMatchObject({
      pingCount: { $add: [{ $ifNull: ["$pingCount", 0] }, 1] },
      locationCount: { $add: [{ $ifNull: ["$locationCount", 0] }, 1] },
    });
  });
});
