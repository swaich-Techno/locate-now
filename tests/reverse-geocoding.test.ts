import { afterEach, describe, expect, it, vi } from "vitest";
import {
  coordinateCacheBucket,
  HttpReverseGeocodingProvider,
  reverseGeocodingConfigured,
} from "../lib/reverse-geocoding";
import { ReverseGeocodeCache } from "../models/reverse-geocode";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("server-side reverse geocoding", () => {
  it("uses stable privacy-conscious coordinate cache buckets", () => {
    expect(coordinateCacheBucket(40.7127758)).toBe(40.71278);
    expect(coordinateCacheBucket(-74.0059742)).toBe(-74.00597);
    expect(() => coordinateCacheBucket(Number.NaN)).toThrow(/finite/);
  });

  it("stays disabled unless both HTTPS provider and API key exist", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "REVERSE_GEOCODING_PROVIDER_URL",
      "https://geo.example.test/reverse",
    );
    vi.stubEnv("REVERSE_GEOCODING_API_KEY", "");
    expect(reverseGeocodingConfigured()).toBe(false);
    vi.stubEnv("REVERSE_GEOCODING_API_KEY", "test-provider-key");
    expect(reverseGeocodingConfigured()).toBe(true);
    vi.stubEnv(
      "REVERSE_GEOCODING_PROVIDER_URL",
      "http://geo.example.test/reverse",
    );
    expect(reverseGeocodingConfigured()).toBe(false);
  });

  it("keeps the provider key server-side and accepts a bounded address", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv(
      "REVERSE_GEOCODING_PROVIDER_URL",
      "https://geo.example.test/reverse",
    );
    vi.stubEnv("REVERSE_GEOCODING_API_KEY", "secret-test-key");
    const fetchMock = vi.fn(async (_url: URL, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({
        authorization: "Bearer secret-test-key",
      });
      return new Response(
        JSON.stringify({ formattedAddress: "100 Market Street" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      new HttpReverseGeocodingProvider().reverseGeocode(
        40.712776,
        -74.005974,
      ),
    ).resolves.toEqual({
      approximateAddress: "100 Market Street",
      provider: "geo.example.test",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("defines unique cache and TTL indexes", () => {
    const indexes = ReverseGeocodeCache.schema.indexes();
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.latitudeBucket === 1 &&
          fields.longitudeBucket === 1 &&
          options.unique === true,
      ),
    ).toBe(true);
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.expiresAt === 1 && options.expireAfterSeconds === 0,
      ),
    ).toBe(true);
  });
});
