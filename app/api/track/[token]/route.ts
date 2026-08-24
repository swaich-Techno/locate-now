import { z } from "zod";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  isMongoDuplicateKey,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  TRACKING_RECIPIENT_ACTIONS,
  activeTrackingDeliveryMutation,
  recipientTrackingActionMutation,
} from "@/lib/tracking-delivery";
import {
  classifyTrackingAccessTokenHash,
  hashTrackingAccessToken,
  isTrackingAccessToken,
} from "@/lib/tracking-lifecycle";
import {
  assessSuspiciousLocationJump,
  emitTrackingNotification,
  suspiciousJumpOccurrenceKey,
} from "@/lib/tracking-notifications";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  serializeRecipientRequestContext,
  trackingSenderIsAvailable,
} from "@/lib/tracking-recipient-context";
import {
  AuditLog,
  BusinessVerification,
  Company,
  LocationPing,
  TrackingRequest,
  User,
  type TrackingRequestDocument,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pingSchema = z
  .object({
    deviceId: z.string().trim().min(8).max(128),
    clientEventId: z.string().uuid(),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracy: z.number().finite().positive().max(100_000),
    altitude: z.number().finite().nullable().optional(),
    heading: z.number().finite().min(0).max(360).nullable().optional(),
    speed: z.number().finite().min(0).nullable().optional(),
    capturedAt: z.number().finite(),
    queuedOffline: z.boolean().default(false),
    sequence: z.number().int().min(0).optional(),
  })
  .strict();

const recipientActionSchema = z
  .object({
    action: z.enum(TRACKING_RECIPIENT_ACTIONS),
    completionMode: z.literal("ONE_TIME").optional(),
    deviceId: z.string().trim().min(8).max(128),
    clientEventId: z.string().uuid(),
  })
  .strict()
  .refine(
    (value) =>
      value.completionMode === undefined || value.action === "STOP_SHARING",
    {
      message: "One-time completion is valid only when sharing stops.",
      path: ["completionMode"],
    },
  );

const TERMINAL_REQUEST_STATUSES = new Set([
  "CANCELLED",
  "ENDED_BY_SENDER",
  "COMPLETED",
  "ARCHIVED",
]);
const MAX_PAST_CLOCK_SKEW_MS = 24 * 60 * 60 * 1_000;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1_000;

function throwForUnavailableRecord(
  record: TrackingRequestDocument,
  accessTokenHash: string,
): void {
  if (
    classifyTrackingAccessTokenHash(record, accessTokenHash) === "REPLACED"
  ) {
    throw new HttpError(
      410,
      "LINK_REPLACED",
      "This tracking link was replaced. Ask the sender for the new link.",
    );
  }
  if (record.status === "EXPIRED") {
    throw new HttpError(410, "LINK_EXPIRED", "This tracking link has expired.");
  }
  if (TERMINAL_REQUEST_STATUSES.has(record.status)) {
    throw new HttpError(
      410,
      "LINK_CLOSED",
      record.status === "ENDED_BY_SENDER" || record.status === "CANCELLED"
        ? "This location request was ended by the sender."
        : "This tracking request has already ended.",
    );
  }
}

async function expireRequestIfNeeded(
  record: TrackingRequestDocument,
  accessTokenHash: string,
  request: Request,
): Promise<TrackingRequestDocument> {
  if (record.expiresAt.getTime() > Date.now()) return record;

  const database = await dbConnect();
  const expiredAt = new Date();
  let current: TrackingRequestDocument | null = null;
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const expired = await TrackingRequest.findOneAndUpdate(
        {
          _id: record._id,
          accessTokenHash,
          status: record.status,
          expiresAt: { $lte: expiredAt },
        },
        {
          $set: {
            status: "EXPIRED",
            endedAt: expiredAt,
          },
        },
        { new: true, session: transaction },
      ).select("+accessTokenHash +replacedAccessTokenHashes");

      if (!expired) {
        current = await TrackingRequest.findById(record._id)
          .select("+accessTokenHash +replacedAccessTokenHashes")
          .session(transaction);
        return;
      }

      await AuditLog.create(
        [
          {
            companyId: expired.companyId,
            actorId: null,
            actorEmail: null,
            actorRole: null,
            action: "TRACKING_REQUEST_EXPIRED",
            entityType: "TrackingRequest",
            entityId: expired._id.toString(),
            ipAddress: getClientIp(request),
            userAgent: getUserAgent(request),
            metadata: {
              previousStatus: record.status,
              expiresAt: expired.expiresAt,
              expiredAt,
              source: "PUBLIC_LINK_ACCESS",
            },
          },
        ],
        { session: transaction },
      );
      await emitTrackingNotification({
        event: "EXPIRED",
        trackingRequest: expired,
        occurrenceKey: `expires:${expired.expiresAt.toISOString()}`,
        occurredAt: expiredAt,
        session: transaction,
      });
      current = expired;
    });
  } finally {
    await transaction.endSession();
  }

  if (!current) {
    throw new HttpError(
      404,
      "LINK_NOT_FOUND",
      "This tracking link is invalid.",
    );
  }
  throwForUnavailableRecord(current, accessTokenHash);
  return current;
}

