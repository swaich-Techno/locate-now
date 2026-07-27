import { createHash } from "node:crypto";
import { z } from "zod";

export const ADMIN_TEST_TRACKING_EXPIRY_MINUTES = [
  15,
  60,
  240,
  1_440,
] as const;

export type AdminTestTrackingExpiryMinutes =
  (typeof ADMIN_TEST_TRACKING_EXPIRY_MINUTES)[number];

export const adminTestTrackingExpirySchema = z.union([
  z.literal(15),
  z.literal(60),
  z.literal(240),
  z.literal(1_440),
]);

export const adminTestTrackingPostSchema = z
  .object({
    driverName: z.string().trim().min(2).max(100),
    driverPhone: z.string().trim().max(32).optional(),
    vehicleLabel: z.string().trim().max(60).optional(),
    title: z.string().trim().max(140).optional(),
    expiresInMinutes: adminTestTrackingExpirySchema.default(60),
  })
  .strict();

export const adminTestTrackingPatchSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-f\d]{24}$/i, "A valid test tracking request ID is required."),
    action: z.literal("COMPLETE"),
  })
  .strict();

export const adminTestTrackingIdSchema = z
  .string()
  .trim()
  .regex(/^[a-f\d]{24}$/i, "A valid test tracking request ID is required.");

export function hashAdminTestTrackingToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function adminTestTrackingExpiresAt(
  expiresInMinutes: AdminTestTrackingExpiryMinutes,
  startsAt = new Date(),
): Date {
  const minutes = adminTestTrackingExpirySchema.parse(expiresInMinutes);
  if (!Number.isFinite(startsAt.getTime())) {
    throw new Error("A valid tracking start time is required.");
  }
  return new Date(startsAt.getTime() + minutes * 60_000);
}

function validOrigin(rawUrl: string, production: boolean): string | null {
  try {
    const url = new URL(rawUrl);
    const allowedProtocol =
      url.protocol === "https:" ||
      (!production && url.protocol === "http:");
    if (!allowedProtocol || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function resolveAdminTestTrackingOrigin(request: Request): string {
  const production = process.env.NODE_ENV === "production";
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (configured) {
    const origin = validOrigin(configured, production);
    if (origin) return origin;
  }

  if (production) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL must be configured as a valid HTTPS origin before creating test tracking links.",
    );
  }

  const requestOrigin = validOrigin(request.url, false);
  if (!requestOrigin) {
    throw new Error("The request URL does not contain a valid application origin.");
  }
  return requestOrigin;
}
