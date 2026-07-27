import { z } from "zod";
import { after } from "next/server";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  PASSWORD_RESET_GENERIC_MESSAGE,
  requestPasswordReset,
} from "@/lib/password-reset";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`password-reset-request:${ipAddress}`, {
      limit: 5,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "password-reset-request-ip",
      ipAddress,
      { limit: 5, windowMs: 60 * 60 * 1_000 },
    );

    const input = await readJson(request, requestSchema, 4_096);
    await assertDurableAuthRateLimit(
      "password-reset-request-account",
      input.email,
      { limit: 3, windowMs: 60 * 60 * 1_000 },
    );

    const requestUrl = request.url;
    const userAgent = getUserAgent(request);
    after(async () => {
      try {
        await requestPasswordReset({
          email: input.email,
          requestUrl,
          context: { ipAddress, userAgent },
        });
      } catch (error) {
        console.error(
          "Deferred password reset request failed",
          error instanceof Error
            ? `${error.name}: ${error.message}`.slice(0, 500)
            : "Unknown deferred password reset error",
        );
      }
    });

    return jsonSuccess({ message: PASSWORD_RESET_GENERIC_MESSAGE }, 202);
  } catch (error) {
    if (error instanceof HttpError) return handleRouteError(error);

    console.error(
      "Password reset request failed",
      error instanceof Error
        ? `${error.name}: ${error.message}`.slice(0, 500)
        : "Unknown password reset request error",
    );
    return jsonSuccess({ message: PASSWORD_RESET_GENERIC_MESSAGE }, 202);
  }
}
