import { describe, expect, it } from "vitest";
import {
  COUNTRIES,
  COUNTRY_OPTIONS,
  COUNTRY_OPTIONS_LAUNCH_FIRST,
  getCountryName,
  getLaunchMarket,
  isLaunchMarket,
  isValidCountryCode,
  LAUNCH_MARKETS,
  normalizeCountryCode,
} from "../lib/countries";

describe("ISO country catalog", () => {
  it("contains all 249 ISO 3166-1 alpha-2 countries exactly once", () => {
    const codes = COUNTRIES.map(({ code }) => code);

    expect(COUNTRIES).toHaveLength(249);
    expect(new Set(codes)).toHaveProperty("size", 249);
    expect(codes.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
  });

  it("validates only canonical country codes and normalizes user input", () => {
    expect(isValidCountryCode("IN")).toBe(true);
    expect(isValidCountryCode("CA")).toBe(true);
    expect(isValidCountryCode("US")).toBe(true);
    expect(isValidCountryCode("BR")).toBe(true);
    expect(isValidCountryCode("us")).toBe(false);
    expect(isValidCountryCode("XX")).toBe(false);
    expect(isValidCountryCode(null)).toBe(false);
    expect(normalizeCountryCode(" us ")).toBe("US");
    expect(normalizeCountryCode("USA")).toBeUndefined();
    expect(getCountryName(" br ")).toBe("Brazil");
    expect(getCountryName("XX")).toBeUndefined();
  });

  it("maps India, Canada, and the United States to their launch billing data", () => {
    expect(LAUNCH_MARKETS).toEqual([
      {
        code: "IN",
        name: "India",
        billingRegion: "INDIA",
        currency: "INR",
        locale: "en-IN",
        currencySymbol: "₹",
      },
      {
        code: "CA",
        name: "Canada",
        billingRegion: "CANADA",
        currency: "CAD",
        locale: "en-CA",
        currencySymbol: "CA$",
      },
      {
        code: "US",
        name: "United States",
        billingRegion: "UNITED_STATES",
        currency: "USD",
        locale: "en-US",
        currencySymbol: "$",
      },
    ]);

    expect(getLaunchMarket("in")).toMatchObject({
      billingRegion: "INDIA",
      currency: "INR",
      locale: "en-IN",
    });
    expect(getLaunchMarket("CA")).toMatchObject({
      billingRegion: "CANADA",
      currency: "CAD",
      locale: "en-CA",
    });
    expect(getLaunchMarket("US")).toMatchObject({
      billingRegion: "UNITED_STATES",
      currency: "USD",
      locale: "en-US",
    });
  });

  it("keeps unsupported billing countries in the complete selector", () => {
    expect(getCountryName("BR")).toBe("Brazil");
    expect(isLaunchMarket("BR")).toBe(false);
    expect(getLaunchMarket("BR")).toBeUndefined();
  });

  it("places launch markets first without dropping or duplicating countries", () => {
    expect(COUNTRY_OPTIONS).toBe(COUNTRY_OPTIONS_LAUNCH_FIRST);
    expect(COUNTRY_OPTIONS_LAUNCH_FIRST.slice(0, 3)).toEqual([
      { code: "IN", name: "India" },
      { code: "CA", name: "Canada" },
      { code: "US", name: "United States" },
    ]);
    expect(COUNTRY_OPTIONS_LAUNCH_FIRST).toHaveLength(249);
    expect(
      new Set(COUNTRY_OPTIONS_LAUNCH_FIRST.map(({ code }) => code)).size,
    ).toBe(249);
  });
});
