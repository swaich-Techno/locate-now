import type { FilterQuery } from "mongoose";
import {
  AuditLog,
  TrackingRequest,
  type TrackingRequestDocument,
  type TrackingRequestRecord,
} from "../models";
import { dbConnect } from "./db";
import { TRACKING_OPEN_STATUSES } from "./tracking-delivery";
import {
  emitTrackingNotification,
  EXPIRING_SOON_WINDOW_MS,
} from "./tracking-notifications";

export const DEFAULT_TRACKING_STALE_AFTER_SECONDS = 90;
export const DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS = 300;

const DEFAULT_MAINTENANCE_BATCH_SIZE = 40;
const MAX_MAINTENANCE_BATCH_SIZE = 200;

export type TrackingFreshnessStatus =
  | "ACTIVE"
  | "LOCATION_STALE"
  | "RECIPIENT_OFFLINE";

export type TrackingFreshnessThresholds = {
  staleAfterSeconds: number;
  offlineAfterSeconds: number;
};

function boundedSeconds(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    return fallback;
  }
  return parsed;
}

function maintenanceBatchSize(
  requested: number | undefined,
  environment: Record<string, string | undefined> = process.env,
): number {
  const configured = boundedSeconds(
    environment.TRACKING_MAINTENANCE_BATCH_SIZE,
    DEFAULT_MAINTENANCE_BATCH_SIZE,
    4,
    MAX_MAINTENANCE_BATCH_SIZE,
  );
  if (
    requested === undefined ||
    !Number.isInteger(requested) ||
    requested < 4
  ) {
    return configured;
  }
  return Math.min(MAX_MAINTENANCE_BATCH_SIZE, requested);
}

export function trackingFreshnessThresholds(
  environment: Record<string, string | undefined> = process.env,
): TrackingFreshnessThresholds {
  const staleAfterSeconds = boundedSeconds(
    environment.TRACKING_STALE_AFTER_SECONDS,
    DEFAULT_TRACKING_STALE_AFTER_SECONDS,
    30,
    3_600,
  );
  const configuredOffline = boundedSeconds(
    environment.TRACKING_OFFLINE_AFTER_SECONDS,
    DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS,
    60,
    86_400,
  );
  return {
    staleAfterSeconds,
    offlineAfterSeconds: Math.max(
      configuredOffline,
      staleAfterSeconds + 30,
    ),
  };
}

export function trackingFreshnessStatus(input: {
  now: Date;
  lastLocationAt: Date;
  thresholds?: TrackingFreshnessThresholds;
}): TrackingFreshnessStatus {
  const thresholds = input.thresholds ?? trackingFreshnessThresholds();
  const ageSeconds = Math.max(
    0,
    (input.now.getTime() - input.lastLocationAt.getTime()) / 1_000,
  );
  if (ageSeconds >= thresholds.offlineAfterSeconds) {
    return "RECIPIENT_OFFLINE";
  }
  if (ageSeconds >= thresholds.staleAfterSeconds) {
    return "LOCATION_STALE";
  }
  return "ACTIVE";
}

type MaintenanceEvent =
  | "EXPIRING_SOON"
  | "EXPIRED"
  | "RECIPIENT_OFFLINE"
  | "LOCATION_STALE";

type PhaseResult = {
  transitioned: boolean;
  notificationCreated: number;
  failed: boolean;
};

