import { afterEach, describe, expect, it } from "vitest";
import { assertSameOrigin, HttpError } from "../lib/http";

const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;

afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) {
    delete process.env.NEXT_PUBLIC_APP_URL;
  } else {
    process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
  }
});

function postRequest(
  headers: Record<string, string> = {},
  url = "https://locate-now.example/api/requests",
) {
  return new Request(url, { method: "POST", headers });
}

describe("request-origin validation", () => {
  it("accepts an exact same-origin browser request", () => {
    expect(() =>
      assertSameOrigin(
        postRequest({ origin: "https://locate-now.example" }),
      ),
    ).not.toThrow();
  });

  it("accepts a same-origin referrer when Origin is unavailable", () => {
    expect(() =>
      assertSameOrigin(
        postRequest({
          referer: "https://locate-now.example/dashboard?tab=requests",
        }),
      ),
    ).not.toThrow();
  });

  it("uses the configured public origin behind a trusted proxy", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://locate-now.vercel.app";

    expect(() =>
      assertSameOrigin(
        postRequest(
          {
            origin: "https://locate-now.vercel.app",
            "x-forwarded-host": "locate-now.vercel.app",
            "x-forwarded-proto": "https",
          },
          "http://internal:3000/api/requests",
        ),
      ),
    ).not.toThrow();
  });

  it("rejects a mutation with no Origin or Referer", () => {
    expect(() => assertSameOrigin(postRequest())).toThrowError(
      expect.objectContaining<HttpError>({
        code: "MISSING_REQUEST_ORIGIN",
        status: 403,
      }),
    );
  });

  it("rejects cross-origin and protocol-downgrade attempts", () => {
    for (const origin of [
      "https://attacker.example",
      "http://locate-now.example",
    ]) {
      expect(() =>
        assertSameOrigin(postRequest({ origin })),
      ).toThrowError(
        expect.objectContaining<HttpError>({
          code: "CROSS_ORIGIN_REQUEST",
          status: 403,
        }),
      );
    }
  });

  it("does not apply CSRF checks to safe methods", () => {
    expect(() =>
      assertSameOrigin(
        new Request("https://locate-now.example/api/status", {
          method: "GET",
        }),
      ),
    ).not.toThrow();
  });
});
