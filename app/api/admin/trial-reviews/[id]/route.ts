import { z } from "zod";
import { requireSession } from "@/lib/auth";
import {
  ADMIN_TRIAL_APPEAL_ACTIONS,
  getAdminTrialAppealDetail,
  reviewTrialAppeal,
} from "@/lib/trial/appeal-service";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reviewSchema = z
  .object({
    action: z.enum(ADMIN_TRIAL_APPEAL_ACTIONS),
    reason: z.string().trim().max(2_000).optional(),
    internalNotes: z.string().trim().max(5_000).optional(),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(request, ["SUPER_ADMIN"]);
    const { id } = await context.params;
    return jsonSuccess(await getAdminTrialAppealDetail(id));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession(request, ["SUPER_ADMIN"]);
    const { id } = await context.params;
    const ipAddress = getClientIp(request);
    assertRateLimit(`admin-trial-appeal:${session.id}:${id}`, {
      limit: 60,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "admin-trial-appeal",
      session.id,
      { limit: 120, windowMs: 60 * 60 * 1_000 },
    );
    const input = await readJson(request, reviewSchema, 8_192);
    return jsonSuccess(
      await reviewTrialAppeal({
        appealId: id,
        action: input.action,
        reason: input.reason,
        internalNotes: input.internalNotes,
        actor: {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress,
          userAgent: getUserAgent(request),
        },
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
