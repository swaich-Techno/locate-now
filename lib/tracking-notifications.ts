import { createHash } from "node:crypto";
import { type ClientSession, Types } from "mongoose";
import {
  Notification,
  NotificationPreference,
  TRACKING_NOTIFICATION_EVENTS,
  User,
  type NotificationSeverity,
  type TrackingNotificationEvent,
  type TrackingNotificationPreferenceMap,
} from "../models/core";

export const DEFAULT_TRACKING_NOTIFICATION_PREFERENCES =
  Object.freeze<TrackingNotificationPreferenceMap>({
    LINK_OPENED: true,
    PERMISSION_GRANTED: true,
    FIRST_LOCATION: true,
    LOCATION_STALE: true,
    RECIPIENT_STOPPED: true,
    RECIPIENT_OFFLINE: true,
    EXPIRING_SOON: true,
    EXPIRED: true,
    LINK_REGENERATED: true,
    SUSPICIOUS_JUMP: true,
  });

export const EXPIRING_SOON_WINDOW_MS = 60 * 60 * 1_000;
export const SUSPICIOUS_JUMP_MIN_DISTANCE_METERS = 10_000;
export const SUSPICIOUS_JUMP_MIN_SPEED_METERS_PER_SECOND = 75;
export const SUSPICIOUS_JUMP_MAX_ACCURACY_METERS = 250;
export const SUSPICIOUS_JUMP_MIN_INTERVAL_SECONDS = 10;
export const SUSPICIOUS_JUMP_DEDUPE_WINDOW_MS = 15 * 60 * 1_000;

type LocationReading = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: Date;
};

export type SuspiciousJumpAssessment = {
  suspicious: boolean;
  adjustedDistanceMeters: number;
  impliedSpeedMetersPerSecond: number;
  reason:
    | "SUSPICIOUS"
    | "INSUFFICIENT_TIME"
    | "LOW_ACCURACY"
    | "SHORT_DISTANCE"
    | "PLAUSIBLE_SPEED";
};

function radians(value: number): number {
  return (value * Math.PI) / 180;
}

