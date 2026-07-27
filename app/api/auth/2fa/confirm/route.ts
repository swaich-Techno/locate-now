import { z } from "zod";
import {
  requireSession,
  setSessionCookie,
  toSessionUser,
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
  decryptTwoFactorSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  hashSecuritySessionBinding,
  verifyTotpCode,
} from "@/lib/two-factor";
import { AuditLog, TwoFactorSetup, User } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const confirmSchema = z
  .object({
    code: z.string().trim().min(6).max(12),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession(request);
    if (Date.now() - session.authenticatedAt > 10 * 60 * 1_000) {
      throw new HttpError(
        401,
        "REAUTHENTICATION_REQUIRED",
        "Log in again before changing two-factor authentication.",
      );
    }
    await assertDurableAuthRateLimit(
      "two-factor-confirm",
      `${session.id}:${getClientIp(request)}`,
      { limit: 8, windowMs: 15 * 60 * 1_000 },
    );
    const input = await readJson(request, confirmSchema);
    const setup = await TwoFactorSetup.findOne({
      userId: session.id,
      sessionBindingHash: hashSecuritySessionBinding(
        session.sessionId,
      ),
      sessionVersionAtIssue: session.sessionVersion,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    }).select("+encryptedSecret");
    if (!setup) {
      throw new HttpError(
        410,
        "TWO_FACTOR_SETUP_EXPIRED",
        "This setup expired. Start again to get a new QR code.",
      );
    }

    const secret = decryptTwoFactorSecret(
      setup.encryptedSecret,
      session.id,
    );
    const acceptedCounter = verifyTotpCode(secret, input.code);
    if (acceptedCounter === null) {
      throw new HttpError(
        401,
        "INVALID_TWO_FACTOR_CODE",
        "That authenticator code is not valid.",
      );
    }

    const recoveryCodes = generateRecoveryCodes();
    const recoveryCodeHashes = recoveryCodes.map((code) =>
      hashRecoveryCode(code, session.id),
    );
    const now = new Date();
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: session.id,
        sessionVersion: session.sessionVersion,
        twoFactorEnabled: false,
      },
      {
        $set: {
          twoFactorEnabled: true,
          twoFactorSecretEncrypted: setup.encryptedSecret,
          twoFactorRecoveryCodeHashes: recoveryCodeHashes,
          twoFactorEnabledAt: now,
          twoFactorLastUsedCounter: acceptedCounter,
        },
        $inc: { sessionVersion: 1 },
      },
      { new: true, runValidators: true },
    );
    if (!updatedUser) {
      throw new HttpError(
        409,
        "SECURITY_STATE_CHANGED",
        "Your security settings changed. Refresh and try again.",
      );
    }
    setup.consumedAt = now;
    await setup.save();

    const verifiedAt = Date.now();
    await setSessionCookie(
      toSessionUser(updatedUser, {
        method: session.authMethod,
        authenticatedAt: verifiedAt,
        twoFactorVerifiedAt: verifiedAt,
      }),
    );
    await AuditLog.create({
      companyId: session.companyId ?? null,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "TWO_FACTOR_ENABLED",
      entityType: "User",
      entityId: session.id,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: { recoveryCodeCount: recoveryCodes.length },
    }).catch(() => undefined);

    return jsonSuccess({ recoveryCodes });
  } catch (error) {
    return handleRouteError(error);
  }
}
