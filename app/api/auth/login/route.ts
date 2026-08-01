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
import {
  assertDurableAuthRateLimit,
  createTwoFactorChallenge,
  setTwoFactorChallengeCookie,
} from "@/lib/two-factor";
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
    await Promise.all([
      assertDurableAuthRateLimit("login-ip", ipAddress, {
        limit: 20,
        windowMs: 15 * 60 * 1_000,
      }),
      assertDurableAuthRateLimit(
        "login-account-and-ip",
        `${input.email}:${ipAddress}`,
        {
        limit: 10,
        windowMs: 15 * 60 * 1_000,
        },
      ),
    ]);
    const user = await authenticateCredentials(input.email, input.password);
    const intendedDestination = roleAwarePostLoginPath(
      user.role,
      input.next ?? null,
    );
    const redirectTo =
      user.role !== "SUPER_ADMIN" && !user.emailVerifiedAt
        ? `/verify-email?next=${encodeURIComponent(intendedDestination)}`
        : intendedDestination;

    if (user.twoFactorEnabled) {
      const challengeToken = await createTwoFactorChallenge(
        user,
        "password",
        redirectTo,
      );
      await setTwoFactorChallengeCookie(challengeToken);
      await AuditLog.create({
        companyId: user.companyId ?? null,
        actorId: user._id,
        actorEmail: user.email,
        actorRole: user.role,
        action: "TWO_FACTOR_CHALLENGE_CREATED",
        entityType: "User",
        entityId: user._id.toString(),
        ipAddress,
        userAgent: getUserAgent(request),
        metadata: { primaryMethod: "PASSWORD" },
      }).catch(() => undefined);
      return jsonSuccess({
        requiresTwoFactor: true,
        redirectTo,
      });
    }

    user.lastLoginAt = new Date();
    await user.save();
    const session = toSessionUser(user, { method: "password" });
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
