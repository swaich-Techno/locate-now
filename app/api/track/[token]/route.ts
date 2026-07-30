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
  AuditLog,
  Company,
  LocationPing,
  TrackingRequest,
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
    deviceId: z.string().trim().min(8).max(128),
    clientEventId: z.string().uuid(),
  })
  .strict();

const TERMINAL_REQUEST_STATUSES = new Set([
  "CANCELLED",
  "ENDED_BY_SENDER",
  "COMPLETED",
  "ARCHIVED",
]);
const MAX_PAST_CLOCK_SKEW_MS = 24 * 60 * 60 * 1_000;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1_000;

async function resolveRequest(token: string) {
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
  if (
    classifyTrackingAccessTokenHash(record, accessTokenHash) ===
      "REPLACED" ||
    record.status === "LINK_REPLACED"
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
  if (record.expiresAt.getTime() <= Date.now()) {
    record.status = "EXPIRED";
    record.endedAt = new Date();
    await record.save();
    throw new HttpError(410, "LINK_EXPIRED", "This tracking link has expired.");
  }
  return record;
}

async function markLinkOpened(
  record: TrackingRequestDocument,
  request: Request,
) {
  if (!["CREATED", "MESSAGE_SENT"].includes(record.status)) return record;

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
          status: { $in: ["CREATED", "MESSAGE_SENT"] },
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
    const record = await resolveRequest(token);
    const company = await Company.findById(record.companyId)
      .select("name dataRetentionDays status")
      .lean();
    if (!company || company.status === "SUSPENDED") {
      throw new HttpError(
        410,
        "COMPANY_UNAVAILABLE",
        "This tracking request is no longer available.",
      );
    }
    const openedRecord = await markLinkOpened(record, request);
    return jsonSuccess({
      request: {
        publicId: openedRecord.publicId,
        title: openedRecord.title,
        driverName: openedRecord.driverName,
        vehicleLabel: openedRecord.vehicleLabel ?? "",
        companyName: company.name,
        isTest: openedRecord.isTest,
        expiresAt: openedRecord.expiresAt,
        status: openedRecord.status,
      },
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
    assertRateLimit(`track:${hashTrackingAccessToken(token)}:${ipAddress}`, {
      limit: 900,
      windowMs: 60 * 60 * 1_000,
    });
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
    const record = await resolveRequest(token);
    if (record.status === "RECIPIENT_STOPPED") {
      throw new HttpError(
        409,
        "RECIPIENT_STOPPED",
        "Location sharing is stopped on this device. Restart sharing before sending another position.",
      );
    }
    const company = await Company.findById(record.companyId)
      .select("dataRetentionDays status")
      .lean();
    if (!company || company.status !== "ACTIVE") {
      throw new HttpError(
        410,
        "COMPANY_UNAVAILABLE",
        "This tracking request is no longer available.",
      );
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + company.dataRetentionDays * 24 * 60 * 60 * 1_000,
    );
    let createdPingId = "";
    try {
      const ping = await LocationPing.create({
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
      });
      createdPingId = ping._id.toString();
    } catch (error) {
      if (!isMongoDuplicateKey(error)) throw error;
      return jsonSuccess({
        delivered: true,
        duplicate: true,
        clientEventId: input.clientEventId,
        receivedAt: now,
      });
    }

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
    });
    const delivery = await TrackingRequest.updateOne(
      {
        ...mutation.filter,
        accessTokenHash: hashTrackingAccessToken(token),
      },
      mutation.update,
    );
    if (delivery.modifiedCount !== 1) {
      await LocationPing.deleteOne({ _id: createdPingId }).catch(
        () => undefined,
      );
      throw new HttpError(
        410,
        "LINK_CLOSED",
        "This tracking request has already ended.",
      );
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
    assertRateLimit(
      `track-action:${hashTrackingAccessToken(token)}:${ipAddress}`,
      {
      limit: 60,
      windowMs: 60 * 60 * 1_000,
      },
    );
    const input = await readJson(request, recipientActionSchema);
    const record = await resolveRequest(token);
    const now = new Date();

    if (input.action === "STOP_SHARING") {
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
      const stopped = await TrackingRequest.findOneAndUpdate(
        {
          ...transition.filter,
          accessTokenHash: hashTrackingAccessToken(token),
        },
        transition.update,
        { new: true },
      );
      if (!stopped) {
        throw new HttpError(
          409,
          "REQUEST_STATE_CHANGED",
          "The request changed while sharing was stopping. Refresh this page.",
        );
      }
      await AuditLog.create({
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
      });
      return jsonSuccess({
        status: "RECIPIENT_STOPPED",
        duplicate: false,
        requestRemainsOpen: true,
      });
    }

    const restarting = record.status === "RECIPIENT_STOPPED";
    if (record.status === "WAITING_FOR_PERMISSION") {
      return jsonSuccess({
        status: "WAITING_FOR_PERMISSION",
        duplicate: true,
        requestRemainsOpen: true,
      });
    }
    const transition = recipientTrackingActionMutation(
      record,
      input.action,
      now,
    );
    const started = await TrackingRequest.findOneAndUpdate(
      {
        ...transition.filter,
        accessTokenHash: hashTrackingAccessToken(token),
      },
      transition.update,
      { new: true },
    );
    if (!started) {
      throw new HttpError(
        409,
        "REQUEST_STATE_CHANGED",
        "The request changed before location permission could be requested.",
      );
    }
    await AuditLog.create({
      companyId: record.companyId,
      actorId: null,
      actorEmail: null,
      actorRole: null,
      action: restarting
        ? "RECIPIENT_RESTARTED_SHARING"
        : "RECIPIENT_WAITING_FOR_PERMISSION",
      entityType: "TrackingRequest",
      entityId: record._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: {
        deviceId: input.deviceId,
        clientEventId: input.clientEventId,
      },
    });
    return jsonSuccess({
      status: "WAITING_FOR_PERMISSION",
      duplicate: false,
      requestRemainsOpen: true,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
