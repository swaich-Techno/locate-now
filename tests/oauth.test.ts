import { createHash } from "node:crypto";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  buildOAuthAuthorizationUrl,
  createOAuthTransaction,
  decryptOAuthTransactionSecrets,
  encryptOAuthTransactionSecrets,
  getOAuthProviderAvailability,
  getOAuthProviderConfig,
  hashOAuthValue,
  mergeOAuthClaimProfiles,
  OAuthFlowError,
  oauthCallbackUrl,
  oauthErrorMessage,
  parseOAuthProvider,
  roleAwarePostLoginPath,
  sanitizeReturnTo,
} from "../lib/oauth";

const trackedEnvironmentKeys = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "LINKEDIN_CLIENT_ID",
  "LINKEDIN_CLIENT_SECRET",
  "NEXT_PUBLIC_APP_URL",
  "OAUTH_TRANSACTION_SECRET",
] as const;

const originalEnvironment = Object.fromEntries(
  trackedEnvironmentKeys.map((key) => [key, process.env[key]]),
);

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = "google-client";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  process.env.LINKEDIN_CLIENT_ID = "linkedin-client";
  process.env.LINKEDIN_CLIENT_SECRET = "linkedin-secret";
  process.env.NEXT_PUBLIC_APP_URL = "https://locate-now.example";
  process.env.OAUTH_TRANSACTION_SECRET =
    "test-transaction-secret-with-at-least-32-characters";
});

afterAll(() => {
  for (const key of trackedEnvironmentKeys) {
    const original = originalEnvironment[key];
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
});

describe("Locate Now OAuth foundations", () => {
  it("builds the exact Google callback URL from the configured app origin", () => {
    const request = new Request("http://untrusted-host.test/login");
    expect(oauthCallbackUrl("google", request)).toBe(
      "https://locate-now.example/api/auth/oauth/google/callback",
    );
  });

  it("creates a Google authorization request with state, nonce, and S256 PKCE", () => {
    const request = new Request("http://localhost:3000/login");
    const transaction = createOAuthTransaction(
      "google",
      "login",
      "/dashboard/settings?tab=security",
    );
    const url = new URL(
      buildOAuthAuthorizationUrl(
        getOAuthProviderConfig("google"),
        transaction,
        request,
      ),
    );
    const expectedChallenge = createHash("sha256")
      .update(transaction.codeVerifier ?? "")
      .digest("base64url");

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("response_mode")).toBe("query");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe(transaction.state);
    expect(url.searchParams.get("nonce")).toBe(transaction.nonce);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(
      expectedChallenge,
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://locate-now.example/api/auth/oauth/google/callback",
    );
  });

  it("uses LinkedIn's confidential web flow without claiming unsupported PKCE", () => {
    const request = new Request("http://localhost:3000/login");
    const transaction = createOAuthTransaction(
      "linkedin",
      "login",
      "/dashboard",
    );
    const url = new URL(
      buildOAuthAuthorizationUrl(
        getOAuthProviderConfig("linkedin"),
        transaction,
        request,
      ),
    );

    expect(url.origin).toBe("https://www.linkedin.com");
    expect(url.pathname).toBe("/oauth/v2/authorization");
    expect(url.searchParams.get("scope")).toBe("openid profile email");
    expect(url.searchParams.has("code_challenge")).toBe(false);
    expect(transaction.codeVerifier).toBeUndefined();
    expect(
      getOAuthProviderConfig("linkedin").canonicalIssuer,
    ).toBe("https://www.linkedin.com/oauth");
  });

  it("keeps a verified email and its verification flag from the same claim source", () => {
    expect(
      mergeOAuthClaimProfiles(
        {
          subject: "subject",
          email: "person@example.com",
          emailVerified: false,
          name: "Person",
        },
        {
          subject: "subject",
          email: "person@example.com",
          emailVerified: true,
          name: undefined,
        },
      ),
    ).toMatchObject({
      email: "person@example.com",
      emailVerified: true,
    });
  });

  it("rejects conflicting ID-token and UserInfo email claims", () => {
    expect(() =>
      mergeOAuthClaimProfiles(
        {
          subject: "subject",
          email: "first@example.com",
          emailVerified: false,
          name: undefined,
        },
        {
          subject: "subject",
          email: "other@example.com",
          emailVerified: true,
          name: undefined,
        },
      ),
    ).toThrowError(OAuthFlowError);
  });

  it("encrypts ephemeral nonce and verifier values at rest", () => {
    const encrypted = encryptOAuthTransactionSecrets({
      nonce: "nonce-value",
      codeVerifier: "verifier-value",
    });

    expect(encrypted).not.toContain("nonce-value");
    expect(decryptOAuthTransactionSecrets(encrypted)).toEqual({
      nonce: "nonce-value",
      codeVerifier: "verifier-value",
    });
  });

  it("rejects a tampered encrypted transaction", () => {
    const encrypted = encryptOAuthTransactionSecrets({
      nonce: "nonce-value",
    });
    const replacement = encrypted[0] === "A" ? "B" : "A";

    expect(() =>
      decryptOAuthTransactionSecrets(
        `${replacement}${encrypted.slice(1)}`,
      ),
    ).toThrowError(OAuthFlowError);
  });

  it("hashes browser state without retaining the source value", () => {
    const hash = hashOAuthValue("browser-state");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain("browser-state");
  });

  it("creates distinct one-time transactions", () => {
    const first = createOAuthTransaction(
      "google",
      "login",
      "/dashboard",
    );
    const second = createOAuthTransaction(
      "google",
      "login",
      "/dashboard",
    );
    expect(first.state).not.toBe(second.state);
    expect(first.browserBinding).not.toBe(second.browserBinding);
    expect(first.nonce).not.toBe(second.nonce);
  });

  it.each([
    ["https://evil.example", "/dashboard"],
    ["//evil.example/path", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["/api/auth/logout", "/dashboard"],
    ["/login", "/dashboard"],
    ["/dashboard/team?view=active", "/dashboard/team?view=active"],
  ])("sanitizes return path %s", (input, expected) => {
    expect(sanitizeReturnTo(input)).toBe(expected);
  });

  it("enforces role-aware destinations after authentication", () => {
    expect(
      roleAwarePostLoginPath("SUPER_ADMIN", "/dashboard"),
    ).toBe("/admin/billing");
    expect(
      roleAwarePostLoginPath("SUPER_ADMIN", "/admin/billing"),
    ).toBe("/admin/billing");
    expect(
      roleAwarePostLoginPath("DISPATCH", "/admin/billing"),
    ).toBe("/dashboard");
    expect(
      roleAwarePostLoginPath(
        "COMPANY_ADMIN",
        "/dashboard/settings",
      ),
    ).toBe("/dashboard/settings");
  });

  it("keeps providers disabled until transaction protection is configured", () => {
    delete process.env.OAUTH_TRANSACTION_SECRET;
    expect(getOAuthProviderAvailability()).toEqual({
      google: false,
      linkedin: false,
    });
  });

  it("rejects unsupported providers", () => {
    expect(() => parseOAuthProvider("github")).toThrowError(
      OAuthFlowError,
    );
  });

  it("returns safe, actionable public errors without provider details", () => {
    expect(oauthErrorMessage("account_required")).toContain(
      "connect it in Settings",
    );
    expect(oauthErrorMessage("provider_error")).toBe(
      "Social sign-in could not be completed. Please try again.",
    );
    expect(oauthErrorMessage("unknown")).toBe("");
  });
});
