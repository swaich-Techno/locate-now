import { NextResponse } from "next/server";
import { type ZodType, ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

declare global {
  var __locateNowRateLimits: Map<string, RateLimitEntry> | undefined;
}

const rateLimits =
  globalThis.__locateNowRateLimits ?? new Map<string, RateLimitEntry>();
globalThis.__locateNowRateLimits = rateLimits;

export async function readJson<T>(
  request: Request,
  schema: ZodType<T>,
  maximumBytes = 32_768,
): Promise<T> {
  const contentType = request.headers.get("content-type")?.toLowerCase();
  if (contentType && !contentType.includes("application/json")) {
    throw new HttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Send this request as JSON.",
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
  }

  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }

  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      422,
      "VALIDATION_ERROR",
      "Check the highlighted fields and try again.",
      result.error.flatten(),
    );
  }

  return result.data;
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;

  const forwardedHost =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const allowedAppOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim();

  try {
    const requestOrigin = new URL(origin);
    const matchesHost =
      Boolean(forwardedHost) && requestOrigin.host === forwardedHost;
    const matchesConfiguredOrigin =
      Boolean(allowedAppOrigin) &&
      requestOrigin.origin === new URL(allowedAppOrigin as string).origin;

    if (matchesHost || matchesConfiguredOrigin) return;
  } catch {
    // Invalid origins are rejected below.
  }

  throw new HttpError(
    403,
    "CROSS_ORIGIN_REQUEST",
    "Cross-origin requests are not allowed.",
  );
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const value =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  return value.slice(0, 64);
}

export function getUserAgent(request: Request): string {
  return (request.headers.get("user-agent") ?? "unknown").slice(0, 500);
}

export function assertRateLimit(
  key: string,
  options: { limit: number; windowMs: number },
): void {
  const now = Date.now();
  const current = rateLimits.get(key);

  if (!current || current.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + options.windowMs });
  } else if (current.count >= options.limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((current.resetAt - now) / 1_000),
    );
    throw new HttpError(
      429,
      "RATE_LIMITED",
      "Too many attempts. Please wait and try again.",
      { retryAfterSeconds },
    );
  } else {
    current.count += 1;
  }

  if (rateLimits.size > 10_000) {
    for (const [entryKey, entry] of rateLimits) {
      if (entry.resetAt <= now) rateLimits.delete(entryKey);
      if (rateLimits.size <= 8_000) break;
    }
  }
}

export function jsonSuccess<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(
    { ok: true, data },
    {
      status,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof HttpError) {
    const response = NextResponse.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      },
      {
        status: error.status,
        headers: {
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );

    const details = error.details as
      | { retryAfterSeconds?: number }
      | undefined;
    if (error.status === 429 && details?.retryAfterSeconds) {
      response.headers.set("retry-after", String(details.retryAfterSeconds));
    }
    return response;
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Check the highlighted fields and try again.",
          details: error.flatten(),
        },
      },
      { status: 422, headers: { "cache-control": "no-store" } },
    );
  }

  if (isMongoDuplicateKey(error)) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "DUPLICATE_RECORD",
          message: "An account with these details already exists.",
        },
      },
      { status: 409, headers: { "cache-control": "no-store" } },
    );
  }

  console.error("Unhandled API error", error);
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong. Please try again.",
      },
    },
    { status: 500, headers: { "cache-control": "no-store" } },
  );
}

export function isMongoDuplicateKey(
  error: unknown,
): error is { code: 11000; keyPattern?: Record<string, number> } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}
