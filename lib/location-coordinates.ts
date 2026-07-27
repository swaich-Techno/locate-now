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
