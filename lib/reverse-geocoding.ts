import { validateCoordinatePair } from "./location-coordinates";

export type ReverseGeocodingResult = {
  approximateAddress: string;
  provider: string;
};

export interface ReverseGeocodingProvider {
  reverseGeocode(
    latitude: number,
    longitude: number,
  ): Promise<ReverseGeocodingResult>;
}

type ProviderPayload = {
  formattedAddress?: unknown;
  display_name?: unknown;
  address?: unknown;
};

function configuredProviderUrl(): URL | null {
  const value = process.env.REVERSE_GEOCODING_PROVIDER_URL?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "REVERSE_GEOCODING_PROVIDER_URL must be an absolute URL.",
    );
  }
  if (
    url.protocol !== "https:" &&
    !(process.env.NODE_ENV !== "production" && url.protocol === "http:")
  ) {
    throw new Error(
      "The reverse-geocoding provider must use HTTPS in production.",
    );
  }
  return url;
}

export function reverseGeocodingConfigured(): boolean {
  try {
    return Boolean(
      configuredProviderUrl() &&
        process.env.REVERSE_GEOCODING_API_KEY?.trim(),
    );
  } catch {
    return false;
  }
}

export class HttpReverseGeocodingProvider
  implements ReverseGeocodingProvider
{
  async reverseGeocode(
    latitude: number,
    longitude: number,
  ): Promise<ReverseGeocodingResult> {
    const coordinates = validateCoordinatePair(latitude, longitude);
    const url = configuredProviderUrl();
    const apiKey = process.env.REVERSE_GEOCODING_API_KEY?.trim();
    if (!url || !apiKey) {
      throw new Error("Reverse geocoding is not configured.");
    }
    url.searchParams.set("latitude", String(coordinates.latitude));
    url.searchParams.set("longitude", String(coordinates.longitude));

    const response = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      throw new Error(
        response.status === 429
          ? "The reverse-geocoding provider rate limit was reached."
          : "The reverse-geocoding provider could not resolve this point.",
      );
    }
    const payload = (await response.json()) as ProviderPayload;
    const approximateAddress = [
      payload.formattedAddress,
      payload.display_name,
      payload.address,
    ].find(
      (value): value is string =>
        typeof value === "string" && value.trim().length > 0,
    );
    if (!approximateAddress) {
      throw new Error(
        "The reverse-geocoding provider returned no approximate address.",
      );
    }
    return {
      approximateAddress: approximateAddress.trim().slice(0, 500),
      provider: url.hostname,
    };
  }
}

export function configuredReverseGeocodingProvider(): ReverseGeocodingProvider {
  return new HttpReverseGeocodingProvider();
}

export function coordinateCacheBucket(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError("Coordinate cache values must be finite.");
  }
  return Math.round(value * 100_000) / 100_000;
}
