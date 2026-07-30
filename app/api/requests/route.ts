import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { createTrackingAccessToken } from "@/lib/tracking-lifecycle";
import { AuditLog, LocationPing, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createRequestSchema = z
  .object({
    driverName: z.string().trim().min(2).max(100),
    driverPhone: z.string().trim().max(32).optional(),
    vehicleLabel: z.string().trim().max(60).optional(),
    title: z.string().trim().max(140).optional(),
    notes: z.string().trim().max(1_000).optional(),
    expiresInHours: z.number().int().min(1).max(168).default(24),
  })
  .strict();

async function billingGuard(companyId: string, key: string) {
  const billing = await import("@/lib/billing/service");
  const check = await billing.canCreateLocationRequest(companyId);
  if (!check.allowed) {
    throw new HttpError(
      402,
      check.code ?? "SUBSCRIPTION_LIMIT",
      check.reason ?? "Your plan does not allow another tracking request.",
      { upgradeUrl: "/dashboard/billing" },
    );
  }
  await billing.consumeLocationRequest(companyId, key);
}

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request);
    await dbConnect();

    const requests = await TrackingRequest.find({ companyId: session.companyId })
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();

    const ids = requests.map((item) => item._id);
    const latestRows = ids.length
      ? await LocationPing.aggregate([
          {
            $match: {
              companyId: new Types.ObjectId(session.companyId),
              trackingRequestId: { $in: ids },
            },
          },
          { $sort: { capturedAt: -1 } },
          {
            $group: {
              _id: "$trackingRequestId",
              latitude: { $first: "$latitude" },
              longitude: { $first: "$longitude" },
              accuracy: { $first: "$accuracy" },
              altitude: { $first: "$altitude" },
              heading: { $first: "$heading" },
              speed: { $first: "$speed" },
              capturedAt: { $first: "$capturedAt" },
              receivedAt: { $first: "$receivedAt" },
              queuedOffline: { $first: "$queuedOffline" },
            },
          },
        ])
      : [];
    const latestByRequest = new Map(
      latestRows.map((row) => [String(row._id), row]),
    );

    return jsonSuccess({
      requests: requests.map((item) => ({
        id: String(item._id),
        publicId: item.publicId,
        title: item.title,
        driverName: item.driverName,
        driverPhone: item.driverPhone ?? "",
        vehicleLabel: item.vehicleLabel ?? "",
        canManage:
          session.isCompanyAdmin ||
          String(item.createdById) === session.id,
        status: item.status,
        startsAt: item.startsAt,
        expiresAt: item.expiresAt,
        consentedAt: item.consentedAt ?? null,
        firstLocationAt: item.firstLocationAt ?? null,
        lastLocationAt: item.lastLocationAt ?? null,
        endedAt: item.endedAt ?? null,
        pingCount: item.pingCount,
        latestLocation: latestByRequest.get(String(item._id)) ?? null,
        createdAt: item.createdAt,
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  let createdId = "";
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`create-request:${session.companyId}:${ipAddress}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, createRequestSchema);
    await dbConnect();

    const { token, hash: accessTokenHash } = createTrackingAccessToken();
    const publicId = randomUUID();
    const startsAt = new Date();
    const expiresInHours = input.expiresInHours ?? 24;
    const expiresAt = new Date(
      startsAt.getTime() + expiresInHours * 60 * 60 * 1_000,
    );

    const record = await TrackingRequest.create({
      companyId: session.companyId,
      createdById: session.id,
      publicId,
      accessTokenHash,
      title: input.title || `${input.driverName} live location`,
      driverName: input.driverName,
      driverPhone: input.driverPhone || null,
      vehicleLabel: input.vehicleLabel || null,
      status: "CREATED",
      startsAt,
      expiresAt,
      notes: input.notes || null,
      pingCount: 0,
    });
    createdId = record._id.toString();

    await billingGuard(
      session.companyId,
      `location-request:${record._id.toString()}`,
    );

    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "TRACKING_REQUEST_CREATED",
      entityType: "TrackingRequest",
      entityId: record._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: { expiresAt, driverName: input.driverName },
    });

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ??
      new URL(request.url).origin;
    return jsonSuccess(
      {
        request: {
          id: record._id.toString(),
          title: record.title,
          status: record.status,
          expiresAt,
        },
        trackingUrl: `${origin}/track/${token}`,
      },
      201,
    );
  } catch (error) {
    if (createdId) {
      await TrackingRequest.deleteOne({ _id: createdId }).catch(() => undefined);
    }
    return handleRouteError(error);
  }
}
