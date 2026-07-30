import { describe, expect, it } from "vitest";
import {
  formatCoordinatePair,
  googleMapsPointUrl,
  googleMapsSatelliteUrl,
  parseCoordinateInput,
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

  it("builds a satellite map URL without interpolating unsafe input", () => {
    const url = new URL(googleMapsSatelliteUrl(40.712776, -74.005974));
    expect(url.protocol).toBe("https:");
    expect(url.hostname).toBe("www.google.com");
    expect(url.searchParams.get("map_action")).toBe("map");
    expect(url.searchParams.get("center")).toBe("40.712776,-74.005974");
    expect(url.searchParams.get("basemap")).toBe("satellite");
  });

  it.each([
    ["40.712776, -74.005974", 40.712776, -74.005974],
    ["40.712776 -74.005974", 40.712776, -74.005974],
    [
      "https://www.google.com/maps/search/?api=1&query=40.712776%2C-74.005974",
      40.712776,
      -74.005974,
    ],
    [
      "https://maps.google.com/maps/@40.712776,-74.005974,16z",
      40.712776,
      -74.005974,
    ],
  ])("parses supported coordinate input %s", (input, latitude, longitude) => {
    expect(parseCoordinateInput(input)).toEqual({ latitude, longitude });
  });

  it.each([
    "",
    "40.712776",
    "91, 0",
    "0, 181",
    "javascript:alert(1)",
    "<script>40, -74</script>",
    "https://example.com/maps?q=40.7,-74",
    "http://www.google.com/maps?q=40.7,-74",
    "https://www.google.com/maps/place/New+York",
  ])("rejects unsupported or unsafe coordinate input %s", (input) => {
    expect(() => parseCoordinateInput(input)).toThrow(RangeError);
  });
});
