import { Types } from "mongoose";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { canUseFeature } from "@/lib/entitlement-service";
import {
  assertRateLimit,
  getClientIp,
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import {
  buildLocationHistoryFilter,
  paginateLocationHistoryRows,
  parseLocationHistoryQuery,
  serializeLocationHistoryItem,
  serializeRequestLocationContext,
} from "@/lib/request-location-history";
import { canManageTrackingRequest } from "@/lib/tracking-lifecycle";
import { LocationPing, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUEST_CONTEXT_FIELDS = [
  "companyId",
  "createdById",
  "publicId",
  "title",
  "driverName",
  "driverPhone",
  "vehicleLabel",
  "jobNumber",
  "reasonForLocation",
  "requesterName",
  "requesterDepartment",
  "supportPhone",
  "status",
  "startsAt",
  "expiresAt",
  "consentedAt",
  "firstLocationAt",
  "lastLocationAt",
  "endedAt",
  "locationCount",
  "pingCount",
  "latestLocation",
  "createdAt",
].join(" ");

const SAFE_LOCATION_FIELDS = [
  "_id",
  "latitude",
  "longitude",
  "accuracy",
  "altitude",
  "heading",
  "speed",
  "capturedAt",
  "receivedAt",
  "source",
  "queuedOffline",
].join(" ");

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireVerifiedCompanySession(request);
    const { id } = await context.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new HttpError(
        404,
        "REQUEST_NOT_FOUND",
        "Tracking request not found.",
      );
    }

    assertRateLimit(
      `request-location-history:${session.companyId}:${session.id}:${getClientIp(request)}`,
      {
        limit: 180,
        windowMs: 5 * 60 * 1_000,
      },
    );

    await dbConnect();
    const trackingRequest = await TrackingRequest.findOne({
      _id: id,
      companyId: session.companyId,
    })
      .select(REQUEST_CONTEXT_FIELDS)
      .lean();
    if (!trackingRequest) {
      throw new HttpError(
        404,
        "REQUEST_NOT_FOUND",
        "Tracking request not found.",
      );
    }
    if (!canManageTrackingRequest(session, trackingRequest)) {
      throw new HttpError(
        403,
        "REQUEST_HISTORY_FORBIDDEN",
        "Only the request sender or a company administrator can view this location history.",
      );
    }
    const entitlement = await canUseFeature({
      companyId: session.companyId,
      featureKey: "ROUTE_TRAIL",
    });
    if (!entitlement.allowed) {
      throw new HttpError(
        403,
        entitlement.code ?? "FEATURE_NOT_INCLUDED",
        entitlement.message,
        {
          featureKey: entitlement.featureKey,
          upgradeUrl: "/dashboard/billing",
        },
      );
    }

    const query = parseLocationHistoryQuery(
      new URL(request.url).searchParams,
    );
    const filter = buildLocationHistoryFilter({
      companyId: session.companyId,
      requestId: id,
      query,
    });
    const rows = await LocationPing.find(filter)
      .select(SAFE_LOCATION_FIELDS)
      .sort({ capturedAt: -1, _id: -1 })
      .limit(query.limit + 1)
      .lean();

    const page = paginateLocationHistoryRows(rows, query.limit);

    return jsonSuccess({
      request: serializeRequestLocationContext(trackingRequest),
      locations: page.rows.map(serializeLocationHistoryItem),
      page: {
        hasMore: page.hasMore,
        limit: query.limit,
        nextCursor: page.nextCursor,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
