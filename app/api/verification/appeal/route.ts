import { z } from "zod";
import { requireCompanySession } from "@/lib/auth";
import { appealBusinessVerification } from "@/lib/business/service";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
  readJson,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const appealSchema = z
  .object({
    reason: z.string().trim().min(20).max(2_000),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    assertRateLimit(`verification-appeal:${session.id}`, {
      limit: 3,
      windowMs: 24 * 60 * 60 * 1_000,
    });
    const input = await readJson(request, appealSchema);
    await dbConnect();
    return jsonSuccess(
      await appealBusinessVerification(
        session.companyId,
        input.reason,
        {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        },
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