async function resolveRequest(token: string, request: Request) {
  if (!isTrackingAccessToken(token)) {
    throw new HttpError(404, "LINK_NOT_FOUND", "This tracking link is invalid.");
  }
  await dbConnect();
  const accessTokenHash = hashTrackingAccessToken(token);
  const record = await TrackingRequest.findOne({
    $or: [
      { accessTokenHash },
      { replacedAccessTokenHashes: accessTokenHash },
    ],
  }).select("+accessTokenHash +replacedAccessTokenHashes");
  if (!record) {
    throw new HttpError(404, "LINK_NOT_FOUND", "This tracking link is invalid.");
  }
  throwForUnavailableRecord(record, accessTokenHash);
  const currentRecord = await expireRequestIfNeeded(
    record,
    accessTokenHash,
    request,
  );
  const [company, verification] = await Promise.all([
    Company.findById(currentRecord.companyId)
      .select("name dataRetentionDays status")
      .lean(),
    currentRecord.isTest
      ? Promise.resolve(null)
      : BusinessVerification.findOne({ companyId: currentRecord.companyId })
          .select("legalBusinessName verificationStatus")
          .lean(),
  ]);
  if (
    !company ||
    !trackingSenderIsAvailable({
      isTest: currentRecord.isTest,
      companyStatus: company?.status,
      verificationStatus: verification?.verificationStatus,
    })
  ) {
    throw new HttpError(
      410,
      "SENDER_UNAVAILABLE",
      "This tracking request is no longer available.",
    );
  }
  return { record: currentRecord, company, verification };
}

