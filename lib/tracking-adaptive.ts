export type AdaptiveTrackingReading = {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed?: number | null;
  capturedAt: number;
};

export const TRACKING_CADENCE = {
  fastMovementMs: 9_000,
  normalMovementMs: 15_000,
  stationaryMs: 45_000,
  fastMovementMinimumMeters: 20,
  normalMovementMinimumMeters: 10,
  significantAccuracyImprovementMeters: 10,
  firstReadingMaximumAccuracyMeters: 2_000,
} as const;

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

export function trackingDistanceMeters(
  first: Pick<AdaptiveTrackingReading, "latitude" | "longitude">,
  second: Pick<AdaptiveTrackingReading, "latitude" | "longitude">,
) {
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = toRadians(second.latitude - first.latitude);
  const longitudeDelta = toRadians(second.longitude - first.longitude);
  const firstLatitude = toRadians(first.latitude);
  const secondLatitude = toRadians(second.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return (
    2 *
    earthRadiusMeters *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

export function shouldDeliverTrackingReading(input: {
  current: AdaptiveTrackingReading;
  lastDelivered?: AdaptiveTrackingReading | null;
  reconnected?: boolean;
}) {
  const { current, lastDelivered, reconnected = false } = input;
  if (
    !Number.isFinite(current.latitude) ||
    !Number.isFinite(current.longitude) ||
    !Number.isFinite(current.accuracy) ||
    current.accuracy <= 0 ||
    !Number.isFinite(current.capturedAt)
  ) {
    return false;
  }
  if (!lastDelivered) {
    return (
      current.accuracy <= TRACKING_CADENCE.firstReadingMaximumAccuracyMeters
    );
  }
  if (reconnected) return true;

  const accuracyImprovement = lastDelivered.accuracy - current.accuracy;
  if (
    accuracyImprovement >=
      TRACKING_CADENCE.significantAccuracyImprovementMeters &&
    current.accuracy <= lastDelivered.accuracy * 0.8
  ) {
    return true;
  }

  const elapsedMs = Math.max(
    0,
    current.capturedAt - lastDelivered.capturedAt,
  );
  const distanceMeters = trackingDistanceMeters(lastDelivered, current);
  const speedMetersPerSecond =
    current.speed !== null &&
    current.speed !== undefined &&
    Number.isFinite(current.speed)
      ? current.speed
      : 0;

  if (speedMetersPerSecond >= 8 || distanceMeters >= 60) {
    return (
      elapsedMs >= TRACKING_CADENCE.fastMovementMs &&
      distanceMeters >= TRACKING_CADENCE.fastMovementMinimumMeters
    );
  }

  if (speedMetersPerSecond >= 1 || distanceMeters >= 10) {
    return (
      elapsedMs >= TRACKING_CADENCE.normalMovementMs &&
      distanceMeters >= TRACKING_CADENCE.normalMovementMinimumMeters
    );
  }

  return (
    elapsedMs >= TRACKING_CADENCE.stationaryMs &&
    distanceMeters < TRACKING_CADENCE.normalMovementMinimumMeters
  );
}
