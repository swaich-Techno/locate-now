import { describe, expect, it } from "vitest";
import {
  TRACKING_LANGUAGES,
  detectTrackingLanguage,
  trackingApiErrorKey,
  trackingCopy,
  trackingLocale,
} from "../lib/tracking-localization";

describe("recipient tracking localization", () => {
  it("detects each supported browser language and falls back safely", () => {
    expect(detectTrackingLanguage(["fr-CA", "en-US"])).toBe("fr");
    expect(detectTrackingLanguage(["es-MX"])).toBe("es");
    expect(detectTrackingLanguage(["hi-IN"])).toBe("hi");
    expect(detectTrackingLanguage(["pa-Guru-IN"])).toBe("pa");
    expect(detectTrackingLanguage(["de-DE", "ja-JP"])).toBe("en");
    expect(detectTrackingLanguage(undefined)).toBe("en");
  });

  it("provides complete copy and locale formatting for every language", () => {
    const englishKeys = Object.keys(trackingCopy.en).sort();

    expect(Object.keys(trackingCopy).sort()).toEqual(
      [...TRACKING_LANGUAGES].sort(),
    );
    for (const language of TRACKING_LANGUAGES) {
      expect(Object.keys(trackingCopy[language]).sort()).toEqual(englishKeys);
      expect(trackingCopy[language].permissionInstruction.length).toBeGreaterThan(
        20,
      );
      expect(trackingCopy[language].shareOnce.length).toBeGreaterThan(10);
      expect(trackingCopy[language].updatesDelivered(2)).toContain("2");
      expect(trackingLocale(language)).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
    }
  });

  it("keeps API errors localized by storing stable copy keys", () => {
    expect(
      trackingApiErrorKey("INVALID_TIMESTAMP", "deliveryError"),
    ).toBe("invalidTimestampError");
    expect(trackingApiErrorKey("RATE_LIMITED", "deliveryError")).toBe(
      "deliveryError",
    );
    expect(trackingApiErrorKey(undefined, "linkOpenError")).toBe(
      "linkOpenError",
    );
  });
});
