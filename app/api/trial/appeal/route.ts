import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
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
import {
  getCompanyTrialAppealView,
  submitTrialAppeal,
} from "@/lib/trial/appeal-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const submitSchema = z
  .object({
    decisionId: z.string().trim().length(24),
    reason: z.string().trim().min(40).max(2_000),
  })
  .strict();

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    return jsonSuccess(
      await getCompanyTrialAppealView(session.companyId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const ipAddress = getClientIp(request);
    assertRateLimit(
      `trial-appeal:${session.companyId}:${ipAddress}`,
      {
        limit: 3,
        windowMs: 24 * 60 * 60 * 1_000,
      },
    );
    await assertDurableAuthRateLimit(
      "trial-appeal-company",
      session.companyId,
      { limit: 3, windowMs: 24 * 60 * 60 * 1_000 },
    );
    const input = await readJson(request, submitSchema, 4_096);
    return jsonSuccess(
      await submitTrialAppeal({
        companyId: session.companyId,
        decisionId: input.decisionId,
        reason: input.reason,
        actor: {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress,
          userAgent: getUserAgent(request),
        },
      }),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
