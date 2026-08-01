import { createHash } from "node:crypto";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashEmailVerificationValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function oidcClaimCanVerifyAccountEmail(input: {
  accountEmail: string;
  providerEmail?: string;
  providerEmailVerified: boolean;
}): boolean {
  return Boolean(
    input.providerEmailVerified &&
      input.providerEmail &&
      normalizeEmail(input.providerEmail) ===
        normalizeEmail(input.accountEmail),
  );
}

export function emailVerificationDevelopmentDiagnosticsEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.EMAIL_VERIFICATION_EXPOSE_DEV_LINK === "true"
  );
}
