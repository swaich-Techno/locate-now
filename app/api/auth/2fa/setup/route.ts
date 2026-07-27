import { requireSession, verifyPassword } from "@/lib/auth";
import { z } from "zod";
import {
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  assertDurableAuthRateLimit,
  buildTotpUri,
  encryptTwoFactorSecret,
  generateTotpSecret,
  hashSecuritySessionBinding,
  isTwoFactorAvailable,
} from "@/lib/two-factor";
import { AuditLog, TwoFactorSetup, User } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RECENT_AUTHENTICATION_MS = 10 * 60 * 1_000;
const SETUP_TTL_MS = 10 * 60 * 1_000;
const setupSchema = z
  .object({
    password: z.string().min(1).max(128),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession(request);
    if (
      Date.now() - session.authenticatedAt >
      RECENT_AUTHENTICATION_MS
    ) {
      throw new HttpError(
        401,
        "REAUTHENTICATION_REQUIRED",
        "Log in again before changing two-factor authentication.",
      );
    }
    if (!isTwoFactorAvailable()) {
      throw new HttpError(
        503,
        "TWO_FACTOR_UNAVAILABLE",
        "Two-factor authentication is temporarily unavailable.",
      );
    }
    await assertDurableAuthRateLimit(
      "two-factor-setup",
      `${session.id}:${getClientIp(request)}`,
      { limit: 5, windowMs: 15 * 60 * 1_000 },
    );
    const input = await readJson(request, setupSchema);

    const user = await User.findById(session.id)
      .select("email twoFactorEnabled +passwordHash");
    if (!user) {
      throw new HttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (user.twoFactorEnabled) {
      throw new HttpError(
        409,
        "TWO_FACTOR_ALREADY_ENABLED",
        "Two-factor authentication is already enabled.",
      );
    }
    if (!(await verifyPassword(input.password, user.passwordHash))) {
      throw new HttpError(
        401,
        "INVALID_SECURITY_PROOF",
        "The current password is incorrect.",
      );
    }

    const secret = generateTotpSecret();
    const expiresAt = new Date(Date.now() + SETUP_TTL_MS);
    await TwoFactorSetup.init();
    await TwoFactorSetup.findOneAndUpdate(
      { userId: user._id },
      {
        $set: {
          encryptedSecret: encryptTwoFactorSecret(secret, session.id),
          sessionBindingHash: hashSecuritySessionBinding(
            session.sessionId,
          ),
          sessionVersionAtIssue: session.sessionVersion,
          consumedAt: null,
          expiresAt,
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
    await AuditLog.create({
      companyId: session.companyId ?? null,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "TWO_FACTOR_SETUP_STARTED",
      entityType: "User",
      entityId: session.id,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: {},
    }).catch(() => undefined);

    return jsonSuccess({
      secret,
      uri: buildTotpUri(secret, user.email),
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
