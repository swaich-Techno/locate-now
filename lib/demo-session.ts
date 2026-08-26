import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export const DEMO_SESSION_DURATION_MS = 15 * 60 * 1_000;
export const DEMO_MAX_LOCATION_UPDATES = 900;
export const DEMO_MAX_PAST_CLOCK_SKEW_MS = 15 * 60 * 1_000;
export const DEMO_MAX_FUTURE_CLOCK_SKEW_MS = 2 * 60 * 1_000;

export const DEMO_SESSION_STATUSES = [
  "CREATED",
  "OPENED",
  "CONSENT_REQUESTED",
  "LOCATION_RECEIVED",
  "DECLINED",
  "STOPPED",
  "ENDED",
  "EXPIRED",
  "ERROR",
] as const;

export type DemoSessionStatus = (typeof DEMO_SESSION_STATUSES)[number];

export const DEMO_OPEN_STATUSES: readonly DemoSessionStatus[] = [
  "CREATED",
  "OPENED",
  "CONSENT_REQUESTED",
  "LOCATION_RECEIVED",
];

export const DEMO_TERMINAL_STATUSES: readonly DemoSessionStatus[] = [
  "DECLINED",
  "STOPPED",
  "ENDED",
  "EXPIRED",
  "ERROR",
];

export const demoCreateSchema = z.object({}).strict();

export const demoSenderActionSchema = z
  .object({ action: z.literal("END") })
  .strict();

export const demoRecipientActionSchema = z
  .object({
    action: z.enum(["REQUEST_CONSENT", "DECLINE", "STOP"]),
    deviceId: z.string().uuid(),
  })
  .strict();

export const demoLocationSchema = z
  .object({
    deviceId: z.string().uuid(),
    clientEventId: z.string().uuid(),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracy: z.number().finite().positive().max(100_000),
    capturedAt: z.number().finite(),
  })
  .strict();

export type DemoRecipientAction = z.infer<
  typeof demoRecipientActionSchema
>["action"];

export function createDemoAccessToken(): string {
  return randomBytes(32).toString("base64url");
}
export function isDemoAccessToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function hashDemoAccessToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashDemoDeviceId(deviceId: string): string {
  return createHash("sha256").update(deviceId, "utf8").digest("hex");
}

export function demoSessionExpiresAt(now = new Date()): Date {
  return new Date(now.getTime() + DEMO_SESSION_DURATION_MS);
}

export function demoSessionIsExpired(
  expiresAt: Date,
  now = new Date(),
): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export function isTerminalDemoStatus(status: DemoSessionStatus): boolean {
  return DEMO_TERMINAL_STATUSES.includes(status);
}

export function demoRecipientActionAllowed(
  status: DemoSessionStatus,
  action: DemoRecipientAction,
): boolean {
  if (action === "REQUEST_CONSENT") {
    return ["CREATED", "OPENED", "CONSENT_REQUESTED", "LOCATION_RECEIVED"].includes(
      status,
    );
  }
  if (action === "DECLINE") {
    return ["CREATED", "OPENED", "CONSENT_REQUESTED"].includes(status);
  }
  return ["CONSENT_REQUESTED", "LOCATION_RECEIVED"].includes(status);
}

export function demoSenderEndAllowed(status: DemoSessionStatus): boolean {
  return DEMO_OPEN_STATUSES.includes(status);
}
