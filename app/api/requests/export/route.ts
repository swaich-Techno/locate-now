import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { hasFeature } from "@/lib/billing/service";
import { dbConnect } from "@/lib/db";
import {
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
} from "@/lib/http";
import {
  AuditLog,
  LocationPing,
  TrackingRequest,
  TRACKING_REQUEST_STATUSES,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const exportFiltersSchema = z
  .object({
    status: z.enum(TRACKING_REQUEST_STATUSES).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine(
    ({ from, to }) => !from || !to || from.getTime() <= to.getTime(),
    "The start date must be before the end date.",
  );

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "number"
        ? String(value)
        : String(value);

  if (
    typeof value === "string" &&
    /^[=+\-@\t\r]/.test(text)
  ) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request);
    await dbConnect();

    if (!(await hasFeature(session.companyId, "csv_export"))) {
      throw new HttpError(
        403,
        "FEATURE_NOT_INCLUDED",
        "CSV export is not included in your current plan.",
        { upgradeUrl: "/dashboard/billing" },
      );
    }

    const url = new URL(request.url);
    const parsed = exportFiltersSchema.safeParse({
      status: url.searchParams.get("status") || undefined,
      from: url.searchParams.get("from") || undefined,
      to: url.searchParams.get("to") || undefined,
    });
    if (!parsed.success) {
      throw new HttpError(
        422,
        "INVALID_EXPORT_FILTERS",
        "Choose a valid date range and status.",
        parsed.error.flatten(),
      );
    }

    const createdAt: { $gte?: Date; $lte?: Date } = {};
    if (parsed.data.from) createdAt.$gte = parsed.data.from;
    if (parsed.data.to) createdAt.$lte = parsed.data.to;

    const query: Record<string, unknown> = {
      companyId: session.companyId,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
    };
    const requests = await TrackingRequest.find(query)
      .sort({ createdAt: -1 })
      .limit(5_000)
      .lean();

    const requestIds = requests.map((item) => item._id);
    const latestPings = requestIds.length
      ? await LocationPing.aggregate<{
          _id: unknown;
          latitude: number;
          longitude: number;
          accuracy: number;
          capturedAt: Date;
        }>([
          { $match: { trackingRequestId: { $in: requestIds } } },
          { $sort: { capturedAt: -1 } },
          {
            $group: {
              _id: "$trackingRequestId",
              latitude: { $first: "$latitude" },
              longitude: { $first: "$longitude" },
              accuracy: { $first: "$accuracy" },
              capturedAt: { $first: "$capturedAt" },
            },
          },
        ])
      : [];
    const latestByRequest = new Map(
      latestPings.map((ping) => [String(ping._id), ping]),
    );

    const header = [
      "Request ID",
      "Title",
      "Driver",
      "Phone",
      "Vehicle",
      "Status",
      "Started at",
      "Expires at",
      "Ended at",
      "Location pings",
      "Latest latitude",
      "Latest longitude",
      "Latest accuracy (m)",
      "Latest captured at",
      "Created at",
    ];
    const rows = requests.map((item) => {
      const latest = latestByRequest.get(item._id.toString());
      return [
        item.publicId,
        item.title,
        item.driverName,
        item.driverPhone ?? "",
        item.vehicleLabel ?? "",
        item.status,
        item.startsAt,
        item.expiresAt,
        item.endedAt ?? "",
        item.pingCount,
        latest?.latitude ?? "",
        latest?.longitude ?? "",
        latest?.accuracy ?? "",
        latest?.capturedAt ?? "",
        item.createdAt,
      ]
        .map(csvCell)
        .join(",");
    });
    const csv = `\uFEFF${header.map(csvCell).join(",")}\r\n${rows.join(
      "\r\n",
    )}\r\n`;

    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "TRACKING_REQUESTS_EXPORTED",
      entityType: "TrackingRequest",
      entityId: null,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: {
        rowCount: requests.length,
        status: parsed.data.status ?? null,
        from: parsed.data.from?.toISOString() ?? null,
        to: parsed.data.to?.toISOString() ?? null,
      },
    }).catch((error: unknown) => {
      console.error("CSV export audit log failed", error);
    });

    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="locate-now-requests-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
