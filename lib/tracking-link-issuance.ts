import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";

const ENCRYPTION_VERSION = "v1";

function configuredSecret(): string {
  const value =
    process.env.TRACKING_LINK_ENCRYPTION_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim();
  if (!value || value.length < 32) {
    throw new Error(
      "TRACKING_LINK_ENCRYPTION_SECRET or AUTH_SECRET must contain at least 32 characters.",
    );
  }
  return value;
}

function encryptionKey(): Buffer {
  return createHash("sha256")
    .update(`locate-now:tracking-link-issuance:${configuredSecret()}`)
    .digest();
}

function encryptionContext(input: {
  companyId: string;
  trackingRequestId: string;
  idempotencyKeyHash: string;
  tokenVersion: number;
}): Buffer {
  return Buffer.from(
    [
      "locate-now",
      "tracking-link-issuance",
      ENCRYPTION_VERSION,
      input.companyId,
      input.trackingRequestId,
      input.idempotencyKeyHash,
      String(input.tokenVersion),
    ].join(":"),
    "utf8",
  );
}

export function hashTrackingLinkIdempotencyKey(value: string): string {
  return createHmac("sha256", encryptionKey())
    .update(`tracking-link-idempotency:${value}`, "utf8")
    .digest("hex");
}

export function encryptIssuedTrackingToken(
  token: string,
  context: {
    companyId: string;
    trackingRequestId: string;
    idempotencyKeyHash: string;
    tokenVersion: number;
  },
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(encryptionContext(context));
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  return [
    ENCRYPTION_VERSION,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptIssuedTrackingToken(
  encrypted: string,
  context: {
    companyId: string;
    trackingRequestId: string;
    idempotencyKeyHash: string;
    tokenVersion: number;
  },
): string {
  const [version, ivValue, tagValue, ciphertextValue, extra] =
    encrypted.split(".");
  if (
    version !== ENCRYPTION_VERSION ||
    !ivValue ||
    !tagValue ||
    !ciphertextValue ||
    extra
  ) {
    throw new Error("Invalid encrypted tracking-link issuance.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAAD(encryptionContext(context));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
