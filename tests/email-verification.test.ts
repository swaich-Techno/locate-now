import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  emailVerificationDevelopmentDiagnosticsEnabled,
  hashEmailVerificationValue,
  oidcClaimCanVerifyAccountEmail,
} from "../lib/email-verification-security";
import {
  EmailVerificationToken,
  User,
} from "../models";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("account email verification", () => {
  it("stores only one-way token and email digests", () => {
    const rawToken =
      "4xmqD3adw6uMd-QWe9BUbXS7pfgAxl6mFNX5SO20cds";
    const tokenHash = hashEmailVerificationValue(rawToken);
    const emailHash = hashEmailVerificationValue(
      "dispatcher@example.com",
    );

    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHash).not.toContain(rawToken);
    expect(tokenHash).toBe(
      hashEmailVerificationValue(rawToken),
    );
    expect(emailHash).not.toBe(tokenHash);
    expect(
      EmailVerificationToken.schema.path("tokenHash")?.options
        .select,
    ).toBe(false);
    expect(
      EmailVerificationToken.schema.path("emailHash")?.options
        .select,
    ).toBe(false);
  });

  it("enforces single-use token lifecycle and automatic expiry indexes", () => {
    const indexes =
      EmailVerificationToken.schema.indexes();

    expect(
      indexes.some(
        ([fields, options]) =>
          fields.tokenHash === 1 && options.unique === true,
      ),
    ).toBe(true);
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.userId === 1 &&
          options.unique === true &&
          options.partialFilterExpression?.consumedAt === null &&
          options.partialFilterExpression?.invalidatedAt === null,
      ),
    ).toBe(true);
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.expiresAt === 1 &&
          options.expireAfterSeconds === 0,
      ),
    ).toBe(true);
    expect(
      EmailVerificationToken.schema.path("consumedAt"),
    ).toBeDefined();
    expect(
      EmailVerificationToken.schema.path("invalidatedAt"),
    ).toBeDefined();
  });

  it("keeps new password accounts unverified by default", () => {
    expect(
      User.schema.path("emailVerifiedAt")?.options.default,
    ).toBeNull();
  });

  it("accepts only an affirmative verified-email OIDC claim for the same email", () => {
    expect(
      oidcClaimCanVerifyAccountEmail({
        accountEmail: "Dispatch@Carrier.example",
        providerEmail: "dispatch@carrier.example",
        providerEmailVerified: true,
      }),
    ).toBe(true);
    expect(
      oidcClaimCanVerifyAccountEmail({
        accountEmail: "dispatch@carrier.example",
        providerEmail: "dispatch@carrier.example",
        providerEmailVerified: false,
      }),
    ).toBe(false);
    expect(
      oidcClaimCanVerifyAccountEmail({
        accountEmail: "dispatch@carrier.example",
        providerEmail: "attacker@example.com",
        providerEmailVerified: true,
      }),
    ).toBe(false);
    expect(
      oidcClaimCanVerifyAccountEmail({
        accountEmail: "dispatch@carrier.example",
        providerEmail: undefined,
        providerEmailVerified: true,
      }),
    ).toBe(false);
  });

  it("cannot expose a development verification link in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_VERIFICATION_EXPOSE_DEV_LINK", "true");
    expect(
      emailVerificationDevelopmentDiagnosticsEnabled(),
    ).toBe(false);

    vi.stubEnv("NODE_ENV", "development");
    expect(
      emailVerificationDevelopmentDiagnosticsEnabled(),
    ).toBe(true);
  });

  it("uses a non-enumerating resend response", () => {
    const source = readFileSync(
      join(process.cwd(), "lib/email-verification.ts"),
      "utf8",
    );
    expect(source).toContain("If that active account");
    expect(source).not.toContain("account exists");
  });

  it("keeps operational and business-submission access behind verified email", () => {
    const authSource = readFileSync(
      join(process.cwd(), "lib/auth.ts"),
      "utf8",
    );
    const submitSource = readFileSync(
      join(
        process.cwd(),
        "app/api/verification/submit/route.ts",
      ),
      "utf8",
    );
    const trialSource = readFileSync(
      join(process.cwd(), "app/api/trial/activate/route.ts"),
      "utf8",
    );

    expect(authSource).toContain(
      '"EMAIL_VERIFICATION_REQUIRED"',
    );
    expect(authSource).toMatch(
      /requireVerifiedCompanySession[\s\S]+assertVerifiedEmail\(session\)/,
    );
    expect(submitSource).toContain(
      "assertVerifiedEmail(session)",
    );
    expect(trialSource).toContain(
      "requireVerifiedCompanySession",
    );
  });

  it("keeps bearer tokens out of page requests and renews the matching session", () => {
    const clientSource = readFileSync(
      join(process.cwd(), "components/email-verification.tsx"),
      "utf8",
    );
    const consumeSource = readFileSync(
      join(
        process.cwd(),
        "app/api/auth/email-verification/consume/route.ts",
      ),
      "utf8",
    );
    const oauthSource = readFileSync(
      join(
        process.cwd(),
        "app/api/auth/oauth/[provider]/callback/route.ts",
      ),
      "utf8",
    );

    expect(clientSource).toContain("window.location.hash");
    expect(clientSource).toContain(
      "window.history.replaceState",
    );
    expect(consumeSource).toContain("setSessionCookie");
    expect(consumeSource).toContain(
      "existingSession?.id === user._id.toString()",
    );
    expect(oauthSource).toContain(
      "markUserEmailVerifiedFromOidc",
    );
    expect(oauthSource).toContain(
      "providerEmailVerified: profile.emailVerified",
    );
  });

  it("keeps verification status and account security reachable while email is pending", () => {
    for (const page of [
      "app/dashboard/verification/page.tsx",
      "app/account/security/page.tsx",
    ]) {
      const source = readFileSync(
        join(process.cwd(), page),
        "utf8",
      );
      expect(source).toContain("getActiveSession");
      expect(source).not.toContain(
        "requireVerifiedEmailSession",
      );
      expect(source).not.toContain(
        "assertVerifiedEmail",
      );
    }
  });
});
