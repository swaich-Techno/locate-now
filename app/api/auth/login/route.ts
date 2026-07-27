import { z } from "zod";
import {
  authenticateCredentials,
  setSessionCookie,
  toSessionUser,
} from "@/lib/auth";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { roleAwarePostLoginPath } from "@/lib/oauth";
import { AuditLog } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1).max(128),
    next: z.string().max(500).optional(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`login:${ipAddress}`, {
      limit: 10,
      windowMs: 15 * 60 * 1_000,
    });
    const input = await readJson(request, loginSchema);
    const user = await authenticateCredentials(input.email, input.password);
    const session = toSessionUser(user, { method: "password" });
    const redirectTo = roleAwarePostLoginPath(
      session.role,
      input.next ?? null,
    );

    await setSessionCookie(session);
    await AuditLog.create({
      companyId: user.companyId ?? null,
      actorId: user._id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "USER_LOGGED_IN",
      entityType: "User",
      entityId: user._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: {},
    }).catch((error: unknown) => {
      console.error("Login audit log failed", error);
    });

    return jsonSuccess({ user: session, redirectTo });
  } catch (error) {
    return handleRouteError(error);
  }
}
