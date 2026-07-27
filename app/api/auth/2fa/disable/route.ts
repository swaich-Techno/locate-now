import { z } from "zod";
import {
  clearSessionCookie,
  requireSession,
  verifyPassword,
} from "@/lib/auth";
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
  clearTwoFactorChallengeCookie,
  decryptTwoFactorSecret,
  findRecoveryCodeHash,
  verifyTotpCode,
} from "@/lib/two-factor";
import { AuditLog, TwoFactorSetup, User } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const disableSchema = z
  .object({
    password: z.string().min(1).max(128),
    code: z.string().trim().min(6).max(64),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession(request);
    await assertDurableAuthRateLimit(
      "two-factor-disable",
      `${session.id}:${getClientIp(request)}`,
      { limit: 5, windowMs: 30 * 60 * 1_000 },
    );
    const input = await readJson(request, disableSchema);
    const user = await User.findById(session.id).select(
      "+passwordHash +twoFactorSecretEncrypted +twoFactorRecoveryCodeHashes +twoFactorLastUsedCounter",
    );
    if (
      !user ||
      !user.twoFactorEnabled ||
      !user.twoFactorSecretEncrypted
    ) {
      throw new HttpError(
        409,
        "TWO_FACTOR_NOT_ENABLED",
        "Two-factor authentication is not enabled.",
      );
    }
    const passwordValid = await verifyPassword(
      input.password,
      user.passwordHash,
    );
    if (!passwordValid) {
      throw new HttpError(
        401,
        "INVALID_SECURITY_PROOF",
        "The password or security code is incorrect.",
      );
    }

    const secret = decryptTwoFactorSecret(
      user.twoFactorSecretEncrypted,
      session.id,
    );
    const counter = verifyTotpCode(secret, input.code);
    const recoveryHash = findRecoveryCodeHash(
      input.code,
      user.twoFactorRecoveryCodeHashes,
      session.id,
    );
    const lastCounter = user.twoFactorLastUsedCounter ?? -1;
    if (
      (counter === null || counter <= lastCounter) &&
      !recoveryHash
    ) {
      throw new HttpError(
        401,
        "INVALID_SECURITY_PROOF",
        "The password or security code is incorrect.",
      );
    }

    const updated = await User.findOneAndUpdate(
      {
        _id: session.id,
        sessionVersion: session.sessionVersion,
        twoFactorEnabled: true,
      },
      {
        $set: {
          twoFactorEnabled: false,
          twoFactorSecretEncrypted: null,
          twoFactorRecoveryCodeHashes: [],
          twoFactorEnabledAt: null,
          twoFactorLastUsedCounter: null,
        },
        $inc: { sessionVersion: 1 },
      },
      { new: true },
    );
    if (!updated) {
      throw new HttpError(
        409,
        "SECURITY_STATE_CHANGED",
        "Your security settings changed. Refresh and try again.",
      );
    }
    await TwoFactorSetup.deleteMany({ userId: session.id });
    await clearSessionCookie();
    await clearTwoFactorChallengeCookie();
    await AuditLog.create({
      companyId: session.companyId ?? null,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "TWO_FACTOR_DISABLED",
      entityType: "User",
      entityId: session.id,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: {},
    }).catch(() => undefined);

    return jsonSuccess({ disabled: true, signedOut: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
