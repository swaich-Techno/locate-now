import { createHash } from "node:crypto";
import { z } from "zod";
import { dbConnect } from "@/lib/db";
import { activeTrackingDeliveryMutation } from "@/lib/tracking-delivery";
import {
  assertRateLimit,
  getClientIp,
  handleRouteError,
  HttpError,
  isMongoDuplicateKey,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { Company, LocationPing, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pingSchema = z
  .object({
    deviceId: z.string().trim().min(8).max(128),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracy: z.number().finite().min(0).max(100_000),
    altitude: z.number().finite().nullable().optional(),
    heading: z.number().finite().min(0).max(360).nullable().optional(),
    speed: z.number().finite().min(0).nullable().optional(),
    capturedAt: z.number().finite(),
    queuedOffline: z.boolean().default(false),
    sequence: z.number().int().min(0).optional(),
  })
  .strict();

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function resolveRequest(token: string) {
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) {
    throw new HttpError(404, "LINK_NOT_FOUND", "This tracking link is invalid.");
  }
  await dbConnect();
  const record = await TrackingRequest.findOne({
    accessTokenHash: hashToken(token),
  });
  if (!record) {
    throw new HttpError(404, "LINK_NOT_FOUND", "This tracking link is invalid.");
  }
  if (record.status === "CANCELLED" || record.status === "COMPLETED") {
    throw new HttpError(
      410,
      "LINK_CLOSED",
      "This tracking request has already ended.",
    );
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    if (record.status !== "EXPIRED") {
      record.status = "EXPIRED";
      record.endedAt = new Date();
      await record.save();
    }
    throw new HttpError(410, "LINK_EXPIRED", "This tracking link has expired.");
  }
  return record;
}

export async function GET(
  _request: Request,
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
    return jsonSuccess({
      request: {
        title: record.title,
        driverName: record.driverName,
        vehicleLabel: record.vehicleLabel ?? "",
        companyName: company.name,
        isTest: record.isTest,
        expiresAt: record.expiresAt,
        status: record.status,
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
    const ipAddress = getClientIp(request);
    assertRateLimit(`track:${hashToken(token)}:${ipAddress}`, {
      limit: 180,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, pingSchema);
    if (Math.abs(Date.now() - input.capturedAt) > 30 * 24 * 60 * 60 * 1_000) {
      throw new HttpError(
        422,
        "INVALID_TIMESTAMP",
        "The location timestamp is outside the accepted window.",
      );
    }
    const record = await resolveRequest(token);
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
        latitude: input.latitude,
        longitude: input.longitude,
        accuracy: input.accuracy,
        altitude: input.altitude ?? null,
        heading: input.heading ?? null,
        speed: input.speed ?? null,
        capturedAt: new Date(input.capturedAt),
        receivedAt: now,
        queuedOffline: input.queuedOffline,
        sequence: input.sequence ?? null,
        expiresAt,
      });
      createdPingId = ping._id.toString();
    } catch (error) {
      if (!isMongoDuplicateKey(error)) throw error;
      return jsonSuccess({ delivered: true, duplicate: true, receivedAt: now });
    }

    const mutation = activeTrackingDeliveryMutation(record, now);
    const delivery = await TrackingRequest.updateOne(
      mutation.filter,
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
    return jsonSuccess({ delivered: true, receivedAt: now }, 201);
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
    const action = await readJson(
      request,
      z.object({ action: z.literal("COMPLETE") }).strict(),
    );
    const record = await resolveRequest(token);
    record.status = "COMPLETED";
    record.endedAt = new Date();
    await record.save();
    return jsonSuccess({ status: action.action });
  } catch (error) {
    return handleRouteError(error);
  }
}
