import {
  assertVerifiedEmail,
  requireCompanySession,
} from "@/lib/auth";
import { submitBusinessVerification } from "@/lib/business/service";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    assertVerifiedEmail(session);
    assertRateLimit(`verification-submit:${session.id}`, {
      limit: 5,
      windowMs: 60 * 60 * 1_000,
    });
    await dbConnect();
    const verification = await submitBusinessVerification(
      session.companyId,
      {
        id: session.id,
        email: session.email,
        role: session.role,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      },
    );
    return jsonSuccess(verification);
  } catch (error) {
    return handleRouteError(error);
  }
}
