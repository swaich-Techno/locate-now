import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { canUseFeature } from "@/lib/entitlement-service";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  configuredReverseGeocodingProvider,
  coordinateCacheBucket,
  reverseGeocodingConfigured,
} from "@/lib/reverse-geocoding";
import { ReverseGeocodeCache } from "@/models/reverse-geocode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const coordinateSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

function cacheTtlHours() {
  const configured = Number(
    process.env.REVERSE_GEOCODING_CACHE_TTL_HOURS,
  );
  return Number.isFinite(configured) && configured >= 1 && configured <= 720
    ? Math.floor(configured)
    : 168;
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(
      `reverse-geocode:${session.companyId}:${session.id}:${ipAddress}`,
      { limit: 60, windowMs: 60 * 60 * 1_000 },
    );
    await assertDurableAuthRateLimit(
      "reverse-geocode",
      `${session.companyId}:${session.id}:${ipAddress}`,
      { limit: 60, windowMs: 60 * 60 * 1_000 },
    );
    const entitlement = await canUseFeature({
      companyId: session.companyId,
      featureKey: "COORDINATE_SEARCH",
    });
    if (!entitlement.allowed) {
      throw new HttpError(
        403,
        entitlement.code ?? "FEATURE_NOT_INCLUDED",
        entitlement.message,
      );
    }
    if (!reverseGeocodingConfigured()) {
      throw new HttpError(
        503,
        "REVERSE_GEOCODING_UNAVAILABLE",
        "Approximate address lookup is not configured.",
      );
    }
    const input = await readJson(request, coordinateSchema, 2_048);
    const latitudeBucket = coordinateCacheBucket(input.latitude);
    const longitudeBucket = coordinateCacheBucket(input.longitude);
    await dbConnect();
    const now = new Date();
    const cached = await ReverseGeocodeCache.findOne({
      latitudeBucket,
      longitudeBucket,
      expiresAt: { $gt: now },
    }).lean();
    if (cached) {
      return jsonSuccess({
        approximateAddress: cached.approximateAddress,
        latitude: input.latitude,
        longitude: input.longitude,
        notice: "Approximate address generated from coordinates",
        cached: true,
      });
    }

    let result;
    try {
      result =
        await configuredReverseGeocodingProvider().reverseGeocode(
          input.latitude,
          input.longitude,
        );
    } catch (error) {
      throw new HttpError(
        error instanceof Error && error.message.includes("rate limit")
          ? 429
          : 502,
        "REVERSE_GEOCODING_FAILED",
        error instanceof Error
          ? error.message
          : "The approximate address could not be generated.",
      );
    }
    const expiresAt = new Date(
      now.getTime() + cacheTtlHours() * 60 * 60 * 1_000,
    );
    await ReverseGeocodeCache.findOneAndUpdate(
      { latitudeBucket, longitudeBucket },
      {
        $set: {
          approximateAddress: result.approximateAddress,
          provider: result.provider,
          expiresAt,
        },
      },
      { upsert: true, new: true, runValidators: true },
    );
    return jsonSuccess({
      approximateAddress: result.approximateAddress,
      latitude: input.latitude,
      longitude: input.longitude,
      notice: "Approximate address generated from coordinates",
      cached: false,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
