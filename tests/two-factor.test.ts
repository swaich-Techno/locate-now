import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  decodeBase32,
  decryptTwoFactorSecret,
  encodeBase32,
  encryptTwoFactorSecret,
  findRecoveryCodeHash,
  generateRecoveryCodes,
  generateTotpCode,
  hashRecoveryCode,
  isTwoFactorAvailable,
  verifyTotpCode,
} from "../lib/two-factor";

const trackedEnvironmentKeys = [
  "TWO_FACTOR_ENCRYPTION_SECRET",
  "TWO_FACTOR_RECOVERY_SECRET",
] as const;
const originalEnvironment = Object.fromEntries(
  trackedEnvironmentKeys.map((key) => [key, process.env[key]]),
);

beforeEach(() => {
  process.env.TWO_FACTOR_ENCRYPTION_SECRET =
    "test-encryption-secret-with-more-than-32-characters";
  process.env.TWO_FACTOR_RECOVERY_SECRET =
    "separate-recovery-pepper-with-more-than-32-characters";
});

afterAll(() => {
  for (const key of trackedEnvironmentKeys) {
    const original = originalEnvironment[key];
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
});

describe("Locate Now two-factor foundations", () => {
  it("encodes and decodes Base32 without changing the secret bytes", () => {
    const source = Buffer.from("12345678901234567890", "ascii");
    expect(decodeBase32(encodeBase32(source))).toEqual(source);
  });

  it("matches the RFC 6238 SHA-1 vector at 59 seconds", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(generateTotpCode(secret, 59_000)).toBe("287082");
    expect(verifyTotpCode(secret, "287 082", 59_000)).toBe(1);
  });

  it("accepts only the configured one-step TOTP clock window", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const previous = generateTotpCode(secret, 30_000);
    expect(verifyTotpCode(secret, previous, 60_000, 1)).toBe(1);
    expect(verifyTotpCode(secret, previous, 90_000, 1)).toBeNull();
    expect(verifyTotpCode(secret, "not-a-code", 60_000)).toBeNull();
  });

  it("binds encrypted authenticator secrets to the intended user", () => {
    const encrypted = encryptTwoFactorSecret(
      "JBSWY3DPEHPK3PXP",
      "user-one",
    );
    expect(encrypted).not.toContain("JBSWY3DPEHPK3PXP");
    expect(
      decryptTwoFactorSecret(encrypted, "user-one"),
    ).toBe("JBSWY3DPEHPK3PXP");
    expect(() =>
      decryptTwoFactorSecret(encrypted, "user-two"),
    ).toThrow();
  });

  it("fails closed when encrypted authenticator data is tampered", () => {
    const encrypted = encryptTwoFactorSecret(
      "JBSWY3DPEHPK3PXP",
      "user-one",
    );
    const parts = encrypted.split(".");
    parts[3] = `${parts[3][0] === "A" ? "B" : "A"}${parts[3].slice(1)}`;
    const tampered = parts.join(".");
    expect(() =>
      decryptTwoFactorSecret(tampered, "user-one"),
    ).toThrow();
  });

  it("generates one-time recovery codes with 128 bits of entropy", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((code) => /^[A-Z2-7-]{32}$/.test(code))).toBe(
      true,
    );

    const hashes = codes.map((code) =>
      hashRecoveryCode(code, "user-one"),
    );
    expect(
      findRecoveryCodeHash(
        codes[0].toLowerCase().replaceAll("-", " "),
        hashes,
        "user-one",
      ),
    ).toBe(hashes[0]);
    expect(
      findRecoveryCodeHash(codes[0], hashes, "user-two"),
    ).toBeNull();
  });

  it("reports unavailable if either dedicated factor secret is missing", () => {
    expect(isTwoFactorAvailable()).toBe(true);
    delete process.env.TWO_FACTOR_RECOVERY_SECRET;
    expect(isTwoFactorAvailable()).toBe(false);
  });
});
