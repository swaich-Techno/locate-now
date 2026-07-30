import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  chooseVerifiedCompanyDomain,
  normalizeBusinessRegistration,
  normalizeDocketNumber,
  normalizePhoneNumber,
  normalizeUsdotNumber,
} from "../lib/business/normalization";
import {
  BUSINESS_TYPES,
  isMotorCarrierBusiness,
} from "../lib/business/types";
import {
  BROWSER_DEVICE_IDENTITY_LIMITATION,
  trustedDeviceCookieName,
} from "../lib/trial/device";
import {
  keyedTrialHash,
  trialIdentityProtectionReady,
} from "../lib/trial/privacy";
import {
  BusinessVerification,
  TrialEligibilityDecision,
  TrialIdentity,
  TrustedDevice,
} from "../models";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv(
    "TRIAL_IDENTITY_HMAC_SECRET",
    "trial-test-secret-that-is-longer-than-thirty-two-characters",
  );
  vi.stubEnv("AUTH_SECRET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("business verification and privacy-preserving trial foundations", () => {
  it("allows only the eight supported commercial business categories", () => {
    expect(BUSINESS_TYPES).toEqual([
      "MOTOR_CARRIER",
      "PRIVATE_FLEET",
      "TRUCK_REPAIR_COMPANY",
      "TRAILER_REPAIR_COMPANY",
      "REEFER_REPAIR_COMPANY",
      "MOBILE_ROADSIDE_REPAIR",
      "TOWING_AND_RECOVERY",
      "FLEET_MAINTENANCE_PROVIDER",
    ]);
    expect(isMotorCarrierBusiness("MOTOR_CARRIER")).toBe(true);
    expect(isMotorCarrierBusiness("PRIVATE_FLEET")).toBe(true);
    expect(isMotorCarrierBusiness("TOWING_AND_RECOVERY")).toBe(false);
  });

  it("normalizes registration identifiers without retaining punctuation", () => {
    expect(normalizeUsdotNumber("USDOT 12-345.67")).toBe("1234567");
    expect(normalizeDocketNumber("mc-123 456", "MC")).toBe("MC123456");
    expect(normalizeDocketNumber("MX 765432", "MX")).toBe("MX765432");
    expect(normalizeBusinessRegistration("ca- 2026.001 99")).toBe(
      "CA202600199",
    );
    expect(() => normalizeUsdotNumber("12A34")).toThrow(/digits only/);
    expect(() => normalizeDocketNumber("FF123", "MC")).toThrow();
  });

  it("requires explicit international phone numbers for stable matching", () => {
    expect(normalizePhoneNumber("+1 (415) 555-0123")).toBe(
      "+14155550123",
    );
    expect(normalizePhoneNumber("+91 98765 43210")).toBe(
      "+919876543210",
    );
    expect(() => normalizePhoneNumber("4155550123")).toThrow(
      /country code/,
    );
  });

  it("uses a non-public company domain without treating free email as proof", () => {
    expect(
      chooseVerifiedCompanyDomain({
        businessEmail: "dispatch@northstar.example",
        website: "https://northstar.example/about",
      }),
    ).toBe("northstar.example");
    expect(
      chooseVerifiedCompanyDomain({
        businessEmail: "northstar@gmail.com",
      }),
    ).toBeNull();
  });

  it("creates purpose-separated keyed hashes and fails closed without a production secret", () => {
    const first = keyedTrialHash("business-phone", "+14155550123");
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).toBe(
      keyedTrialHash("business-phone", "+14155550123"),
    );
    expect(first).not.toBe(
      keyedTrialHash("representative-phone", "+14155550123"),
    );

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRIAL_IDENTITY_HMAC_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    expect(trialIdentityProtectionReady()).toBe(false);
    expect(() =>
      keyedTrialHash("business-phone", "+14155550123"),
    ).toThrow(/TRIAL_IDENTITY_HMAC_SECRET/);
  });

  it("uses a host-only secure-cookie name in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(trustedDeviceCookieName()).toBe(
      "__Host-locate_now_device",
    );
  });

  it("indexes company verification, device bindings, strong claims, and activation idempotency", () => {
    expect(
      BusinessVerification.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 && options.unique === true,
      ),
    ).toBe(true);
    for (const field of [
      "installationIdHash",
      "trustedCookieHash",
    ] as const) {
      expect(
        TrustedDevice.schema.indexes().some(
          ([fields, options]) =>
            fields[field] === 1 && options.unique === true,
        ),
      ).toBe(true);
    }
    expect(
      TrialIdentity.schema.indexes().some(
        ([fields, options]) =>
          fields.claimKey === 1 && options.unique === true,
      ),
    ).toBe(true);
    expect(
      TrialEligibilityDecision.schema.indexes().some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          fields.idempotencyKey === 1 &&
          options.unique === true,
      ),
    ).toBe(true);
  });

  it("states the browser-only physical-device limitation explicitly", () => {
    expect(BROWSER_DEVICE_IDENTITY_LIMITATION).toContain(
      "cannot prove",
    );
    expect(BROWSER_DEVICE_IDENTITY_LIMITATION).toContain(
      "supporting signals only",
    );
  });
});