export function greatCircleDistanceMeters(
  first: Pick<LocationReading, "latitude" | "longitude">,
  second: Pick<LocationReading, "latitude" | "longitude">,
): number {
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const latitudeOne = radians(first.latitude);
  const latitudeTwo = radians(second.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeOne) *
      Math.cos(latitudeTwo) *
      Math.sin(longitudeDelta / 2) ** 2;
  return (
    earthRadiusMeters *
    2 *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

export function assessSuspiciousLocationJump(
  previous: LocationReading | null | undefined,
  current: LocationReading,
): SuspiciousJumpAssessment {
  if (
    !previous ||
    previous.accuracy > SUSPICIOUS_JUMP_MAX_ACCURACY_METERS ||
    current.accuracy > SUSPICIOUS_JUMP_MAX_ACCURACY_METERS
  ) {
    return {
      suspicious: false,
      adjustedDistanceMeters: 0,
      impliedSpeedMetersPerSecond: 0,
      reason: "LOW_ACCURACY",
    };
  }

  const intervalSeconds =
    (current.capturedAt.getTime() - previous.capturedAt.getTime()) / 1_000;
  if (
    !Number.isFinite(intervalSeconds) ||
    intervalSeconds < SUSPICIOUS_JUMP_MIN_INTERVAL_SECONDS
  ) {
    return {
      suspicious: false,
      adjustedDistanceMeters: 0,
      impliedSpeedMetersPerSecond: 0,
      reason: "INSUFFICIENT_TIME",
    };
  }

  const measuredDistance = greatCircleDistanceMeters(previous, current);
  const adjustedDistanceMeters = Math.max(
    0,
    measuredDistance - previous.accuracy - current.accuracy,
  );
  const impliedSpeedMetersPerSecond =
    adjustedDistanceMeters / intervalSeconds;

  if (adjustedDistanceMeters < SUSPICIOUS_JUMP_MIN_DISTANCE_METERS) {
    return {
      suspicious: false,
      adjustedDistanceMeters,
      impliedSpeedMetersPerSecond,
      reason: "SHORT_DISTANCE",
    };
  }
  if (
    impliedSpeedMetersPerSecond <
    SUSPICIOUS_JUMP_MIN_SPEED_METERS_PER_SECOND
  ) {
    return {
      suspicious: false,
      adjustedDistanceMeters,
      impliedSpeedMetersPerSecond,
      reason: "PLAUSIBLE_SPEED",
    };
  }
  return {
    suspicious: true,
    adjustedDistanceMeters,
    impliedSpeedMetersPerSecond,
    reason: "SUSPICIOUS",
  };
}

export function trackingNotificationPreferences(
  stored?: Partial<Record<TrackingNotificationEvent, boolean>> | null,
): TrackingNotificationPreferenceMap {
  return Object.fromEntries(
    TRACKING_NOTIFICATION_EVENTS.map((event) => [
      event,
      stored?.[event] !== false,
    ]),
  ) as TrackingNotificationPreferenceMap;
}

type TrackingNotificationCopy = {
  type: "TRACKING_STARTED" | "TRACKING_UPDATE" | "TRACKING_ENDED";
  severity: NotificationSeverity;
  title: string;
  message: string;
};

function quotedTitle(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  const safe = normalized || "this location request";
  return `“${safe.slice(0, 100)}”`;
}

export function trackingNotificationCopy(
  event: TrackingNotificationEvent,
  requestTitle: string,
): TrackingNotificationCopy {
  const title = quotedTitle(requestTitle);
  switch (event) {
    case "LINK_OPENED":
      return {
        type: "TRACKING_UPDATE",
        severity: "INFO",
        title: "Tracking link opened",
        message: `The recipient opened ${title}. No location is shared until permission is granted.`,
      };
    case "PERMISSION_GRANTED":
      return {
        type: "TRACKING_STARTED",
        severity: "SUCCESS",
        title: "Location permission active",
        message: `Location permission is active for ${title}.`,
      };
    case "FIRST_LOCATION":
      return {
        type: "TRACKING_STARTED",
        severity: "SUCCESS",
        title: "First location received",
        message: `The first validated location update arrived for ${title}.`,
      };
    case "LOCATION_STALE":
      return {
        type: "TRACKING_UPDATE",
        severity: "WARNING",
        title: "Location updates delayed",
        message: `Updates for ${title} are delayed. The phone may be in the background or have weak connectivity.`,
      };
    case "RECIPIENT_STOPPED":
      return {
        type: "TRACKING_ENDED",
        severity: "WARNING",
        title: "Recipient stopped sharing",
        message: `The recipient stopped sharing on their device for ${title}. The request remains open until the sender ends it or it expires.`,
      };
    case "RECIPIENT_OFFLINE":
      return {
        type: "TRACKING_UPDATE",
        severity: "WARNING",
        title: "Recipient appears offline",
        message: `No recent update has arrived for ${title}. Connectivity or background restrictions may be the cause.`,
      };
    case "EXPIRING_SOON":
      return {
        type: "TRACKING_UPDATE",
        severity: "WARNING",
        title: "Tracking request expiring soon",
        message: `${title} will expire within one hour.`,
      };
    case "EXPIRED":
      return {
        type: "TRACKING_ENDED",
        severity: "INFO",
        title: "Tracking request expired",
        message: `${title} expired and no longer accepts location updates.`,
      };
    case "LINK_REGENERATED":
      return {
        type: "TRACKING_UPDATE",
        severity: "INFO",
        title: "Tracking link replaced",
        message: `A replacement link was created for ${title}. The previous link no longer works.`,
      };
    case "SUSPICIOUS_JUMP":
      return {
        type: "TRACKING_UPDATE",
        severity: "WARNING",
        title: "Unusual location change",
        message: `An unusual location change was detected for ${title}. GPS readings can jump, so review the latest point before taking action.`,
      };
  }
}

export function trackingNotificationDedupeKey(input: {
  companyId: string;
  trackingRequestId: string;
  event: TrackingNotificationEvent;
  occurrenceKey: string;
}): string {
  const digest = createHash("sha256")
    .update(
      [
        input.companyId,
        input.trackingRequestId,
        input.event,
        input.occurrenceKey,
      ].join("\u001f"),
    )
    .digest("base64url");
  return `tracking:${input.event}:${digest}`;
}

export function suspiciousJumpOccurrenceKey(occurredAt: Date): string {
  const timestamp = occurredAt.getTime();
  if (!Number.isFinite(timestamp)) {
    throw new Error("A valid suspicious-jump occurrence time is required.");
  }
  return `window:${Math.floor(timestamp / SUSPICIOUS_JUMP_DEDUPE_WINDOW_MS)}`;
}

export type TrackingNotificationRequest = {
  _id: Types.ObjectId | string;
  companyId: Types.ObjectId | string;
  createdById: Types.ObjectId | string;
  publicId: string;
  title: string;
};

export async function emitTrackingNotification(input: {
  event: TrackingNotificationEvent;
  trackingRequest: TrackingNotificationRequest;
  occurrenceKey: string;
  occurredAt?: Date;
  session?: ClientSession;
}): Promise<{ eligibleUsers: number; created: number }> {
  const companyId = String(input.trackingRequest.companyId);
  const trackingRequestId = String(input.trackingRequest._id);
  if (
    !Types.ObjectId.isValid(companyId) ||
    !Types.ObjectId.isValid(trackingRequestId) ||
    !Types.ObjectId.isValid(String(input.trackingRequest.createdById))
  ) {
    return { eligibleUsers: 0, created: 0 };
  }
  const companyObjectId = new Types.ObjectId(companyId);
  const trackingRequestObjectId = new Types.ObjectId(trackingRequestId);

  const userQuery = User.find({
    companyId: companyObjectId,
    status: "ACTIVE",
    $or: [
      { _id: input.trackingRequest.createdById },
      { role: "COMPANY_ADMIN" },
    ],
  })
    .select("_id")
    .lean();
  if (input.session) userQuery.session(input.session);
  const users = await userQuery;
  if (users.length === 0) return { eligibleUsers: 0, created: 0 };

  const preferenceQuery = NotificationPreference.find({
    companyId: companyObjectId,
    userId: { $in: users.map((user) => user._id) },
  })
    .select("userId events")
    .lean();
  if (input.session) preferenceQuery.session(input.session);
  const storedPreferences = await preferenceQuery;
  const preferenceByUser = new Map(
    storedPreferences.map((preference) => [
      String(preference.userId),
      trackingNotificationPreferences(preference.events),
    ]),
  );
  const eligibleUsers = users.filter(
    (user) =>
      (preferenceByUser.get(String(user._id)) ??
        DEFAULT_TRACKING_NOTIFICATION_PREFERENCES)[input.event],
  );
  if (eligibleUsers.length === 0) {
    return { eligibleUsers: 0, created: 0 };
  }

  const copy = trackingNotificationCopy(
    input.event,
    input.trackingRequest.title,
  );
  const dedupeKey = trackingNotificationDedupeKey({
    companyId,
    trackingRequestId,
    event: input.event,
    occurrenceKey: input.occurrenceKey,
  });
  const occurredAt = input.occurredAt ?? new Date();
  const result = await Notification.bulkWrite(
    eligibleUsers.map((user) => ({
      updateOne: {
        filter: {
          companyId: companyObjectId,
          userId: user._id,
          dedupeKey,
        },
        update: {
          $setOnInsert: {
            companyId: companyObjectId,
            userId: user._id,
            type: copy.type,
            trackingEvent: input.event,
            trackingRequestId: trackingRequestObjectId,
            dedupeKey,
            severity: copy.severity,
            title: copy.title,
            message: copy.message,
            actionUrl: "/dashboard",
            readAt: null,
            metadata: {
              event: input.event,
              trackingRequestId,
              publicId: input.trackingRequest.publicId,
              occurredAt,
            },
            createdAt: occurredAt,
            updatedAt: occurredAt,
          },
        },
        upsert: true,
      },
    })),
    input.session ? { session: input.session } : undefined,
  );
  return {
    eligibleUsers: eligibleUsers.length,
    created: result.upsertedCount,
  };
}
