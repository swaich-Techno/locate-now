import { z } from "zod";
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
  confirmPasswordReset,
  PASSWORD_RESET_INVALID_MESSAGE,
} from "@/lib/password-reset";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const confirmSchema = z
  .object({
    token: z.string().trim().min(32).max(512),
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/[a-z]/, "Use at least one lowercase letter.")
      .regex(/[A-Z]/, "Use at least one uppercase letter.")
      .regex(/[0-9]/, "Use at least one number."),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`password-reset-confirm:${ipAddress}`, {
      limit: 10,
      windowMs: 15 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "password-reset-confirm-ip",
      ipAddress,
      { limit: 10, windowMs: 15 * 60 * 1_000 },
    );

    const input = await readJson(request, confirmSchema, 4_096);
    await assertDurableAuthRateLimit(
      "password-reset-confirm-token",
      input.token,
      { limit: 5, windowMs: 15 * 60 * 1_000 },
    );

    const completed = await confirmPasswordReset({
      token: input.token,
      password: input.password,
      context: {
        ipAddress,
        userAgent: getUserAgent(request),
      },
    });
    if (!completed) {
      throw new HttpError(
        400,
        "PASSWORD_RESET_INVALID",
        PASSWORD_RESET_INVALID_MESSAGE,
      );
    }

    return jsonSuccess({
      message:
        "Your password has been updated. Sign in again on every device.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
