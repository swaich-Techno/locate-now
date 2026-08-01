import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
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
import {
  applyTrustedDeviceCookie,
  bindTrustedDeviceToAccount,
  resolveOrCreateTrustedDevice,
} from "@/lib/trial/device";
import {
  activateVerifiedCompanyTrial,
  TRIAL_REUSE_MESSAGE,
} from "@/lib/trial/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const activateTrialSchema = z
  .object({
    idempotencyKey: z.string().trim().min(16).max(200),
    recoveryId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .optional(),
    signals: z
      .object({
        timezone: z.string().trim().min(1).max(80),
        locale: z.string().trim().min(1).max(35),
        screenSizeBucket: z.enum([
          "SMALL",
          "MEDIUM",
          "LARGE",
          "XLARGE",
          "UNKNOWN",
        ]),
      })
      .strict(),
  })
  .strict();

export async function POST(request: Request) {
  let rotatedCookie: string | undefined;
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const ipAddress = getClientIp(request);
    assertRateLimit(`trial-activate:${session.companyId}:${ipAddress}`, {
      limit: 10,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "trial-activate-company",
      session.companyId,
      { limit: 10, windowMs: 60 * 60 * 1_000 },
    );
    await assertDurableAuthRateLimit(
      "trial-activate-ip",
      ipAddress,
      { limit: 20, windowMs: 60 * 60 * 1_000 },
    );
    const input = await readJson(request, activateTrialSchema, 4_096);
    const resolved = await resolveOrCreateTrustedDevice({
      request,
      recoveryId: input.recoveryId,
      signals: input.signals,
      ipAddress,
      userAgent: getUserAgent(request),
    });
    rotatedCookie = resolved.cookieToken;
    await bindTrustedDeviceToAccount({
      deviceId: resolved.device._id,
      companyId: session.companyId,
      userId: session.id,
    });

    const result = await activateVerifiedCompanyTrial({
      companyId: session.companyId,
      userId: session.id,
      trustedDeviceId: resolved.device._id.toString(),
      idempotencyKey: input.idempotencyKey,
      requestIp: ipAddress,
      userAgent: getUserAgent(request),
    });
    if (
      !result.decision.eligible &&
      !result.approvedByAppeal
    ) {
      const canAppeal = [
        "BLOCKED_PREVIOUS_TRIAL",
        "MANUAL_REVIEW",
      ].includes(result.decision.decision);
      throw new HttpError(
        409,
        result.decision.requiresManualReview
          ? "TRIAL_REVIEW_REQUIRED"
          : "TRIAL_ALREADY_USED",
        result.decision.decisionReason || TRIAL_REUSE_MESSAGE,
        {
          requiresManualReview:
            result.decision.requiresManualReview,
          canAppeal,
          appealUrl: canAppeal
            ? "/dashboard/trial-review"
            : undefined,
        },
      );
    }

    const response = jsonSuccess(
      {
        eligible: true,
        trial: {
          subscriptionId: result.subscription?._id.toString(),
          status: result.subscription?.status,
          trialEnd: result.subscription?.trialEnd,
        },
        recoveryId: resolved.recoveryId,
      },
      201,
    );
    if (rotatedCookie) {
      applyTrustedDeviceCookie(response, rotatedCookie);
    }
    return response;
  } catch (error) {
    const response = handleRouteError(error);
    if (rotatedCookie) {
      applyTrustedDeviceCookie(response, rotatedCookie);
    }
    return response;
  }
}
