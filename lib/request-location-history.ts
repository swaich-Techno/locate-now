import { Types } from "mongoose";
import { z } from "zod";
import { HttpError } from "./http";

export const LOCATION_HISTORY_DEFAULT_LIMIT = 25;
export const LOCATION_HISTORY_MAX_LIMIT = 100;

type LocationHistoryCursorPayload = {
  capturedAt: string;
  id: string;
};

export type LocationHistoryQuery = {
  cursor?: {
    capturedAt: Date;
    id: Types.ObjectId;
  };
  from?: Date;
  to?: Date;
  limit: number;
};

export type SafeLocationHistoryItem = {
  id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  heading: number | null;
  speed: number | null;
  capturedAt: string;
  receivedAt: string;
  source: "BROWSER_GEOLOCATION";
  queuedOffline: boolean;
};

export type SafeRequestLocationContext = {
  id: string;
  publicId: string;
  title: string;
  driverName: string;
  driverPhone: string;
  vehicleLabel: string;
  jobNumber: string;
  reasonForLocation: string;
  requesterName: string;
  requesterDepartment: string;
  supportPhone: string;
  status: string;
  startsAt: string;
  expiresAt: string;
  consentedAt: string | null;
  firstLocationAt: string | null;
  lastLocationAt: string | null;
  endedAt: string | null;
  locationCount: number;
  pingCount: number;
  createdAt: string;
  latestLocation: Omit<SafeLocationHistoryItem, "id"> | null;
};

export type LocationHistoryPageResult<T> = {
  rows: T[];
  hasMore: boolean;
  nextCursor: string | null;
};

const querySchema = z
  .object({
    cursor: z.string().trim().min(1).max(500).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(LOCATION_HISTORY_MAX_LIMIT)
      .default(LOCATION_HISTORY_DEFAULT_LIMIT),
  })
  .strict()
  .refine(
    ({ from, to }) => !from || !to || from.getTime() <= to.getTime(),
    {
      message: "The start date must be before the end date.",
      path: ["from"],
    },
  );

function requiredDate(value: Date | string, field: string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new HttpError(
      500,
      "INVALID_LOCATION_DATA",
      `Stored ${field} data is invalid.`,
    );
  }
  return date;
}

function optionalIsoDate(value?: Date | string | null): string | null {
  return value == null ? null : requiredDate(value, "timestamp").toISOString();
}

function finiteNumber(value: number, field: string): number {
  if (!Number.isFinite(value)) {
    throw new HttpError(
      500,
      "INVALID_LOCATION_DATA",
      `Stored ${field} data is invalid.`,
    );
  }
  return value;
}

export function encodeLocationHistoryCursor(value: {
  capturedAt: Date | string;
  id: string | Types.ObjectId;
}): string {
  const payload: LocationHistoryCursorPayload = {
    capturedAt: requiredDate(value.capturedAt, "capturedAt").toISOString(),
    id: String(value.id),
  };
  if (!Types.ObjectId.isValid(payload.id)) {
    throw new HttpError(
      500,
      "INVALID_LOCATION_DATA",
      "Stored location identifier is invalid.",
    );
  }
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeLocationHistoryCursor(value: string): {
  capturedAt: Date;
  id: Types.ObjectId;
} {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<LocationHistoryCursorPayload>;
    const capturedAt = new Date(parsed.capturedAt ?? "");
    if (
      !Number.isFinite(capturedAt.getTime()) ||
      !Types.ObjectId.isValid(parsed.id ?? "")
    ) {
      throw new Error("Invalid cursor");
    }
    return {
      capturedAt,
      id: new Types.ObjectId(parsed.id),
    };
  } catch {
    throw new HttpError(
      422,
      "INVALID_LOCATION_CURSOR",
      "The location history cursor is invalid or expired.",
    );
  }
}

export function parseLocationHistoryQuery(
  searchParams: URLSearchParams,
): LocationHistoryQuery {
  const parsed = querySchema.safeParse({
    cursor: searchParams.get("cursor") || undefined,
    from: searchParams.get("from") || undefined,
    to: searchParams.get("to") || undefined,
    limit: searchParams.get("limit") || undefined,
  });
  if (!parsed.success) {
    throw new HttpError(
      422,
      "INVALID_LOCATION_QUERY",
      "Choose a valid location history range and page size.",
      parsed.error.flatten(),
    );
  }

  return {
    limit: parsed.data.limit,
    from: parsed.data.from,
    to: parsed.data.to,
    cursor: parsed.data.cursor
      ? decodeLocationHistoryCursor(parsed.data.cursor)
      : undefined,
  };
}