export async function refreshTrackingFreshness(input: {
  now?: Date;
  companyId?: string;
  limit?: number;
} = {}) {
  const now = input.now ?? new Date();
  const thresholds = trackingFreshnessThresholds();
  const staleAt = new Date(
    now.getTime() - thresholds.staleAfterSeconds * 1_000,
  );
  const offlineAt = new Date(
    now.getTime() - thresholds.offlineAfterSeconds * 1_000,
  );
  const companyFilter: FilterQuery<TrackingRequestRecord> = input.companyId
    ? { companyId: input.companyId }
    : {};
  const batchLimit = maintenanceBatchSize(input.limit);
  const perPhaseLimit = Math.max(1, Math.floor(batchLimit / 4));
  const database = await dbConnect();
  const notificationFields =
    "_id companyId createdById publicId title status expiresAt lastLocationAt expiringSoonNotifiedFor";

  async function applyCandidate(
    candidate: TrackingRequestDocument,
    event: MaintenanceEvent,
  ): Promise<PhaseResult> {
    const transaction = await database.startSession();
    try {
      let result: PhaseResult = {
        transitioned: false,
        notificationCreated: 0,
        failed: false,
      };
      await transaction.withTransaction(async () => {
        const commonFilter = {
          _id: candidate._id,
          status: candidate.status,
        };
        let updated: TrackingRequestDocument | null = null;

        if (event === "EXPIRED") {
          updated = await TrackingRequest.findOneAndUpdate(
            {
              ...commonFilter,
              expiresAt: { $lte: now },
            },
            { $set: { status: "EXPIRED", endedAt: now } },
            { new: true, session: transaction },
          );
        } else if (event === "RECIPIENT_OFFLINE") {
          updated = await TrackingRequest.findOneAndUpdate(
            {
              ...commonFilter,
              expiresAt: { $gt: now },
              lastLocationAt: candidate.lastLocationAt,
            },
            {
              $set: {
                status: "RECIPIENT_OFFLINE",
                lastRecipientEvent: "RECIPIENT_OFFLINE",
                lastRecipientEventAt: now,
              },
            },
            { new: true, session: transaction },
          );
        } else if (event === "LOCATION_STALE") {
          updated = await TrackingRequest.findOneAndUpdate(
            {
              ...commonFilter,
              expiresAt: { $gt: now },
              lastLocationAt: candidate.lastLocationAt,
            },
            { $set: { status: "LOCATION_STALE" } },
            { new: true, session: transaction },
          );
        } else {
          updated = await TrackingRequest.findOneAndUpdate(
            {
              ...commonFilter,
              expiresAt: candidate.expiresAt,
              expiringSoonNotifiedFor: { $ne: candidate.expiresAt },
            },
            {
              $set: {
                expiringSoonNotifiedFor: candidate.expiresAt,
              },
            },
            { new: true, session: transaction },
          );
        }
        if (!updated) return;

        const occurrenceKey =
          event === "EXPIRING_SOON" || event === "EXPIRED"
            ? `expires:${updated.expiresAt.toISOString()}`
            : `last-location:${updated.lastLocationAt?.toISOString() ?? "unknown"}`;
        await AuditLog.create(
          [
            {
              companyId: updated.companyId,
              actorId: null,
              actorEmail: null,
              actorRole: null,
              action:
                event === "EXPIRING_SOON"
                  ? "TRACKING_REQUEST_EXPIRING_SOON_NOTIFIED"
                  : `TRACKING_REQUEST_${event}`,
              entityType: "TrackingRequest",
              entityId: updated._id.toString(),
              metadata: {
                source: "SCHEDULED_MAINTENANCE",
                previousStatus: candidate.status,
                status: updated.status,
                expiresAt: updated.expiresAt,
                lastLocationAt: updated.lastLocationAt ?? null,
              },
            },
          ],
          { session: transaction },
        );
        const notification = await emitTrackingNotification({
          event,
          trackingRequest: updated,
          occurrenceKey,
          occurredAt: now,
          session: transaction,
        });
        result = {
          transitioned: event !== "EXPIRING_SOON",
          notificationCreated: notification.created,
          failed: false,
        };
      });
      return result;
    } catch (error) {
      console.error(
        `Tracking ${event.toLowerCase()} maintenance failed for ${candidate._id.toString()}.`,
        error,
      );
      return {
        transitioned: false,
        notificationCreated: 0,
        failed: true,
      };
    } finally {
      await transaction.endSession();
    }
  }

  async function runPhase(
    event: MaintenanceEvent,
    filter: FilterQuery<TrackingRequestRecord>,
    sort: Record<string, 1 | -1>,
  ) {
    const candidates = await TrackingRequest.find({
      ...companyFilter,
      ...filter,
    })
      .select(notificationFields)
      .sort(sort)
      .limit(perPhaseLimit);
    const results: PhaseResult[] = [];
    for (const candidate of candidates) {
      results.push(await applyCandidate(candidate, event));
    }
    return { candidates: candidates.length, results };
  }

  const expiredPhase = await runPhase(
    "EXPIRED",
    {
      status: { $in: [...TRACKING_OPEN_STATUSES] },
      expiresAt: { $lte: now },
    },
    { expiresAt: 1, _id: 1 },
  );
  const offlinePhase = await runPhase(
    "RECIPIENT_OFFLINE",
    {
      status: { $in: ["ACTIVE", "LOCATION_STALE"] },
      expiresAt: { $gt: now },
      lastLocationAt: { $ne: null, $lte: offlineAt },
    },
    { lastLocationAt: 1, _id: 1 },
  );
  const stalePhase = await runPhase(
    "LOCATION_STALE",
    {
      status: "ACTIVE",
      expiresAt: { $gt: now },
      lastLocationAt: { $ne: null, $lte: staleAt, $gt: offlineAt },
    },
    { lastLocationAt: 1, _id: 1 },
  );
  const expiringPhase = await runPhase(
    "EXPIRING_SOON",
    {
      status: { $in: [...TRACKING_OPEN_STATUSES] },
      expiresAt: {
        $gt: now,
        $lte: new Date(now.getTime() + EXPIRING_SOON_WINDOW_MS),
      },
      $or: [
        { expiringSoonNotifiedFor: null },
        {
          $expr: {
            $ne: ["$expiringSoonNotifiedFor", "$expiresAt"],
          },
        },
      ],
    },
    { expiresAt: 1, _id: 1 },
  );

  const allResults = [
    ...expiredPhase.results,
    ...offlinePhase.results,
    ...stalePhase.results,
    ...expiringPhase.results,
  ];
  const notificationFailures = allResults.filter(
    (result) => result.failed,
  ).length;

  return {
    expired: expiredPhase.results.filter((result) => result.transitioned)
      .length,
    stale: stalePhase.results.filter((result) => result.transitioned).length,
    offline: offlinePhase.results.filter((result) => result.transitioned)
      .length,
    thresholds,
    batch: {
      limit: batchLimit,
      perPhaseLimit,
      candidates: {
        expired: expiredPhase.candidates,
        stale: stalePhase.candidates,
        offline: offlinePhase.candidates,
        expiringSoon: expiringPhase.candidates,
      },
      hasMore: [
        expiredPhase,
        stalePhase,
        offlinePhase,
        expiringPhase,
      ].some((phase) => phase.candidates === perPhaseLimit),
    },
    notifications: {
      attempted: allResults.length,
      created: allResults.reduce(
        (count, result) => count + result.notificationCreated,
        0,
      ),
      failed: notificationFailures,
    },
  };
}
