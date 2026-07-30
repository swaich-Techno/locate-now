import { timingSafeEqual } from "node:crypto";
import { runBillingMaintenance } from "@/lib/billing/service";
import { dbConnect } from "@/lib/db";
import { handleRouteError, HttpError, jsonSuccess } from "@/lib/http";
import { TRACKING_OPEN_STATUSES } from "@/lib/tracking-delivery";
import { AuditLog, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function secureTextEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function authorizeCron(request: Request): void {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 24) {
    throw new HttpError(
      503,
      "CRON_NOT_CONFIGURED",
      "Scheduled maintenance is not configured.",
    );
  }

  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : "";
  if (!supplied || !secureTextEqual(supplied, secret)) {
    throw new HttpError(401, "INVALID_CRON_SECRET", "Unauthorized.");
  }
}

async function handler(request: Request) {
  try {
    authorizeCron(request);
    await dbConnect();
    const now = new Date();

    const billing = await runBillingMaintenance(now);
    const expired = await TrackingRequest.updateMany(
      {
        status: { $in: [...TRACKING_OPEN_STATUSES] },
        expiresAt: { $lte: now },
      },
      {
        $set: {
          status: "EXPIRED",
          endedAt: now,
        },
      },
    );

    await AuditLog.create({
      companyId: null,
      actorId: null,
      actorEmail: null,
      actorRole: null,
      action: "SYSTEM_MAINTENANCE_COMPLETED",
      entityType: "System",
      entityId: null,
      metadata: {
        billing,
        expiredTrackingRequests: expired.modifiedCount,
      },
    }).catch((error: unknown) => {
      console.error("Maintenance audit log failed", error);
    });

    return jsonSuccess({
      completedAt: now.toISOString(),
      billing,
      expiredTrackingRequests: expired.modifiedCount,
      locationPingCleanup: "MongoDB TTL index",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(request: Request) {
  return handler(request);
}

export async function POST(request: Request) {
  return handler(request);
}
