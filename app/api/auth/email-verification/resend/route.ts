import { after } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import {
  EMAIL_VERIFICATION_GENERIC_MESSAGE,
  requestEmailVerification,
} from "@/lib/email-verification";
import {
  emailVerificationDevelopmentDiagnosticsEnabled,
} from "@/lib/email-verification-security";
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

const resendSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email()
      .max(254)
      .optional(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`email-verification-resend:${ipAddress}`, {
      limit: 5,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "email-verification-resend-ip",
      ipAddress,
      { limit: 5, windowMs: 60 * 60 * 1_000 },
    );

    const input = await readJson(request, resendSchema, 2_048);
    const session = await requireSession(request).catch(
      () => null,
    );
    const email = session?.email ?? input.email;
    if (email) {
      await assertDurableAuthRateLimit(
        "email-verification-resend-account",
        email,
        { limit: 3, windowMs: 60 * 60 * 1_000 },
      );
    }

    const issue = async () => {
      if (!email) return undefined;
      return requestEmailVerification({
        email,
        requestUrl: request.url,
        context: {
          ipAddress,
          userAgent: getUserAgent(request),
        },
      });
    };

    if (emailVerificationDevelopmentDiagnosticsEnabled()) {
      const result = await issue();
      return jsonSuccess(
        {
          message: EMAIL_VERIFICATION_GENERIC_MESSAGE,
          developmentVerifyUrl: result?.developmentVerifyUrl,
        },
        202,
      );
    }

    after(async () => {
      try {
        await issue();
      } catch (error) {
        console.error(
          "Deferred email verification request failed",
          error instanceof Error
            ? `${error.name}: ${error.message}`.slice(0, 500)
            : "Unknown deferred email verification error",
        );
      }
    });

    return jsonSuccess(
      { message: EMAIL_VERIFICATION_GENERIC_MESSAGE },
      202,
    );
  } catch (error) {
    if (error instanceof HttpError) return handleRouteError(error);

    console.error(
      "Email verification resend failed",
      error instanceof Error
        ? `${error.name}: ${error.message}`.slice(0, 500)
        : "Unknown email verification resend error",
    );
    return jsonSuccess(
      { message: EMAIL_VERIFICATION_GENERIC_MESSAGE },
      202,
    );
  }
}
