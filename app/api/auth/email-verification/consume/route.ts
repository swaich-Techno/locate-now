import { z } from "zod";
import {
  getSession,
  setSessionCookie,
  toSessionUser,
} from "@/lib/auth";
import {
  consumeEmailVerification,
  EMAIL_VERIFICATION_INVALID_MESSAGE,
} from "@/lib/email-verification";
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
import { assertDurableAuthRateLimit } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const consumeSchema = z
  .object({
    token: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`email-verification-consume:${ipAddress}`, {
      limit: 12,
      windowMs: 15 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "email-verification-consume-ip",
      ipAddress,
      { limit: 12, windowMs: 15 * 60 * 1_000 },
    );

    const input = await readJson(request, consumeSchema, 2_048);
    await assertDurableAuthRateLimit(
      "email-verification-consume-token",
      input.token,
      { limit: 5, windowMs: 15 * 60 * 1_000 },
    );

    const existingSession = await getSession(request);
    const user = await consumeEmailVerification({
      token: input.token,
      context: {
        ipAddress,
        userAgent: getUserAgent(request),
      },
    });
    if (!user) {
      throw new HttpError(
        400,
        "EMAIL_VERIFICATION_INVALID",
        EMAIL_VERIFICATION_INVALID_MESSAGE,
      );
    }

    let currentSessionRenewed = false;
    if (
      existingSession?.id === user._id.toString() &&
      existingSession.sessionVersion === user.sessionVersion &&
      existingSession.email === user.email
    ) {
      await setSessionCookie(
        toSessionUser(user, {
          method: existingSession.authMethod,
          authenticatedAt: existingSession.authenticatedAt,
          twoFactorVerifiedAt:
            existingSession.twoFactorVerifiedAt,
          sessionId: existingSession.sessionId,
        }),
      );
      currentSessionRenewed = true;
    }

    const response = jsonSuccess({
      message: "Your work email is verified.",
      signedInAsVerifiedUser: currentSessionRenewed,
      redirectTo:
        user.role === "SUPER_ADMIN"
          ? "/account/security"
          : "/dashboard/verification",
    });
    response.headers.set("cache-control", "no-store");
    response.headers.set("referrer-policy", "no-referrer");
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
