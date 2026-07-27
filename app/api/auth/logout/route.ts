import { clearSessionCookie, getSession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
} from "@/lib/http";
import { AuditLog } from "@/models";
import { clearTwoFactorChallengeCookie } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await getSession(request);
    await clearSessionCookie();
    await clearTwoFactorChallengeCookie();

    if (session) {
      await dbConnect();
      await AuditLog.create({
        companyId: session.companyId ?? null,
        actorId: session.id,
        actorEmail: session.email,
        actorRole: session.role,
        action: "USER_LOGGED_OUT",
        entityType: "User",
        entityId: session.id,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
        metadata: {},
      }).catch((error: unknown) => {
        console.error("Logout audit log failed", error);
      });
    }

    return jsonSuccess({ signedOut: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
