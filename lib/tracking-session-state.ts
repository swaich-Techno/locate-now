import {
  trackingFreshnessThresholds,
  type TrackingFreshnessThresholds,
} from "./tracking-freshness";

export const TRACKING_SESSION_STATES = [
  "PENDING",
  "CONSENTED",
  "LIVE",
  "DELAYED",
  "OFFLINE",
  "ENDED",
  "EXPIRED",
  "DENIED",
] as const;

export type TrackingSessionState =
  (typeof TRACKING_SESSION_STATES)[number];

const ENDED_STATUSES = new Set([
  "ENDED_BY_SENDER",
  "COMPLETED",
  "CANCELLED",
  "ARCHIVED",
]);

export function trackingSessionState(input: {
  status: string;
  expiresAt: Date;
  consentedAt?: Date | null;
  lastLocationAt?: Date | null;
  latestReceivedAt?: Date | null;
  now?: Date;
  thresholds?: TrackingFreshnessThresholds;
}): TrackingSessionState {
  const now = input.now ?? new Date();
  if (input.status === "EXPIRED" || input.expiresAt.getTime() <= now.getTime()) {
    return "EXPIRED";
  }
  if (ENDED_STATUSES.has(input.status)) return "ENDED";
  if (input.status === "PERMISSION_DENIED") return "DENIED";
  if (input.status === "RECIPIENT_STOPPED") return "OFFLINE";

  const lastUpdate = input.latestReceivedAt ?? input.lastLocationAt;
  if (
    lastUpdate &&
    ["ACTIVE", "LOCATION_STALE", "RECIPIENT_OFFLINE"].includes(input.status)
  ) {
    const thresholds = input.thresholds ?? trackingFreshnessThresholds();
    const ageSeconds = Math.max(
      0,
      (now.getTime() - lastUpdate.getTime()) / 1_000,
    );
    if (ageSeconds > thresholds.offlineAfterSeconds) return "OFFLINE";
    if (ageSeconds > thresholds.staleAfterSeconds) return "DELAYED";
    return "LIVE";
  }

  if (input.status === "CONSENTED" || input.consentedAt) return "CONSENTED";
  return "PENDING";
}

export function lastUpdatedSeconds(
  value: Date | null | undefined,
  now = new Date(),
): number | null {
  if (!value) return null;
  return Math.max(0, Math.floor((now.getTime() - value.getTime()) / 1_000));
}
