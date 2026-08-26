import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { dbConnect } from "./db";
import { HttpError } from "./http";
import { RuntimeDiagnosticError } from "./runtime-diagnostics";
import {
  TwoFactorChallenge,
  AuthRateBucket,
  type UserDocument,
} from "../models";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const CHALLENGE_TTL_SECONDS = 5 * 60;
const ENCRYPTION_CONTEXT_PREFIX = Buffer.from(
  "locate-now:two-factor-secret:v1",
  "utf8",
);

function configuredEncryptionSecret(): string | null {
  const secret = process.env.TWO_FACTOR_ENCRYPTION_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : null;
}

function encryptionKey(): Buffer {
  const secret = configuredEncryptionSecret();
  if (!secret) {
    throw new HttpError(
      503,
      "TWO_FACTOR_UNAVAILABLE",
      "Two-factor authentication is temporarily unavailable.",
    );
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

function recoveryKey(): Buffer {
  const secret = process.env.TWO_FACTOR_RECOVERY_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new HttpError(
      503,
      "TWO_FACTOR_UNAVAILABLE",
      "Two-factor authentication is temporarily unavailable.",
    );
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function isTwoFactorAvailable(): boolean {
  const recoverySecret =
    process.env.TWO_FACTOR_RECOVERY_SECRET?.trim();
  return (
    configuredEncryptionSecret() !== null &&
    Boolean(recoverySecret && recoverySecret.length >= 32)
  );
}

export function encodeBase32(input: Uint8Array): string {
  let output = "";
  let bits = 0;
  let value = 0;

  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(value: string): Buffer {
  const normalized = value
    .toUpperCase()
    .replace(/[\s=-]/g, "");
  if (!normalized || /[^A-Z2-7]/.test(normalized)) {
    throw new Error("Invalid Base32 value.");
  }

  const bytes: number[] = [];
  let bits = 0;
  let buffer = 0;
  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error("Invalid Base32 value.");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

function encryptionContext(userId: string): Buffer {
  return Buffer.concat([
    ENCRYPTION_CONTEXT_PREFIX,
    Buffer.from(`:${userId}`, "utf8"),
  ]);
}

export function encryptTwoFactorSecret(
  secret: string,
  userId: string,
): string {
  const key = encryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(encryptionContext(userId));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  const authenticationTag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    authenticationTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptTwoFactorSecret(
  payload: string,
  userId: string,
): string {
  const [version, ivValue, tagValue, ciphertextValue, ...extra] =
    payload.split(".");
  if (
    version !== "v1" ||
    !ivValue ||
    !tagValue ||
    !ciphertextValue ||
    extra.length
  ) {
    throw new Error("Invalid encrypted two-factor secret.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAAD(encryptionContext(userId));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function totpAtCounter(
  secret: string,
  counter: number,
  digits = TOTP_DIGITS,
): string {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", decodeBase32(secret))
    .update(counterBuffer)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return (binary % 10 ** digits).toString().padStart(digits, "0");
}

export function generateTotpCode(
  secret: string,
  timestampMs = Date.now(),
): string {
  return totpAtCounter(
    secret,
    Math.floor(timestampMs / 1_000 / TOTP_PERIOD_SECONDS),
  );
}

function constantTimeEqual(first: string, second: string): boolean {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  if (firstBuffer.length !== secondBuffer.length) return false;
  return timingSafeEqual(firstBuffer, secondBuffer);
}

export function verifyTotpCode(
  secret: string,
  input: string,
  timestampMs = Date.now(),
  window = 1,
): number | null {
  const code = input.replace(/[\s-]/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const currentCounter = Math.floor(
    timestampMs / 1_000 / TOTP_PERIOD_SECONDS,
  );

  for (let offset = -window; offset <= window; offset += 1) {
    const counter = currentCounter + offset;
    if (
      counter >= 0 &&
      constantTimeEqual(totpAtCounter(secret, counter), code)
    ) {
      return counter;
    }
  }
  return null;
}

export function buildTotpUri(secret: string, email: string): string {
  const issuer = "Locate Now";
  const label = `${issuer}:${email.trim().toLowerCase()}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}

function normalizeRecoveryCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, "");
}

export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const code = encodeBase32(randomBytes(16));
    return code.match(/.{1,4}/g)?.join("-") ?? code;
  });
}

export function hashRecoveryCode(
  code: string,
  userId: string,
): string {
  return createHmac("sha256", recoveryKey())
    .update(
      `locate-now:recovery:${userId}:${normalizeRecoveryCode(code)}`,
      "utf8",
    )
    .digest("base64url");
}

export function findRecoveryCodeHash(
  input: string,
  storedHashes: readonly string[],
  userId: string,
): string | null {
  const normalized = normalizeRecoveryCode(input);
  if (!/^[A-Z2-7]{26}$/.test(normalized)) return null;
  const candidate = hashRecoveryCode(normalized, userId);
  let match: string | null = null;
  for (const stored of storedHashes) {
    if (constantTimeEqual(candidate, stored)) match = stored;
  }
  return match;
}

export function hashTwoFactorChallenge(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("base64url");
}

export function hashSecuritySessionBinding(
  sessionId: string,
): string {
  return createHmac("sha256", encryptionKey())
    .update(`locate-now:security-session:${sessionId}`, "utf8")
    .digest("base64url");
}

function challengeCookieSettings() {
  const secure =
    process.env.COOKIE_SECURE === "true" ||
    process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Host-locate_now_2fa" : "locate_now_2fa",
    secure,
  };
}

export function twoFactorChallengeCookieName(): string {
  return challengeCookieSettings().name;
}

function tokenFromCookieHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const cookieName = twoFactorChallengeCookieName();
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== cookieName) continue;
    return part.slice(separator + 1).trim() || null;
  }
  return null;
}

export function getTwoFactorChallengeToken(
  request: Request,
): string | null {
  const token = tokenFromCookieHeader(request.headers.get("cookie"));
  return token && token.length <= 200 ? token : null;
}

export async function createTwoFactorChallenge(
  user: UserDocument,
  authMethod: "password" | "oauth",
  returnTo: string,
): Promise<string> {
  if (!isTwoFactorAvailable()) {
    throw new HttpError(
      503,
      "TWO_FACTOR_UNAVAILABLE",
      "Two-factor authentication is temporarily unavailable.",
    );
  }
  await dbConnect();
  await TwoFactorChallenge.init();
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + CHALLENGE_TTL_SECONDS * 1_000,
  );
  await TwoFactorChallenge.deleteMany({
    userId: user._id,
    consumedAt: null,
  });
  await TwoFactorChallenge.create({
    challengeHash: hashTwoFactorChallenge(token),
    userId: user._id,
    authMethod,
    returnTo,
    sessionVersion: user.sessionVersion,
    attempts: 0,
    maxAttempts: 5,
    consumedAt: null,
    expiresAt,
    createdAt: now,
  });
  return token;
}

function rateLimitSecret(): Buffer {
  const configured =
    process.env.AUTH_RATE_LIMIT_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim();
  if (!configured || configured.length < 32) {
    throw new RuntimeDiagnosticError(
      "REQUIRED_SECRET_MISSING",
      "AUTH_RATE_LIMIT_SECRET or AUTH_SECRET must contain at least 32 characters.",
    );
  }
  return Buffer.from(configured, "utf8");
}

export async function assertDurableAuthRateLimit(
  action: string,
  key: string,
  options: { limit: number; windowMs: number },
): Promise<void> {
  await dbConnect();
  await AuthRateBucket.init();
  const nowMs = Date.now();
  const windowStart = new Date(
    Math.floor(nowMs / options.windowMs) * options.windowMs,
  );
  const keyHash = createHmac("sha256", rateLimitSecret())
    .update(`${action}:${key}`, "utf8")
    .digest("base64url");
  const expiresAt = new Date(
    windowStart.getTime() + options.windowMs + 60 * 60 * 1_000,
  );

  let bucket;
  try {
    bucket = await AuthRateBucket.findOneAndUpdate(
      { action, keyHash, windowStart },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt },
      },
      { upsert: true, new: true, setDefaultsOnInsert: false },
    );
  } catch (error) {
    const duplicate =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === 11000;
    if (!duplicate) throw error;
    bucket = await AuthRateBucket.findOneAndUpdate(
      { action, keyHash, windowStart },
      { $inc: { count: 1 } },
      { new: true },
    );
  }

  if (!bucket || bucket.count > options.limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(
        (windowStart.getTime() + options.windowMs - nowMs) / 1_000,
      ),
    );
    throw new HttpError(
      429,
      "RATE_LIMITED",
      "Too many attempts. Please wait and try again.",
      { retryAfterSeconds },
    );
  }
}

export async function setTwoFactorChallengeCookie(
  token: string,
): Promise<void> {
  const { name, secure } = challengeCookieSettings();
  const cookieStore = await cookies();
  cookieStore.set(name, token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: CHALLENGE_TTL_SECONDS,
    priority: "high",
  });
}

export function applyTwoFactorChallengeCookie(
  response: NextResponse,
  token: string,
): void {
  const { name, secure } = challengeCookieSettings();
  response.cookies.set(name, token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: CHALLENGE_TTL_SECONDS,
    priority: "high",
  });
}

export async function clearTwoFactorChallengeCookie(): Promise<void> {
  const { name, secure } = challengeCookieSettings();
  const cookieStore = await cookies();
  cookieStore.set(name, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
    priority: "high",
  });
}
