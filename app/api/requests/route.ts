import { randomUUID } from "node:crypto";
import { type ClientSession, type FilterQuery, Types } from "mongoose";
import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { BillingError } from "@/lib/billing/errors";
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
import { trackingFreshnessThresholds } from "@/lib/tracking-freshness";
import {
  lastUpdatedSeconds,
  trackingSessionState,
} from "@/lib/tracking-session-state";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  AuditLog,
  TRACKING_REQUEST_STATUSES,
  TrackingRequest,
  type TrackingRequestDocument,
  type TrackingRequestRecord,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createRequestSchema = z
  .object({
    driverName: z.string().trim().min(2).max(100),
    driverPhone: z.string().trim().max(32).optional(),
    vehicleLabel: z.string().trim().max(60).optional(),
    jobNumber: z.string().trim().max(80).optional(),
    reasonForLocation: z.string().trim().min(3).max(240).optional(),
    requesterDepartment: z.string().trim().max(100).optional(),
    supportPhone: z.string().trim().max(32).optional(),
    title: z.string().trim().max(140).optional(),
    notes: z.string().trim().max(1_000).optional(),
    expiresInHours: z.number().int().min(1).max(168).default(24),
  })
  .strict();

const listRequestSchema = z.object({
  cursor: z.string().trim().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  q: z.string().trim().max(80).optional(),
  status: z.enum(TRACKING_REQUEST_STATUSES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

type RequestCursor = { updatedAt: string; id: string };

function encodeCursor(value: RequestCursor): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeCursor(value: string): {
  updatedAt: Date;
  id: Types.ObjectId;
} {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<RequestCursor>;
    const updatedAt = new Date(parsed.updatedAt ?? "");
    if (
      !Number.isFinite(updatedAt.getTime()) ||
      !Types.ObjectId.isValid(parsed.id ?? "")
    ) {
      throw new Error("invalid cursor");
    }
    return { updatedAt, id: new Types.ObjectId(parsed.id) };
  } catch {
    throw new HttpError(
      422,
      "INVALID_CURSOR",
      "The request page cursor is invalid or expired.",
    );
  }
}

function escapedSearch(value: string): RegExp {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

async function billingGuard(
  companyId: string,
  key: string,
  session: ClientSession,
) {
  const billing = await import("@/lib/billing/service");
  try {
    await billing.consumeLocationRequest(companyId, key, {}, session);
  } catch (error) {
    if (!(error instanceof BillingError)) throw error;
    throw new HttpError(
      ["REQUEST_LIMIT_REACHED", "SUBSCRIPTION_INACTIVE"].includes(error.code)
        ? 402
        : error.status,
      error.code,
      error.message,
      { upgradeUrl: "/dashboard/billing" },
    );
  }
}

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request);
    await dbConnect();
    const url = new URL(request.url);
    const input = listRequestSchema.parse(
      Object.fromEntries(url.searchParams.entries()),
    );
    const filter: FilterQuery<TrackingRequestRecord> = {
      companyId: session.companyId,
    };
    if (input.status) filter.status = input.status;
    if (input.from || input.to) {
      filter.createdAt = {
        ...(input.from ? { $gte: input.from } : {}),
        ...(input.to ? { $lte: input.to } : {}),
      };
    }
    if (input.q) {
      const search = escapedSearch(input.q);
      filter.$or = [
        { driverName: search },
        { driverPhone: search },
        { vehicleLabel: search },
        { jobNumber: search },
        { reasonForLocation: search },
        { requesterName: search },
        { requesterDepartment: search },
        { title: search },
        { publicId: search },
      ];
    }
    if (input.cursor) {
      const cursor = decodeCursor(input.cursor);
      filter.$and = [
        {
          $or: [
            { updatedAt: { $lt: cursor.updatedAt } },
            { updatedAt: cursor.updatedAt, _id: { $lt: cursor.id } },
          ],
        },
      ];
    }

    const rows = await TrackingRequest.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(input.limit + 1)
      .lean();
    const hasMore = rows.length > input.limit;
    const requests = hasMore ? rows.slice(0, input.limit) : rows;
    const last = requests.at(-1);
    const now = new Date();
    const freshnessThresholds = trackingFreshnessThresholds();

    return jsonSuccess({
      requests: requests.map((item) => {
        const lastUpdate =
          item.latestLocation?.receivedAt ?? item.lastLocationAt ?? null;
        const sessionState = trackingSessionState({
          status: item.status,
          expiresAt: item.expiresAt,
          consentedAt: item.consentedAt,
          lastLocationAt: item.lastLocationAt,
          latestReceivedAt: item.latestLocation?.receivedAt,
          now,
          thresholds: freshnessThresholds,
        });
        return {
          id: String(item._id),
          publicId: item.publicId,
          title: item.title,
          driverName: item.driverName,
          driverPhone: item.driverPhone ?? "",
          vehicleLabel: item.vehicleLabel ?? "",
          jobNumber: item.jobNumber ?? "",
          reasonForLocation: item.reasonForLocation ?? item.title,
          requesterName: item.requesterName ?? "",
          requesterDepartment: item.requesterDepartment ?? "",
          supportPhone: item.supportPhone ?? "",
          canManage:
            session.isCompanyAdmin ||
            String(item.createdById) === session.id,
          status: item.status,
          sessionState,
          lastUpdatedSeconds: lastUpdatedSeconds(lastUpdate, now),
          lastKnownLocation:
            Boolean(item.latestLocation) && sessionState !== "LIVE",
          startsAt: item.startsAt,
          expiresAt: item.expiresAt,
          consentedAt: item.consentedAt ?? null,
          firstLocationAt: item.firstLocationAt ?? null,
          lastLocationAt: item.lastLocationAt ?? null,
          endedAt: item.endedAt ?? null,
          pingCount: item.pingCount,
          latestLocation: item.latestLocation
            ? {
                ...item.latestLocation,
                queuedOffline: item.latestLocation.queuedOffline ?? false,
              }
            : null,
          createdAt: item.createdAt,
        };
      }),
      page: {
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeCursor({
                updatedAt: last.updatedAt.toISOString(),
                id: String(last._id),
              })
            : null,
        limit: input.limit,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`create-request:${session.companyId}:${ipAddress}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "tracking-request-create",
      `${session.companyId}:${session.id}:${ipAddress}`,
      { limit: 30, windowMs: 60 * 60 * 1_000 },
    );
    const input = await readJson(request, createRequestSchema);
    const database = await dbConnect();
    const billing = await import("@/lib/billing/service");
    await billing.ensureBillingCatalog();

    const { token, hash: accessTokenHash } = createTrackingAccessToken();
    const publicId = randomUUID();
    const startsAt = new Date();
    const expiresInHours = input.expiresInHours ?? 24;
    const expiresAt = new Date(
      startsAt.getTime() + expiresInHours * 60 * 60 * 1_000,
    );

    const committed: { record: TrackingRequestDocument | null } = {
      record: null,
    };
    const transaction = await database.startSession();
    try {
      await transaction.withTransaction(async () => {
        const [created] = await TrackingRequest.create(
          [
            {
              companyId: session.companyId,
              createdById: session.id,
              publicId,
              accessTokenHash,
              title: input.title || `${input.driverName} live location`,
              driverName: input.driverName,
              driverPhone: input.driverPhone || null,
              vehicleLabel: input.vehicleLabel || null,
              jobNumber: input.jobNumber || null,
              reasonForLocation:
                input.reasonForLocation ||
                input.title ||
                `${input.driverName} dispatch coordination`,
              requesterName: session.fullName,
              requesterDepartment: input.requesterDepartment || null,
              supportPhone: input.supportPhone || null,
              status: "CREATED",
              startsAt,
              expiresAt,
              notes: input.notes || null,
              pingCount: 0,
            },
          ],
          { session: transaction },
        );
        await billingGuard(
          session.companyId,
          `location-request:${created._id.toString()}`,
          transaction,
        );
        await AuditLog.create(
          [
            {
              companyId: session.companyId,
              actorId: session.id,
              actorEmail: session.email,
              actorRole: session.role,
              action: "TRACKING_REQUEST_CREATED",
              entityType: "TrackingRequest",
              entityId: created._id.toString(),
              ipAddress,
              userAgent: getUserAgent(request),
              metadata: {
                expiresAt,
                driverName: input.driverName,
                jobNumber: input.jobNumber || null,
              },
            },
          ],
          { session: transaction },
        );
        committed.record = created;
      });
    } finally {
      await transaction.endSession();
    }
    if (!committed.record) {
      throw new HttpError(
        503,
        "REQUEST_CREATION_NOT_COMMITTED",
        "The tracking request could not be committed. No plan usage was consumed.",
      );
    }
    const record = committed.record;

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
    return handleRouteError(error);
  }
}
