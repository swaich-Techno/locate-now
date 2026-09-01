import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRouteError } from "../lib/http";
import {
  classifyRuntimeFailure,
  RuntimeDiagnosticError,
} from "../lib/runtime-diagnostics";
import {
  keyedTrialHash,
  trialIdentityProtectionReady,
} from "../lib/trial/privacy";

const authSource = readFileSync(join(process.cwd(), "lib/auth.ts"), "utf8");
const deviceRouteSource = readFileSync(
  join(process.cwd(), "app/api/device/installation/route.ts"),
  "utf8",
);
const registerRouteSource = readFileSync(
  join(process.cwd(), "app/api/auth/register/route.ts"),
  "utf8",
);
const authFormSource = readFileSync(
  join(process.cwd(), "components/auth-form.tsx"),
  "utf8",
);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_SECRET", "");
  vi.stubEnv("TRIAL_IDENTITY_HMAC_SECRET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("trial identity HMAC protection", () => {
  it("fails closed in production when TRIAL_IDENTITY_HMAC_SECRET is missing", () => {
    expect(trialIdentityProtectionReady()).toBe(false);
    expect(() => keyedTrialHash("trusted-cookie", "sample-token")).toThrow(
      RuntimeDiagnosticError,
    );
    expect(() =>
      keyedTrialHash("trusted-cookie", "sample-token"),
    ).toThrowError(
      expect.objectContaining({
        diagnosticCode: "TRIAL_IDENTITY_HMAC_SECRET_MISSING",
      }),
    );
  });

  it("permits keyed hashing when TRIAL_IDENTITY_HMAC_SECRET is configured", () => {
    vi.stubEnv(
      "TRIAL_IDENTITY_HMAC_SECRET",
      "independent-production-secret-with-sufficient-length",
    );
    expect(trialIdentityProtectionReady()).toBe(true);
    expect(keyedTrialHash("trusted-cookie", "sample-token")).toHaveLength(64);
  });

  it("classifies missing trial identity secrets for server-side diagnostics", () => {
    expect(
      classifyRuntimeFailure(
        new RuntimeDiagnosticError(
          "TRIAL_IDENTITY_HMAC_SECRET_MISSING",
          "TRIAL_IDENTITY_HMAC_SECRET must contain at least 32 characters.",
        ),
      ),
    ).toBe("TRIAL_IDENTITY_HMAC_SECRET_MISSING");
  });

  it("keeps missing trial identity secrets out of browser responses", async () => {
    const response = handleRouteError(
      new RuntimeDiagnosticError(
        "TRIAL_IDENTITY_HMAC_SECRET_MISSING",
        "TRIAL_IDENTITY_HMAC_SECRET must contain at least 32 characters.",
      ),
    );
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong. Please try again.",
      },
    });
  });
});

describe("signup device binding and super admin production rules", () => {
  it("requires device installation before registration in the signup UI", () => {
    expect(authFormSource.indexOf("ensureTrustedInstallation")).toBeLessThan(
      authFormSource.indexOf("/api/auth/register"),
    );
    expect(authFormSource).toContain("/api/device/installation");
  });

  it("keeps device installation on a dedicated route with rate limiting", () => {
    expect(deviceRouteSource).toContain("resolveOrCreateTrustedDevice");
    expect(deviceRouteSource).toContain("assertDurableAuthRateLimit");
    expect(deviceRouteSource).toContain("applyTrustedDeviceCookie");
  });

  it("requires trusted device binding during registration", () => {
    expect(registerRouteSource).toContain("resolveOrCreateTrustedDevice");
  });

  it("rejects plaintext super admin bootstrap credentials in production", () => {
    expect(authSource).toContain(
      'if (process.env.NODE_ENV === "production") return false;',
    );
    expect(authSource).toContain("SUPER_ADMIN_PASSWORD_HASH");
  });
});
