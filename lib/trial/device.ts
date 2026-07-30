import { randomBytes } from "node:crypto";
import type { ClientSession } from "mongoose";
import { Types } from "mongoose";
import type { NextResponse } from "next/server";
import { dbConnect } from "../db";
import { HttpError } from "../http";
import {
  TrustedDevice,
  type TrustedDeviceDocument,
} from "../../models/trial";
import { keyedTrialHash } from "./privacy";

const DEVICE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;
const DEVICE_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const TRIAL_DEVICE_RECOVERY_STORAGE_KEY =
  "locate-now-installation-recovery";

export const BROWSER_DEVICE_IDENTITY_LIMITATION =
  "A browser can recognize a trusted installation, but cannot prove that fresh browser profiles or different browsers are the same physical phone after all site data is cleared. Limited fingerprints and IP addresses are supporting signals only.";

export interface LimitedDeviceSignals {
  timezone: string;
  locale: string;
  screenSizeBucket: "SMALL" | "MEDIUM" | "LARGE" | "XLARGE" | "UNKNOWN";
}

export interface ResolvedTrustedDevice {
  device: TrustedDeviceDocument;
  recoveryId: string;
  cookieToken?: string;
}

function randomDeviceSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function trustedDeviceCookieName(): string {
  return process.env.NODE_ENV === "production"
    ? "__Host-locate_now_device"
    : "locate_now_device";
}

export function applyTrustedDeviceCookie(
  response: NextResponse,
  token: string,
): void {
  response.cookies.set(trustedDeviceCookieName(), token, {
    httpOnly: true,
    secure:
      process.env.COOKIE_SECURE === "true" ||
      process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
    priority: "high",
  });
}

function cookieTokenFromRequest(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  const expected = trustedDeviceCookieName();
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== expected) {
      continue;
    }
    const value = part.slice(separator + 1).trim();
    return DEVICE_SECRET_PATTERN.test(value) ? value : null;
  }
  return null;
}

function safeRecoveryId(value: string | undefined): string | null {
  const normalized = value?.trim() ?? "";
  return DEVICE_SECRET_PATTERN.test(normalized) ? normalized : null;
}

function userAgentProfile(userAgent: string): {
  browser: string;
  operatingSystem: string;
  deviceType: "MOBILE" | "TABLET" | "DESKTOP" | "UNKNOWN";
} {
  const source = userAgent.toLowerCase();
  const browser = source.includes("edg/")
    ? "Edge"
    : source.includes("firefox/")
      ? "Firefox"
      : source.includes("crios/") || source.includes("chrome/")
        ? "Chrome"
        : source.includes("safari/")
          ? "Safari"
          : "Other";
  const operatingSystem = source.includes("android")
    ? "Android"
    : /iphone|ipad|ipod/.test(source)
      ? "iOS"
      : source.includes("windows")
        ? "Windows"
        : source.includes("mac os")
          ? "macOS"
          : source.includes("linux")
            ? "Linux"
            : "Other";
  const deviceType = /ipad|tablet/.test(source)
    ? "TABLET"
    : /iphone|ipod|android.*mobile|mobile/.test(source)
      ? "MOBILE"
      : userAgent
        ? "DESKTOP"
        : "UNKNOWN";
  return { browser, operatingSystem, deviceType };
}

function validatedSignals(
  input: LimitedDeviceSignals,
): LimitedDeviceSignals {
  const timezone = input.timezone.trim().slice(0, 80) || "UTC";
  const locale = input.locale.trim().slice(0, 35) || "und";
  const buckets = [
    "SMALL",
    "MEDIUM",
    "LARGE",
    "XLARGE",
    "UNKNOWN",
  ] as const;
  return {
    timezone,
    locale,
    screenSizeBucket: buckets.includes(input.screenSizeBucket)
      ? input.screenSizeBucket
      : "UNKNOWN",
  };
}

