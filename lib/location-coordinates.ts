export type CoordinatePair = Readonly<{
  latitude: number;
  longitude: number;
}>;

export function validateCoordinatePair(
  latitude: number,
  longitude: number,
): CoordinatePair {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new RangeError("Latitude must be a finite number between -90 and 90.");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RangeError(
      "Longitude must be a finite number between -180 and 180.",
    );
  }
  return { latitude, longitude };
}

function toSixDecimalPlaces(value: number): string {
  const formatted = value.toFixed(6);
  return formatted === "-0.000000" ? "0.000000" : formatted;
}

export function formatCoordinatePair(
  latitude: number,
  longitude: number,
): string {
  const coordinates = validateCoordinatePair(latitude, longitude);
  return `${toSixDecimalPlaces(coordinates.latitude)}, ${toSixDecimalPlaces(
    coordinates.longitude,
  )}`;
}

export function googleMapsPointUrl(
  latitude: number,
  longitude: number,
): string {
  const coordinates = validateCoordinatePair(latitude, longitude);
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set(
    "query",
    `${toSixDecimalPlaces(coordinates.latitude)},${toSixDecimalPlaces(
      coordinates.longitude,
    )}`,
  );
  return url.toString();
}

export function googleMapsSatelliteUrl(
  latitude: number,
  longitude: number,
): string {
  const coordinates = validateCoordinatePair(latitude, longitude);
  const url = new URL("https://www.google.com/maps/@");
  url.searchParams.set("api", "1");
  url.searchParams.set("map_action", "map");
  url.searchParams.set(
    "center",
    `${toSixDecimalPlaces(coordinates.latitude)},${toSixDecimalPlaces(
      coordinates.longitude,
    )}`,
  );
  url.searchParams.set("zoom", "18");
  url.searchParams.set("basemap", "satellite");
  return url.toString();
}

function parseNumericPair(value: string): CoordinatePair | null {
  const match = value.match(
    /^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|\s)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/,
  );
  if (!match) return null;
  return validateCoordinatePair(Number(match[1]), Number(match[2]));
}

export function parseCoordinateInput(value: string): CoordinatePair {
  const input = value.trim();
  if (
    input.length === 0 ||
    input.length > 2_048 ||
    /[<>\u0000-\u001f]/u.test(input) ||
    /^javascript:/iu.test(input)
  ) {
    throw new RangeError(
      "Enter a latitude and longitude or a supported Google Maps coordinate URL.",
    );
  }

  const directPair = parseNumericPair(input);
  if (directPair) return directPair;

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new RangeError(
      "Enter coordinates as “40.712776, -74.005974” or use a supported Google Maps URL.",
    );
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    (hostname !== "google.com" && !hostname.endsWith(".google.com"))
  ) {
    throw new RangeError("Only HTTPS Google Maps coordinate URLs are supported.");
  }

  for (const key of ["query", "q", "ll", "center"]) {
    const candidate = url.searchParams.get(key);
    if (!candidate) continue;
    const parsed = parseNumericPair(candidate);
    if (parsed) return parsed;
  }

  const pathMatch = decodeURIComponent(url.pathname).match(
    /@([+-]?(?:\d+(?:\.\d+)?|\.\d+)),([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:,|\/|$)/u,
  );
  if (pathMatch) {
    return validateCoordinatePair(Number(pathMatch[1]), Number(pathMatch[2]));
  }

  throw new RangeError(
    "The Google Maps URL does not contain a supported latitude and longitude.",
  );
}