async function markLinkOpened(
  record: TrackingRequestDocument,
  request: Request,
) {
  if (!["CREATED", "MESSAGE_SENT", "LINK_REPLACED"].includes(record.status)) {
    return record;
  }

  const database = await dbConnect();
  const openedAt = new Date();
  let current: TrackingRequestDocument = record;
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      const opened = await TrackingRequest.findOneAndUpdate(
        {
          _id: record._id,
          accessTokenHash: record.accessTokenHash,
          status: { $in: ["CREATED", "MESSAGE_SENT", "LINK_REPLACED"] },
          expiresAt: { $gt: openedAt },
        },
        {
          $set: {
            status: "LINK_OPENED",
            lastRecipientEvent: "LINK_OPENED",
            lastRecipientEventAt: openedAt,
          },
        },
        { new: true, session: transaction },
      );
      if (!opened) {
        const refreshed = await TrackingRequest.findById(record._id)
          .select("+accessTokenHash +replacedAccessTokenHashes")
          .session(transaction);
        if (!refreshed) {
          throw new HttpError(
            404,
            "LINK_NOT_FOUND",
            "This tracking link is invalid.",
          );
        }
        if (refreshed.accessTokenHash !== record.accessTokenHash) {
          throw new HttpError(
            410,
            "LINK_REPLACED",
            "This tracking link was replaced. Ask the sender for the new link.",
          );
        }
        if (refreshed.status === "EXPIRED") {
          throw new HttpError(
            410,
            "LINK_EXPIRED",
            "This tracking link has expired.",
          );
        }
        if (TERMINAL_REQUEST_STATUSES.has(refreshed.status)) {
          throw new HttpError(
            410,
            "LINK_CLOSED",
            "This location request was ended by the sender.",
          );
        }
        current = refreshed;
        return;
      }
      await AuditLog.create(
        [
          {
            companyId: record.companyId,
            actorId: null,
            actorEmail: null,
            actorRole: null,
            action: "TRACKING_REQUEST_LINK_OPENED",
            entityType: "TrackingRequest",
            entityId: record._id.toString(),
            ipAddress: getClientIp(request),
            userAgent: getUserAgent(request),
            metadata: { openedAt, tokenVersion: record.tokenVersion || 1 },
          },
        ],
        { session: transaction },
      );
      await emitTrackingNotification({
        event: "LINK_OPENED",
        trackingRequest: opened,
        occurrenceKey: `token-version:${opened.tokenVersion || 1}`,
        occurredAt: openedAt,
        session: transaction,
      });
      current = opened;
    });
  } finally {
    await transaction.endSession();
  }
  return current;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const ipAddress = getClientIp(request);
    const tokenHash = hashTrackingAccessToken(token);
    await Promise.all([
      assertDurableAuthRateLimit("tracking-get-ip", ipAddress, {
        limit: 600,
        windowMs: 60 * 60 * 1_000,
      }),
      assertDurableAuthRateLimit(
        "tracking-get-token",
        `${tokenHash}:${ipAddress}`,
        {
          limit: 120,
          windowMs: 60 * 60 * 1_000,
        },
      ),
    ]);
    const { record, company, verification } = await resolveRequest(
      token,
      request,
    );
    const requester = await User.findOne({
      _id: record.createdById,
      companyId: record.companyId,
    })
      .select("fullName")
      .lean();
    const openedRecord = await markLinkOpened(record, request);
    return jsonSuccess({
      request: serializeRecipientRequestContext(openedRecord, {
        companyName: company.name,
        legalBusinessName: verification?.legalBusinessName ?? null,
        verificationStatus: verification?.verificationStatus ?? null,
        fallbackRequesterName: requester?.fullName ?? null,
      }),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    const tokenHash = hashTrackingAccessToken(token);
    assertRateLimit(`track:${hashTrackingAccessToken(token)}:${ipAddress}`, {
      limit: 900,
      windowMs: 60 * 60 * 1_000,
    });
    await Promise.all([
      assertDurableAuthRateLimit("tracking-post-ip", ipAddress, {
        limit: 3_600,
        windowMs: 60 * 60 * 1_000,
      }),
      assertDurableAuthRateLimit(
        "tracking-post-token",
        `${tokenHash}:${ipAddress}`,
        {
          limit: 900,
          windowMs: 60 * 60 * 1_000,
        },
      ),
    ]);
    const input = await readJson(request, pingSchema);
    const currentTime = Date.now();
    if (
      input.capturedAt < currentTime - MAX_PAST_CLOCK_SKEW_MS ||
      input.capturedAt > currentTime + MAX_FUTURE_CLOCK_SKEW_MS
    ) {
      throw new HttpError(
        422,
        "INVALID_TIMESTAMP",
        "The location timestamp is outside the accepted window.",
      );
    }
    const { record, company } = await resolveRequest(token, request);
    if (record.status === "RECIPIENT_STOPPED") {
      throw new HttpError(
        409,
        "RECIPIENT_STOPPED",
        "Location sharing is stopped on this device. Restart sharing before sending another position.",
      );
    }
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + company.dataRetentionDays * 24 * 60 * 60 * 1_000,
    );
    const isPermissionActivation = !record.consentedAt;
    const isFirstLocation = !record.firstLocationAt;
    const suspiciousJump = assessSuspiciousLocationJump(
      record.latestLocation
        ? {
            latitude: record.latestLocation.latitude,
            longitude: record.latestLocation.longitude,
            accuracy: record.latestLocation.accuracy,
            capturedAt: record.latestLocation.capturedAt,
          }
        : null,
      {
        latitude: input.latitude,
        longitude: input.longitude,
        accuracy: input.accuracy,
        capturedAt: new Date(input.capturedAt),
      },
    );
    const database = await dbConnect();
    const transaction = await database.startSession();
    try {
      await transaction.withTransaction(async () => {
        await LocationPing.create(
          [
            {
              companyId: record.companyId,
              trackingRequestId: record._id,
              deviceId: input.deviceId,
              clientEventId: input.clientEventId,
              latitude: input.latitude,
              longitude: input.longitude,
              accuracy: input.accuracy,
              altitude: input.altitude ?? null,
              heading: input.heading ?? null,
              speed: input.speed ?? null,
              capturedAt: new Date(input.capturedAt),
              receivedAt: now,
              source: "BROWSER_GEOLOCATION",
              queuedOffline: input.queuedOffline,
              sequence: input.sequence ?? null,
              expiresAt,
            },
          ],
          { session: transaction },
        );

        const mutation = activeTrackingDeliveryMutation(record, now, {
          latitude: input.latitude,
          longitude: input.longitude,
          accuracy: input.accuracy,
          altitude: input.altitude ?? null,
          heading: input.heading ?? null,
          speed: input.speed ?? null,
          capturedAt: new Date(input.capturedAt),
          source: "BROWSER_GEOLOCATION",
          clientEventId: input.clientEventId,
          queuedOffline: input.queuedOffline ?? false,
        });
        const delivery = await TrackingRequest.updateOne(
          {
            ...mutation.filter,
            accessTokenHash: tokenHash,
          },
          mutation.update,
          { session: transaction },
        );
        if (delivery.modifiedCount !== 1) {
          throw new HttpError(
            410,
            "LINK_CLOSED",
            "This tracking request has already ended.",
          );
        }
        if (isPermissionActivation) {
          await emitTrackingNotification({
            event: "PERMISSION_GRANTED",
            trackingRequest: record,
            occurrenceKey: "initial-permission",
            occurredAt: now,
            session: transaction,
          });
        }
        if (isFirstLocation) {
          await emitTrackingNotification({
            event: "FIRST_LOCATION",
            trackingRequest: record,
            occurrenceKey: "first-location",
            occurredAt: now,
            session: transaction,
          });
        }
        if (suspiciousJump.suspicious) {
          await emitTrackingNotification({
            event: "SUSPICIOUS_JUMP",
            trackingRequest: record,
            occurrenceKey: suspiciousJumpOccurrenceKey(now),
            occurredAt: now,
            session: transaction,
          });
        }
      });
    } catch (error) {
      if (!isMongoDuplicateKey(error)) throw error;
      const persistedPing = await LocationPing.exists({
        companyId: record.companyId,
        trackingRequestId: record._id,
        clientEventId: input.clientEventId,
      });
      if (!persistedPing) throw error;
      return jsonSuccess({
        delivered: true,
        duplicate: true,
        clientEventId: input.clientEventId,
        receivedAt: now,
      });
    } finally {
      await transaction.endSession();
    }
    return jsonSuccess(
      {
        delivered: true,
        duplicate: false,
        clientEventId: input.clientEventId,
        receivedAt: now,
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    const tokenHash = hashTrackingAccessToken(token);
    assertRateLimit(
      `track-action:${tokenHash}:${ipAddress}`,
      {
        limit: 60,
        windowMs: 60 * 60 * 1_000,
      },
    );
    await Promise.all([
      assertDurableAuthRateLimit("tracking-patch-ip", ipAddress, {
        limit: 600,
        windowMs: 60 * 60 * 1_000,
      }),
      assertDurableAuthRateLimit(
        "tracking-patch-token",
        `${tokenHash}:${ipAddress}`,
        {
          limit: 60,
          windowMs: 60 * 60 * 1_000,
        },
      ),
    ]);
    const input = await readJson(request, recipientActionSchema);
    const { record } = await resolveRequest(token, request);
    const now = new Date();

    if (input.action === "STOP_SHARING") {
      if (input.completionMode === "ONE_TIME") {
        if (
          record.status === "LINK_OPENED" &&
          record.lastRecipientEvent === "RECIPIENT_SHARED_LOCATION_ONCE"
        ) {
          return jsonSuccess({
            status: "LINK_OPENED",
            completionMode: "ONE_TIME",
            duplicate: true,
            requestRemainsOpen: true,
          });
        }
        const database = await dbConnect();
        const transaction = await database.startSession();
        try {
          await transaction.withTransaction(async () => {
            const completedOnce = await TrackingRequest.findOneAndUpdate(
              {
                _id: record._id,
                status: "ACTIVE",
                accessTokenHash: tokenHash,
                expiresAt: { $gt: now },
              },
              {
                $set: {
                  status: "LINK_OPENED",
                  lastRecipientEvent: "RECIPIENT_SHARED_LOCATION_ONCE",
                  lastRecipientEventAt: now,
                  recipientStoppedAt: null,
                },
              },
              { new: true, session: transaction },
            );
            if (!completedOnce) {
              throw new HttpError(
                409,
                "REQUEST_STATE_CHANGED",
                "The request changed while the one-time location was completing. Refresh this page.",
              );
            }
            await AuditLog.create(
              [
                {
                  companyId: record.companyId,
                  actorId: null,
                  actorEmail: null,
                  actorRole: null,
                  action: "RECIPIENT_SHARED_LOCATION_ONCE",
                  entityType: "TrackingRequest",
                  entityId: record._id.toString(),
                  ipAddress,
                  userAgent: getUserAgent(request),
                  metadata: {
                    deviceId: input.deviceId,
                    clientEventId: input.clientEventId,
                    completionMode: "ONE_TIME",
                    requestRemainsOpen: true,
                  },
                },
              ],
              { session: transaction },
            );
          });
        } finally {
          await transaction.endSession();
        }
        return jsonSuccess({
          status: "LINK_OPENED",
          completionMode: "ONE_TIME",
          duplicate: false,
          requestRemainsOpen: true,
        });
      }
      if (record.status === "RECIPIENT_STOPPED") {
        return jsonSuccess({
          status: "RECIPIENT_STOPPED",
          duplicate: true,
          requestRemainsOpen: true,
        });
      }
      const transition = recipientTrackingActionMutation(
        record,
        input.action,
        now,
      );
      const database = await dbConnect();
      const transaction = await database.startSession();
      try {
        await transaction.withTransaction(async () => {
          const stopped = await TrackingRequest.findOneAndUpdate(
            {
              ...transition.filter,
              accessTokenHash: tokenHash,
            },
            transition.update,
            { new: true, session: transaction },
          );
          if (!stopped) {
            throw new HttpError(
              409,
              "REQUEST_STATE_CHANGED",
              "The request changed while sharing was stopping. Refresh this page.",
            );
          }
          await AuditLog.create(
            [
              {
                companyId: record.companyId,
                actorId: null,
                actorEmail: null,
                actorRole: null,
                action: "RECIPIENT_STOPPED_SHARING",
                entityType: "TrackingRequest",
                entityId: record._id.toString(),
                ipAddress,
                userAgent: getUserAgent(request),
                metadata: {
                  deviceId: input.deviceId,
                  clientEventId: input.clientEventId,
                  requestRemainsOpen: true,
                },
              },
            ],
            { session: transaction },
          );
          await emitTrackingNotification({
            event: "RECIPIENT_STOPPED",
            trackingRequest: stopped,
            occurrenceKey: input.clientEventId,
            occurredAt: now,
            session: transaction,
          });
        });
      } finally {
        await transaction.endSession();
      }
      return jsonSuccess({
        status: "RECIPIENT_STOPPED",
        duplicate: false,
        requestRemainsOpen: true,
      });
    }

    const restarting = ["RECIPIENT_STOPPED", "PERMISSION_DENIED"].includes(
      record.status,
    );
    if (
      record.status === "WAITING_FOR_PERMISSION" &&
      input.action === "START_SHARING"
    ) {
      return jsonSuccess({
        status: "WAITING_FOR_PERMISSION",
        duplicate: true,
        requestRemainsOpen: true,
      });
    }
    if (
      (input.action === "GRANT_PERMISSION" && record.status === "CONSENTED") ||
      (input.action === "DENY_PERMISSION" &&
        record.status === "PERMISSION_DENIED")
    ) {
      return jsonSuccess({
        status: record.status,
        duplicate: true,
        requestRemainsOpen: true,
      });
    }
    const transition = recipientTrackingActionMutation(
      record,
      input.action,
      now,
    );
    const database = await dbConnect();
    const transaction = await database.startSession();
    try {
      await transaction.withTransaction(async () => {
        const started = await TrackingRequest.findOneAndUpdate(
          {
            ...transition.filter,
            accessTokenHash: tokenHash,
          },
          transition.update,
          { new: true, session: transaction },
        );
        if (!started) {
          throw new HttpError(
            409,
            "REQUEST_STATE_CHANGED",
            "The request changed before location permission could be requested.",
          );
        }
        const actionName = {
          START_SHARING: restarting
            ? "RECIPIENT_RESTARTED_SHARING"
            : "RECIPIENT_WAITING_FOR_PERMISSION",
          GRANT_PERMISSION: "RECIPIENT_GRANTED_PERMISSION",
          DENY_PERMISSION: "RECIPIENT_DENIED_PERMISSION",
          STOP_SHARING: "RECIPIENT_STOPPED_SHARING",
        }[input.action];
        await AuditLog.create(
          [
            {
              companyId: record.companyId,
              actorId: null,
              actorEmail: null,
              actorRole: null,
              action: actionName,
              entityType: "TrackingRequest",
              entityId: record._id.toString(),
              ipAddress,
              userAgent: getUserAgent(request),
              metadata: {
                deviceId: input.deviceId,
                clientEventId: input.clientEventId,
              },
            },
          ],
          { session: transaction },
        );
      });
    } finally {
      await transaction.endSession();
    }
    const nextStatus = {
      START_SHARING: "WAITING_FOR_PERMISSION",
      GRANT_PERMISSION: "CONSENTED",
      DENY_PERMISSION: "PERMISSION_DENIED",
      STOP_SHARING: "RECIPIENT_STOPPED",
    }[input.action];
    return jsonSuccess({
      status: nextStatus,
      duplicate: false,
      requestRemainsOpen: true,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
