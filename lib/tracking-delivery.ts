type ActiveTrackingRecord = {
  _id: unknown;
  consentedAt?: Date | null;
  firstLocationAt?: Date | null;
};

export const TRACKING_DELIVERY_STATUSES = [
  "DRAFT",
  "CREATED",
  "MESSAGE_SENT",
  "LINK_REPLACED",
  "LINK_OPENED",
  "WAITING_FOR_PERMISSION",
  "ACTIVE",
  "LOCATION_STALE",
  "RECIPIENT_OFFLINE",
] as const;

export const TRACKING_OPEN_STATUSES = [
  ...TRACKING_DELIVERY_STATUSES,
  "RECIPIENT_STOPPED",
] as const;

export const TRACKING_RECIPIENT_ACTIONS = [
  "START_SHARING",
  "STOP_SHARING",
] as const;
export type TrackingRecipientAction =
  (typeof TRACKING_RECIPIENT_ACTIONS)[number];

export type TrackingLocationMutationInput = {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt: Date;
  source: "BROWSER_GEOLOCATION";
  clientEventId: string;
  queuedOffline: boolean;
};

export function activeTrackingDeliveryMutation(
  record: ActiveTrackingRecord,
  receivedAt: Date,
  location?: TrackingLocationMutationInput,
) {
  if (!Number.isFinite(receivedAt.getTime())) {
    throw new Error("A valid location receipt time is required.");
  }

  const latestLocation = location
    ? {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
        altitude: location.altitude ?? null,
        heading: location.heading ?? null,
        speed: location.speed ?? null,
        capturedAt: location.capturedAt,
        receivedAt,
        source: location.source,
        clientEventId: location.clientEventId,
        queuedOffline: location.queuedOffline,
      }
    : undefined;

  const setStage = {
    status: "ACTIVE" as const,
    consentedAt: { $ifNull: ["$consentedAt", receivedAt] },
    firstLocationAt: { $ifNull: ["$firstLocationAt", receivedAt] },
    lastLocationAt: receivedAt,
    lastRecipientEvent: "LOCATION_RECEIVED" as const,
    lastRecipientEventAt: receivedAt,
    pingCount: { $add: [{ $ifNull: ["$pingCount", 0] }, 1] },
    locationCount: { $add: [{ $ifNull: ["$locationCount", 0] }, 1] },
    ...(latestLocation
      ? {
          latestLocation: {
            $cond: [
              {
                $or: [
                  { $eq: [{ $type: "$latestLocation" }, "missing"] },
                  { $eq: ["$latestLocation", null] },
                  {
                    $lte: [
                      "$latestLocation.capturedAt",
                      latestLocation.capturedAt,
                    ],
                  },
                ],
              },
              latestLocation,
              "$latestLocation",
            ],
          },
        }
      : {}),
  };

  return {
    filter: {
      _id: record._id,
      status: { $in: [...TRACKING_DELIVERY_STATUSES] },
      expiresAt: { $gt: receivedAt },
    },
    update: [{ $set: setStage }],
  };
}

export function recipientTrackingActionMutation(
  record: { _id: unknown; status: string },
  action: TrackingRecipientAction,
  occurredAt: Date,
) {
  if (!Number.isFinite(occurredAt.getTime())) {
    throw new Error("A valid recipient event time is required.");
  }
  const restarting = record.status === "RECIPIENT_STOPPED";
  return {
    filter: {
      _id: record._id,
      status: { $in: [...TRACKING_OPEN_STATUSES] },
      expiresAt: { $gt: occurredAt },
    },
    update: {
      $set:
        action === "STOP_SHARING"
          ? {
              status: "RECIPIENT_STOPPED" as const,
              recipientStoppedAt: occurredAt,
              lastRecipientEvent: "RECIPIENT_STOPPED_SHARING" as const,
              lastRecipientEventAt: occurredAt,
            }
          : {
              status: "WAITING_FOR_PERMISSION" as const,
              lastRecipientEvent: restarting
                ? ("RECIPIENT_RESTARTED_SHARING" as const)
                : ("WAITING_FOR_PERMISSION" as const),
              lastRecipientEventAt: occurredAt,
              ...(restarting
                ? { recipientSharingResumedAt: occurredAt }
                : {}),
            },
    },
  };
}

export type TrackingDeliveryFailureDisposition =
  | "RETRY"
  | "DISCARD"
  | "TERMINAL";

const TERMINAL_DELIVERY_CODES = new Set([
  "LINK_NOT_FOUND",
  "LINK_CLOSED",
  "LINK_EXPIRED",
  "LINK_REPLACED",
  "COMPANY_UNAVAILABLE",
]);

export function classifyTrackingDeliveryFailure(
  status?: number,
  code?: string,
): TrackingDeliveryFailureDisposition {
  if (status === undefined) return "RETRY";
  if (status === 408 || status === 425 || status === 429 || status >= 500) {
    return "RETRY";
  }
  if (
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 410 ||
    (code !== undefined && TERMINAL_DELIVERY_CODES.has(code))
  ) {
    return "TERMINAL";
  }
  return "DISCARD";
}
