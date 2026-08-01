import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  requestedSharingDurationMinutes,
  serializeRecipientRequestContext,
  trackingSenderIsAvailable,
} from "../lib/tracking-recipient-context";
import { TrackingRequest } from "../models/core";

describe("recipient request context", () => {
  it("stores bounded professional context without invalidating old records", () => {
    const expected = {
      jobNumber: 80,
      reasonForLocation: 240,
      requesterName: 100,
      requesterDepartment: 100,
      supportPhone: 32,
    };

    for (const [path, maxlength] of Object.entries(expected)) {
      expect(TrackingRequest.schema.path(path)).toBeDefined();
      expect(TrackingRequest.schema.path(path)?.options).toMatchObject({
        maxlength,
        default: null,
      });
      expect(TrackingRequest.schema.path(path)?.options.required).not.toBe(true);
    }
  });

  it("serializes only recipient-safe context and derives the sharing window", () => {
    const startsAt = new Date("2026-07-29T10:00:00.000Z");
    const expiresAt = new Date("2026-07-29T18:00:00.000Z");
    const record = {
      publicId: "public-request-123",
      tokenVersion: 3,
      title: "Mobile repair dispatch",
      driverName: "Jordan Lee",
      driverPhone: "+1 555 010 1200",
      vehicleLabel: "Truck 184 · Trailer 52",
      jobNumber: "WO-24819",
      reasonForLocation: "Coordinate the repair technician with the truck.",
      requesterName: "Avery Singh",
      requesterDepartment: "Dispatch operations",
      supportPhone: "+1 555 010 9000",
      startsAt,
      expiresAt,
      isTest: false,
      status: "CREATED",
      notes: "Internal note that must never be public",
      accessTokenHash: "private-token-hash",
    };
    const sender = {
      companyName: "Northstar Fleet",
      legalBusinessName: "Northstar Fleet Services LLC",
      verificationStatus: "VERIFIED",
      fallbackRequesterName: "Fallback User",
      verificationDocuments: [{ objectKey: "private/document.pdf" }],
      businessEmail: "private@example.com",
    };

    const payload = serializeRecipientRequestContext(record, sender);

    expect(payload).toEqual({
      publicId: "public-request-123",
      tokenVersion: 3,
      title: "Mobile repair dispatch",
      driverName: "Jordan Lee",
      vehicleLabel: "Truck 184 · Trailer 52",
      jobNumber: "WO-24819",
      reasonForLocation: "Coordinate the repair technician with the truck.",
      requesterName: "Avery Singh",
      requesterDepartment: "Dispatch operations",
      supportPhone: "+1 555 010 9000",
      companyName: "Northstar Fleet",
      legalBusinessName: "Northstar Fleet Services LLC",
      senderVerified: true,
      requestedSharingMinutes: 480,
      isTest: false,
      expiresAt,
      status: "CREATED",
    });
    expect(payload).not.toHaveProperty("driverPhone");
    expect(payload).not.toHaveProperty("notes");
    expect(payload).not.toHaveProperty("accessTokenHash");
    expect(payload).not.toHaveProperty("businessEmail");
    expect(payload).not.toHaveProperty("verificationDocuments");
  });

  it("keeps legacy records useful with safe display fallbacks", () => {
    const startsAt = new Date("2026-07-29T10:00:00.000Z");
    const expiresAt = new Date("2026-07-29T11:30:00.000Z");
    const payload = serializeRecipientRequestContext(
      {
        publicId: "legacy-public-id",
        title: "Legacy roadside request",
        driverName: "Morgan",
        startsAt,
        expiresAt,
        isTest: false,
        status: "CREATED",
      },
      {
        companyName: "Legacy Fleet",
        verificationStatus: "VERIFIED",
        fallbackRequesterName: "Legacy Dispatcher",
      },
    );

    expect(payload.reasonForLocation).toBe("Legacy roadside request");
    expect(payload.tokenVersion).toBe(1);
    expect(payload.requesterName).toBe("Legacy Dispatcher");
    expect(payload.legalBusinessName).toBe("Legacy Fleet");
    expect(payload.requestedSharingMinutes).toBe(90);
    expect(requestedSharingDurationMinutes(startsAt, expiresAt)).toBe(90);
  });

  it("fails every real token operation closed when sender access is suspended", () => {
    expect(
      trackingSenderIsAvailable({
        isTest: false,
        companyStatus: "ACTIVE",
        verificationStatus: "VERIFIED",
      }),
    ).toBe(true);
    expect(
      trackingSenderIsAvailable({
        isTest: false,
        companyStatus: "ACTIVE",
        verificationStatus: "SUSPENDED",
      }),
    ).toBe(false);
    expect(
      trackingSenderIsAvailable({
        isTest: false,
        companyStatus: "SUSPENDED",
        verificationStatus: "VERIFIED",
      }),
    ).toBe(false);
    expect(
      trackingSenderIsAvailable({
        isTest: true,
        companyStatus: "ACTIVE",
        verificationStatus: null,
      }),
    ).toBe(true);

    const routeSource = readFileSync(
      new URL("../app/api/track/[token]/route.ts", import.meta.url),
      "utf8",
    );
    expect(routeSource.match(/await resolveRequest\(/g)).toHaveLength(3);
    expect(routeSource).toContain("token, request");
    expect(routeSource).toContain("trackingSenderIsAvailable");
    expect(routeSource).toContain('"SENDER_UNAVAILABLE"');
  });
});
