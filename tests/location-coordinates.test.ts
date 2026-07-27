import { describe, expect, it } from "vitest";
import {
  formatCoordinatePair,
  googleMapsPointUrl,
  validateCoordinatePair,
} from "../lib/location-coordinates";

describe("location coordinate helpers", () => {
  it("accepts finite coordinates at the supported boundaries", () => {
    expect(validateCoordinatePair(0, 0)).toEqual({
      latitude: 0,
      longitude: 0,
    });
    expect(validateCoordinatePair(90, 180)).toEqual({
      latitude: 90,
      longitude: 180,
    });
    expect(validateCoordinatePair(-90, -180)).toEqual({
      latitude: -90,
      longitude: -180,
    });
  });

  it.each([
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [90.000001, 0],
    [-90.000001, 0],
    [0, Number.NaN],
    [0, Number.NEGATIVE_INFINITY],
    [0, 180.000001],
    [0, -180.000001],
  ])("rejects invalid latitude/longitude pair (%s, %s)", (latitude, longitude) => {
    expect(() => validateCoordinatePair(latitude, longitude)).toThrow(
      RangeError,
    );
  });

  it("formats a stable six-decimal coordinate pair", () => {
    expect(formatCoordinatePair(37.7749298, -122.4194158)).toBe(
      "37.774930, -122.419416",
    );
    expect(formatCoordinatePair(-0.0000001, -0)).toBe(
      "0.000000, 0.000000",
    );
  });

  it("builds a canonical HTTPS Google Maps point URL", () => {
    const result = googleMapsPointUrl(43.653226, -79.383184);
    const url = new URL(result);

    expect(url.protocol).toBe("https:");
    expect(url.hostname).toBe("www.google.com");
    expect(url.pathname).toBe("/maps/search/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("query")).toBe("43.653226,-79.383184");
    expect(result).toBe(
      "https://www.google.com/maps/search/?api=1&query=43.653226%2C-79.383184",
    );
  });
});
