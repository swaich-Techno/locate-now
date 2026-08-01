import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS,
  DEFAULT_TRACKING_STALE_AFTER_SECONDS,
  trackingFreshnessStatus,
  trackingFreshnessThresholds,
} from "../lib/tracking-freshness";

describe("tracking freshness policy", () => {
  const now = new Date("2026-07-29T12:10:00.000Z");
  const thresholds = {
    staleAfterSeconds: 90,
    offlineAfterSeconds: 300,
  };

  it("keeps recent coordinates active", () => {
    expect(
      trackingFreshnessStatus({
        now,
        lastLocationAt: new Date("2026-07-29T12:09:00.001Z"),
        thresholds,
      }),
    ).toBe("ACTIVE");
  });

  it("marks delayed coordinates stale at the configured boundary", () => {
    expect(
      trackingFreshnessStatus({
        now,
        lastLocationAt: new Date("2026-07-29T12:08:30.000Z"),
        thresholds,
      }),
    ).toBe("LOCATION_STALE");
  });

  it("marks a recipient offline at the configured boundary", () => {
    expect(
      trackingFreshnessStatus({
        now,
        lastLocationAt: new Date("2026-07-29T12:05:00.000Z"),
        thresholds,
      }),
    ).toBe("RECIPIENT_OFFLINE");
  });

  it("uses bounded defaults and keeps offline later than stale", () => {
    expect(trackingFreshnessThresholds({})).toEqual({
      staleAfterSeconds: DEFAULT_TRACKING_STALE_AFTER_SECONDS,
      offlineAfterSeconds: DEFAULT_TRACKING_OFFLINE_AFTER_SECONDS,
    });
    expect(
      trackingFreshnessThresholds({
        TRACKING_STALE_AFTER_SECONDS: "600",
        TRACKING_OFFLINE_AFTER_SECONDS: "60",
      }),
    ).toEqual({
      staleAfterSeconds: 600,
      offlineAfterSeconds: 630,
    });
  });

  it("uses bounded CAS maintenance and keeps dashboard reads side-effect free", () => {
    const maintenance = readFileSync(
      new URL("../lib/tracking-freshness.ts", import.meta.url),
      "utf8",
    );
    const dashboardRoute = readFileSync(
      new URL("../app/api/requests/route.ts", import.meta.url),
      "utf8",
    );

    expect(maintenance).toContain("DEFAULT_MAINTENANCE_BATCH_SIZE");
    expect(maintenance).toContain(".limit(perPhaseLimit)");
    expect(maintenance).toContain("findOneAndUpdate");
    expect(maintenance).toContain("withTransaction");
    expect(maintenance).toContain("expiringSoonNotifiedFor");
    expect(dashboardRoute).not.toContain("refreshTrackingFreshness");
  });
});