export function buildLocationHistoryFilter(input: {
  companyId: string | Types.ObjectId;
  requestId: string | Types.ObjectId;
  query: LocationHistoryQuery;
}): Record<string, unknown> {
  const filters: Array<Record<string, unknown>> = [];
  const capturedAt: { $gte?: Date; $lte?: Date } = {};
  if (input.query.from) capturedAt.$gte = input.query.from;
  if (input.query.to) capturedAt.$lte = input.query.to;
  if (Object.keys(capturedAt).length > 0) filters.push({ capturedAt });

  if (input.query.cursor) {
    filters.push({
      $or: [
        { capturedAt: { $lt: input.query.cursor.capturedAt } },
        {
          capturedAt: input.query.cursor.capturedAt,
          _id: { $lt: input.query.cursor.id },
        },
      ],
    });
  }

  return {
    companyId: input.companyId,
    trackingRequestId: input.requestId,
    ...(filters.length > 0 ? { $and: filters } : {}),
  };
}

export function paginateLocationHistoryRows<
  T extends { _id: unknown; capturedAt: Date | string },
>(rows: readonly T[], limit: number): LocationHistoryPageResult<T> {
  const hasMore = rows.length > limit;
  const pageRows = (hasMore ? rows.slice(0, limit) : [...rows]) as T[];
  const last = pageRows.at(-1);
  return {
    rows: pageRows,
    hasMore,
    nextCursor:
      hasMore && last
        ? encodeLocationHistoryCursor({
            capturedAt: last.capturedAt,
            id: String(last._id),
          })
        : null,
  };
}

export function serializeLocationHistoryItem(input: {
  _id: unknown;
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt: Date | string;
  receivedAt: Date | string;
  source: "BROWSER_GEOLOCATION";
  queuedOffline?: boolean | null;
}): SafeLocationHistoryItem {
  return {
    id: String(input._id),
    latitude: finiteNumber(input.latitude, "latitude"),
    longitude: finiteNumber(input.longitude, "longitude"),
    accuracy: finiteNumber(input.accuracy, "accuracy"),
    altitude:
      input.altitude == null
        ? null
        : finiteNumber(input.altitude, "altitude"),
    heading:
      input.heading == null ? null : finiteNumber(input.heading, "heading"),
    speed: input.speed == null ? null : finiteNumber(input.speed, "speed"),
    capturedAt: requiredDate(input.capturedAt, "capturedAt").toISOString(),
    receivedAt: requiredDate(input.receivedAt, "receivedAt").toISOString(),
    source: "BROWSER_GEOLOCATION",
    queuedOffline: input.queuedOffline ?? false,
  };
}

function serializeLatestLocation(input: {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt: Date | string;
  receivedAt: Date | string;
  source: "BROWSER_GEOLOCATION";
  queuedOffline?: boolean | null;
}): Omit<SafeLocationHistoryItem, "id"> {
  const serialized = serializeLocationHistoryItem({
    _id: "snapshot",
    ...input,
  });
  const { id: _id, ...safeSnapshot } = serialized;
  void _id;
  return safeSnapshot;
}

export function serializeRequestLocationContext(input: {
  _id: unknown;
  publicId: string;
  title: string;
  driverName: string;
  driverPhone?: string | null;
  vehicleLabel?: string | null;
  jobNumber?: string | null;
  reasonForLocation?: string | null;
  requesterName?: string | null;
  requesterDepartment?: string | null;
  supportPhone?: string | null;
  status: string;
  startsAt: Date | string;
  expiresAt: Date | string;
  consentedAt?: Date | string | null;
  firstLocationAt?: Date | string | null;
  lastLocationAt?: Date | string | null;
  endedAt?: Date | string | null;
  locationCount?: number | null;
  pingCount: number;
  createdAt: Date | string;
  latestLocation?: {
    latitude: number;
    longitude: number;
    accuracy: number;
    altitude?: number | null;
    heading?: number | null;
    speed?: number | null;
    capturedAt: Date | string;
    receivedAt: Date | string;
    source: "BROWSER_GEOLOCATION";
    queuedOffline?: boolean | null;
  } | null;
}): SafeRequestLocationContext {
  return {
    id: String(input._id),
    publicId: input.publicId,
    title: input.title,
    driverName: input.driverName,
    driverPhone: input.driverPhone ?? "",
    vehicleLabel: input.vehicleLabel ?? "",
    jobNumber: input.jobNumber ?? "",
    reasonForLocation: input.reasonForLocation ?? input.title,
    requesterName: input.requesterName ?? "",
    requesterDepartment: input.requesterDepartment ?? "",
    supportPhone: input.supportPhone ?? "",
    status: input.status,
    startsAt: requiredDate(input.startsAt, "startsAt").toISOString(),
    expiresAt: requiredDate(input.expiresAt, "expiresAt").toISOString(),
    consentedAt: optionalIsoDate(input.consentedAt),
    firstLocationAt: optionalIsoDate(input.firstLocationAt),
    lastLocationAt: optionalIsoDate(input.lastLocationAt),
    endedAt: optionalIsoDate(input.endedAt),
    locationCount: Math.max(0, input.locationCount ?? input.pingCount),
    pingCount: Math.max(0, input.pingCount),
    createdAt: requiredDate(input.createdAt, "createdAt").toISOString(),
    latestLocation: input.latestLocation
      ? serializeLatestLocation(input.latestLocation)
      : null,
  };
}
