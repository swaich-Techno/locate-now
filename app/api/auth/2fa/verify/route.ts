import { z } from "zod";
import { setSessionCookie, toSessionUser } from "@/lib/auth";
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
  getTwoFactorChallengeToken,
  hashTwoFactorChallenge,
  verifyTotpCode,
} from "@/lib/two-factor";
import {
  AuditLog,
  Company,
  TwoFactorChallenge,
  User,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const verificationSchema = z
  .object({
    code: z.string().trim().min(6).max(64),
  })
  .strict();

function invalidCode(): HttpError {
  return new HttpError(
    401,
    "INVALID_TWO_FACTOR_CODE",
    "That authenticator or recovery code is not valid.",
  );
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    await assertDurableAuthRateLimit(
      "two-factor-login-ip",
      ipAddress,
      { limit: 15, windowMs: 15 * 60 * 1_000 },
    );
    const input = await readJson(request, verificationSchema);
    const token = getTwoFactorChallengeToken(request);
    if (!token) throw invalidCode();
    const challengeHash = hashTwoFactorChallenge(token);
    await assertDurableAuthRateLimit(
      "two-factor-login-challenge",
      challengeHash,
      { limit: 7, windowMs: 15 * 60 * 1_000 },
    );

    const challenge = await TwoFactorChallenge.findOneAndUpdate(
      {
        challengeHash,
        consumedAt: null,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $inc: { attempts: 1 } },
      { new: true },
    ).select("+challengeHash");
    if (!challenge) {
      await clearTwoFactorChallengeCookie();
      throw invalidCode();
    }

    const user = await User.findById(challenge.userId).select(
      "+twoFactorSecretEncrypted +twoFactorRecoveryCodeHashes +twoFactorLastUsedCounter",
    );
    if (
      !user ||
      user.status !== "ACTIVE" ||
      !user.twoFactorEnabled ||
      !user.twoFactorSecretEncrypted ||
      user.sessionVersion !== challenge.sessionVersion
    ) {
      await TwoFactorChallenge.updateOne(
        { _id: challenge._id, consumedAt: null },
        { $set: { consumedAt: new Date() } },
      );
      await clearTwoFactorChallengeCookie();
      throw invalidCode();
    }
    if (user.role !== "SUPER_ADMIN") {
      const company = user.companyId
        ? await Company.findById(user.companyId).select("status").lean()
        : null;
      if (!company || company.status !== "ACTIVE") {
        await TwoFactorChallenge.updateOne(
          { _id: challenge._id, consumedAt: null },
          { $set: { consumedAt: new Date() } },
        );
        await clearTwoFactorChallengeCookie();
        throw invalidCode();
      }
    }

    let secret: string;
    try {
      secret = decryptTwoFactorSecret(
        user.twoFactorSecretEncrypted,
        user._id.toString(),
      );
    } catch {
      throw invalidCode();
    }
    const acceptedCounter = verifyTotpCode(secret, input.code);
    const recoveryHash = findRecoveryCodeHash(
      input.code,
      user.twoFactorRecoveryCodeHashes,
      user._id.toString(),
    );
    const now = new Date();
    let authenticatedUser = null;

    if (
      acceptedCounter !== null &&
      acceptedCounter > (user.twoFactorLastUsedCounter ?? -1)
    ) {
      authenticatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          sessionVersion: challenge.sessionVersion,
          twoFactorEnabled: true,
          $or: [
            { twoFactorLastUsedCounter: null },
            {
              twoFactorLastUsedCounter: {
                $lt: acceptedCounter,
              },
            },
          ],
        },
        {
          $set: {
            twoFactorLastUsedCounter: acceptedCounter,
            lastLoginAt: now,
          },
        },
        { new: true },
      );
    } else if (recoveryHash) {
      authenticatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          sessionVersion: challenge.sessionVersion,
          twoFactorEnabled: true,
          twoFactorRecoveryCodeHashes: recoveryHash,
        },
        {
          $pull: {
            twoFactorRecoveryCodeHashes: recoveryHash,
          },
          $set: { lastLoginAt: now },
        },
        { new: true },
      );
    }
    if (!authenticatedUser) throw invalidCode();

    const consumed = await TwoFactorChallenge.findOneAndUpdate(
      { _id: challenge._id, consumedAt: null },
      { $set: { consumedAt: now } },
      { new: true },
    );
    if (!consumed) throw invalidCode();

    const verifiedAt = Date.now();
    const session = toSessionUser(authenticatedUser, {
      method: challenge.authMethod,
      authenticatedAt: verifiedAt,
      twoFactorVerifiedAt: verifiedAt,
    });
    await setSessionCookie(session);
    await clearTwoFactorChallengeCookie();
    const auditBase = {
      companyId: authenticatedUser.companyId ?? null,
      actorId: authenticatedUser._id,
      actorEmail: authenticatedUser.email,
      actorRole: authenticatedUser.role,
      entityType: "User",
      entityId: authenticatedUser._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
    };
    await AuditLog.insertMany([
      {
        ...auditBase,
        action: "TWO_FACTOR_LOGIN_SUCCEEDED",
        metadata: {
          method: recoveryHash ? "RECOVERY_CODE" : "TOTP",
        },
      },
      {
        ...auditBase,
        action: "USER_LOGGED_IN",
        metadata: {
          method:
            challenge.authMethod === "oauth"
              ? "OIDC_WITH_TWO_FACTOR"
              : "PASSWORD_WITH_TWO_FACTOR",
        },
      },
    ]).catch(() => undefined);

    return jsonSuccess({
      user: session,
      redirectTo: challenge.returnTo,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