export async function resolveOrCreateTrustedDevice(input: {
  request: Request;
  recoveryId?: string;
  signals: LimitedDeviceSignals;
  ipAddress: string;
  userAgent: string;
}): Promise<ResolvedTrustedDevice> {
  await dbConnect();
  await TrustedDevice.init();
  const cookieToken = cookieTokenFromRequest(input.request);
  const recoveryId = safeRecoveryId(input.recoveryId);
  const cookieHash = cookieToken
    ? keyedTrialHash("trusted-cookie", cookieToken)
    : null;
  const recoveryHash = recoveryId
    ? keyedTrialHash("installation-recovery", recoveryId)
    : null;

  let device = cookieHash
    ? await TrustedDevice.findOne({
        trustedCookieHash: cookieHash,
        trustStatus: { $ne: "REVOKED" },
      }).select(
        "+installationIdHash +trustedCookieHash +deviceFingerprintHash +firstIpHash +recentIpHashes",
      )
    : null;
  if (!device && recoveryHash) {
    device = await TrustedDevice.findOne({
      installationIdHash: recoveryHash,
      trustStatus: { $ne: "REVOKED" },
    }).select(
      "+installationIdHash +trustedCookieHash +deviceFingerprintHash +firstIpHash +recentIpHashes",
    );
  }

  const signals = validatedSignals(input.signals);
  const profile = userAgentProfile(input.userAgent);
  const ipHash = keyedTrialHash("request-ip", input.ipAddress);
  let nextCookieToken: string | undefined;
  let nextRecoveryId = recoveryId ?? randomDeviceSecret();

  if (!device) {
    nextCookieToken = cookieToken ?? randomDeviceSecret();
    device = await TrustedDevice.create({
      installationIdHash: keyedTrialHash(
        "installation-recovery",
        nextRecoveryId,
      ),
      trustedCookieHash: keyedTrialHash(
        "trusted-cookie",
        nextCookieToken,
      ),
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      firstIpHash: ipHash,
      recentIpHashes: [ipHash],
      userAgentFamily: profile.browser,
      operatingSystemFamily: profile.operatingSystem,
      deviceType: profile.deviceType,
      timezone: signals.timezone,
      locale: signals.locale,
      screenSizeBucket: signals.screenSizeBucket,
      trustStatus: "PENDING",
    });
    device = await TrustedDevice.findById(device._id).select(
      "+installationIdHash +trustedCookieHash +deviceFingerprintHash +firstIpHash +recentIpHashes",
    );
    if (!device) {
      throw new HttpError(
        503,
        "DEVICE_BINDING_FAILED",
        "This browser could not be bound securely. Please try again.",
      );
    }
  } else {
    if (!cookieToken) {
      nextCookieToken = randomDeviceSecret();
      device.trustedCookieHash = keyedTrialHash(
        "trusted-cookie",
        nextCookieToken,
      );
    }
    if (!recoveryId) {
      nextRecoveryId = randomDeviceSecret();
      device.installationIdHash = keyedTrialHash(
        "installation-recovery",
        nextRecoveryId,
      );
    }
    device.lastSeenAt = new Date();
    device.userAgentFamily = profile.browser;
    device.operatingSystemFamily = profile.operatingSystem;
    device.deviceType = profile.deviceType;
    device.timezone = signals.timezone;
    device.locale = signals.locale;
    device.screenSizeBucket = signals.screenSizeBucket;
    device.recentIpHashes = [
      ...new Set([...(device.recentIpHashes ?? []), ipHash]),
    ].slice(-8);
  }

  device.deviceFingerprintHash = keyedTrialHash(
    "limited-device-fingerprint",
    [
      device._id.toString(),
      profile.browser,
      profile.operatingSystem,
      profile.deviceType,
      signals.timezone,
      signals.locale,
      signals.screenSizeBucket,
    ].join("|"),
  );
  await device.save();
  return {
    device,
    recoveryId: nextRecoveryId,
    cookieToken: nextCookieToken,
  };
}

export async function bindTrustedDeviceToAccount(input: {
  deviceId: string | Types.ObjectId;
  companyId: string | Types.ObjectId;
  userId: string | Types.ObjectId;
  session?: ClientSession;
}): Promise<void> {
  const deviceId = new Types.ObjectId(input.deviceId);
  const companyId = new Types.ObjectId(input.companyId);
  const userId = new Types.ObjectId(input.userId);
  const device = await TrustedDevice.findById(deviceId).session(
    input.session ?? null,
  );
  if (!device || device.trustStatus === "REVOKED") {
    throw new HttpError(
      409,
      "DEVICE_BINDING_REQUIRED",
      "Secure this browser before creating the company account.",
    );
  }

  if (!device.companyId) device.companyId = companyId;
  if (!device.userId) device.userId = userId;
  device.trustStatus = "TRUSTED";
  await device.save({ session: input.session });
}
