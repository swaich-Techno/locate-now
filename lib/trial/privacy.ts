import { createHmac } from "node:crypto";
import { RuntimeDiagnosticError } from "../runtime-diagnostics";

function trialIdentityKey(): Buffer {
  const dedicated = process.env.TRIAL_IDENTITY_HMAC_SECRET?.trim();
  const fallback =
    process.env.NODE_ENV === "production"
      ? ""
      : process.env.AUTH_SECRET?.trim();
  const configured = dedicated || fallback;
  if (!configured || configured.length < 32) {
    throw new RuntimeDiagnosticError(
      "TRIAL_IDENTITY_HMAC_SECRET_MISSING",
      "TRIAL_IDENTITY_HMAC_SECRET must contain at least 32 characters.",
    );
  }
  return Buffer.from(configured, "utf8");
}

export function keyedTrialHash(
  purpose: string,
  value: string,
): string {
  return createHmac("sha256", trialIdentityKey())
    .update(`${purpose}\u0000${value}`, "utf8")
    .digest("hex");
}

export function trialIdentityProtectionReady(): boolean {
  try {
    trialIdentityKey();
    return true;
  } catch {
    return false;
  }
}
