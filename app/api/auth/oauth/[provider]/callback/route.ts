import { NextRequest, NextResponse } from "next/server";
import {
  requireSession,
  setSessionCookie,
  toSessionUser,
} from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { markUserEmailVerifiedFromOidc } from "@/lib/email-verification";
import {
  assertRateLimit,
  getClientIp,
  getUserAgent,
  isMongoDuplicateKey,
} from "@/lib/http";
import {
  decryptOAuthTransactionSecrets,
  exchangeOAuthCode,
  getOAuthProviderConfig,
  hashOAuthValue,
  OAuthFlowError,
  type OAuthFailureCode,
  oauthTransactionCookieName,
  parseOAuthProvider,
  roleAwarePostLoginPath,
  verifyOAuthProfile,
} from "@/lib/oauth";
import {
  applyTwoFactorChallengeCookie,
  createTwoFactorChallenge,
} from "@/lib/two-factor";
import {
  AuditLog,
  Company,
  OAuthIdentity,
  OAuthTransaction,
  User,
  type OAuthIntent,
  type OAuthProvider,
  type UserDocument,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ provider: string }>;
};

type ConsumedTransaction = {
  intent: OAuthIntent;
  encryptedSecrets: string;
  returnTo: string;
  initiatingUserId?: { toString(): string } | null;
  initiatingSessionVersion?: number | null;
  initiatingSessionId?: string | null;
  initiatingAuthenticatedAt?: number | null;
  initiatingAuthMethod?: "password" | "oauth" | null;
};

function callbackRedirect(
  request: NextRequest,
  provider: OAuthProvider,
  destination: string,
  twoFactorToken?: string,
) {
  const response = NextResponse.redirect(
    new URL(destination, request.url),
  );
  response.cookies.set(oauthTransactionCookieName(provider), "", {
    httpOnly: true,
    secure:
      process.env.COOKIE_SECURE === "true" ||
      process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
    priority: "high",
  });
  response.headers.set("cache-control", "no-store");
  response.headers.set("referrer-policy", "no-referrer");
  if (twoFactorToken) {
    applyTwoFactorChallengeCookie(response, twoFactorToken);
  }
  return response;
}

function failureDestination(
  intent: OAuthIntent,
  code: OAuthFailureCode,
) {
  const path =
    intent === "link" ? "/dashboard/settings" : "/login";
  return `${path}?oauth_error=${encodeURIComponent(code)}`;
}

async function auditFailure(
  request: NextRequest,
  provider: OAuthProvider,
  intent: OAuthIntent,
  code: OAuthFailureCode,
  initiatingUserId?: string,
) {
  await AuditLog.create({
    companyId: null,
    actorId: initiatingUserId ?? null,
    actorEmail: null,
    actorRole: null,
    action:
      intent === "link"
        ? "OIDC_LINK_REJECTED"
        : "OIDC_LOGIN_FAILED",
    entityType: "OAuthIdentity",
    entityId: null,
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
    metadata: { provider, reason: code },
  }).catch(() => undefined);
}

async function assertUserAvailable(
  user: UserDocument | null,
): Promise<UserDocument> {
  if (!user || user.status !== "ACTIVE") {
    throw new OAuthFlowError(
      "account_unavailable",
      "This account is unavailable.",
    );
  }
  if (user.mustChangePassword) {
    throw new OAuthFlowError(
      "password_change_required",
      "A password change is required.",
    );
  }

  if (user.role !== "SUPER_ADMIN") {
    const company = user.companyId
      ? await Company.findById(user.companyId).select("status").lean()
      : null;
    if (!company || company.status !== "ACTIVE") {
      throw new OAuthFlowError(
        "company_unavailable",
        "This company workspace is unavailable.",
      );
    }
  }
  return user;
}

async function resolveLoginUser(
  issuer: string,
  subject: string,
  provider: OAuthProvider,
) {
  const identity = await OAuthIdentity.findOne({
    issuer,
    providerSubject: subject,
    provider,
  });
  if (!identity) {
    throw new OAuthFlowError(
      "account_required",
      "This social account has not been linked.",
    );
  }

  const user = await assertUserAvailable(
    await User.findById(identity.userId),
  );
  identity.lastUsedAt = new Date();
  await identity.save();
  return { user, identity, newlyLinked: false };
}

async function resolveLinkUser(
  request: NextRequest,
  transaction: ConsumedTransaction,
  provider: OAuthProvider,
  profile: Awaited<ReturnType<typeof verifyOAuthProfile>>,
) {
  const currentSession = await requireSession(request);
  const initiatingUserId =
    transaction.initiatingUserId?.toString() ?? "";
  if (
    !initiatingUserId ||
    currentSession.id !== initiatingUserId ||
    currentSession.sessionVersion !==
      transaction.initiatingSessionVersion ||
    currentSession.sessionId !== transaction.initiatingSessionId ||
    currentSession.authenticatedAt !==
      transaction.initiatingAuthenticatedAt ||
    currentSession.authMethod !== transaction.initiatingAuthMethod ||
    Date.now() - currentSession.authenticatedAt > 5 * 60 * 1_000 ||
    (currentSession.role === "SUPER_ADMIN" &&
      currentSession.authMethod !== "password")
  ) {
    throw new OAuthFlowError(
      "reauth_required",
      "The account-linking session changed.",
    );
  }

  const user = await assertUserAvailable(
    await User.findById(initiatingUserId),
  );
  if (!profile.emailVerified || !profile.email) {
    throw new OAuthFlowError(
      "email_unverified",
      "A verified provider email is required to link accounts.",
    );
  }
  if (profile.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new OAuthFlowError(
      "link_email_mismatch",
      "Provider email does not match the Locate Now account.",
    );
  }

  const subjectIdentity = await OAuthIdentity.findOne({
    issuer: profile.issuer,
    providerSubject: profile.subject,
  });
  if (
    subjectIdentity &&
    subjectIdentity.userId.toString() !== user._id.toString()
  ) {
    throw new OAuthFlowError(
      "identity_conflict",
      "This social identity belongs to another account.",
    );
  }

  const userProviderIdentity = await OAuthIdentity.findOne({
    userId: user._id,
    provider,
  });
  if (
    userProviderIdentity &&
    (userProviderIdentity.issuer !== profile.issuer ||
      userProviderIdentity.providerSubject !== profile.subject)
  ) {
    throw new OAuthFlowError(
      "identity_conflict",
      "Another social identity from this provider is already linked.",
    );
  }

  if (subjectIdentity || userProviderIdentity) {
    const identity = subjectIdentity ?? userProviderIdentity;
    if (!identity) {
      throw new OAuthFlowError(
        "identity_conflict",
        "The social identity could not be resolved.",
      );
    }
    identity.lastUsedAt = new Date();
    await identity.save();
    return { user, identity, newlyLinked: false };
  }

  try {
    const identity = await OAuthIdentity.create({
      provider,
      issuer: profile.issuer,
      providerSubject: profile.subject,
      userId: user._id,
      emailAtLink: profile.email,
      emailVerifiedAtLink: true,
      lastUsedAt: new Date(),
    });
    return { user, identity, newlyLinked: true };
  } catch (error) {
    if (isMongoDuplicateKey(error)) {
      throw new OAuthFlowError(
        "identity_conflict",
        "This social identity was linked by another request.",
      );
    }
    throw error;
  }
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  let provider: OAuthProvider;
  try {
    provider = parseOAuthProvider((await context.params).provider);
  } catch {
    return NextResponse.redirect(
      new URL("/login?oauth_error=provider_unavailable", request.url),
    );
  }

  let transaction: ConsumedTransaction | null = null;
  let failureCode: OAuthFailureCode = "provider_error";

  try {
    const ipAddress = getClientIp(request);
    assertRateLimit(`oauth-callback:${provider}:${ipAddress}`, {
      limit: 30,
      windowMs: 15 * 60 * 1_000,
    });
    const state = request.nextUrl.searchParams.get("state") ?? "";
    const browserBinding =
      request.cookies.get(oauthTransactionCookieName(provider))
        ?.value ?? "";
    if (
      !state ||
      state.length > 200 ||
      !browserBinding ||
      browserBinding.length > 200
    ) {
      throw new OAuthFlowError(
        "session_expired",
        "The OAuth transaction is missing.",
      );
    }

    await dbConnect();
    transaction = await OAuthTransaction.findOneAndUpdate(
      {
        provider,
        stateHash: hashOAuthValue(state),
        browserBindingHash: hashOAuthValue(browserBinding),
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { consumedAt: new Date() } },
      { new: true },
    )
      .select(
        "+encryptedSecrets +stateHash +browserBindingHash",
      )
      .lean<ConsumedTransaction>();
    if (!transaction) {
      throw new OAuthFlowError(
        "session_expired",
        "This OAuth transaction is invalid or already used.",
      );
    }

    const providerError =
      request.nextUrl.searchParams.get("error");
    if (providerError) {
      throw new OAuthFlowError(
        providerError === "access_denied"
          ? "provider_denied"
          : "provider_error",
        "The provider did not authorize sign-in.",
      );
    }

    const code = request.nextUrl.searchParams.get("code") ?? "";
    if (!code || code.length > 4_096) {
      throw new OAuthFlowError(
        "invalid_callback",
        "The authorization code is missing.",
      );
    }

    const config = getOAuthProviderConfig(provider);
    const secrets = decryptOAuthTransactionSecrets(
      transaction.encryptedSecrets,
    );
    const tokens = await exchangeOAuthCode(
      config,
      code,
      secrets.codeVerifier,
      request,
    );
    const profile = await verifyOAuthProfile(
      config,
      tokens,
      secrets.nonce,
    );
    const resolved =
      transaction.intent === "link"
        ? await resolveLinkUser(
            request,
            transaction,
            provider,
            profile,
          )
        : await resolveLoginUser(
            profile.issuer,
            profile.subject,
            provider,
          );
    const emailVerifiedFromProvider =
      await markUserEmailVerifiedFromOidc({
        user: resolved.user,
        providerEmail: profile.email,
        providerEmailVerified: profile.emailVerified,
      });

    const intendedDestination =
      transaction.intent === "link"
        ? `/dashboard/settings?oauth=linked&provider=${provider}`
        : roleAwarePostLoginPath(
            resolved.user.role,
            transaction.returnTo,
          );
    const destination =
      resolved.user.role !== "SUPER_ADMIN" &&
      !resolved.user.emailVerifiedAt
        ? `/verify-email?next=${encodeURIComponent(intendedDestination)}`
        : intendedDestination;
    let twoFactorToken: string | undefined;
    if (
      transaction.intent === "login" &&
      resolved.user.twoFactorEnabled
    ) {
      twoFactorToken = await createTwoFactorChallenge(
        resolved.user,
        "oauth",
        destination,
      );
    } else if (transaction.intent === "login") {
      resolved.user.lastLoginAt = new Date();
      await resolved.user.save();
      const session = toSessionUser(resolved.user, {
        method: "oauth",
      });
      await setSessionCookie(session);
    }

    const auditBase = {
      companyId: resolved.user.companyId ?? null,
      actorId: resolved.user._id,
      actorEmail: resolved.user.email,
      actorRole: resolved.user.role,
      entityType: "OAuthIdentity",
      entityId: resolved.identity._id.toString(),
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    };
    const auditEntries = [
      {
        ...auditBase,
        action:
          transaction.intent === "link"
            ? "OIDC_IDENTITY_LINKED"
            : twoFactorToken
              ? "OIDC_PRIMARY_FACTOR_SUCCEEDED"
              : "OIDC_LOGIN_SUCCEEDED",
        metadata: {
          provider,
          newlyLinked: resolved.newlyLinked,
          providerEmailVerified: profile.emailVerified,
          emailVerifiedFromProvider,
          method: undefined as string | undefined,
        },
      },
    ];
    if (transaction.intent === "login" && !twoFactorToken) {
      auditEntries.push({
        ...auditBase,
        action: "USER_LOGGED_IN",
        metadata: {
          method: "OIDC",
          provider,
          newlyLinked: false,
          providerEmailVerified: profile.emailVerified,
          emailVerifiedFromProvider,
        },
      });
    } else if (transaction.intent === "login") {
      auditEntries.push({
        ...auditBase,
        action: "TWO_FACTOR_CHALLENGE_CREATED",
        metadata: {
          method: "OIDC",
          provider,
          newlyLinked: false,
          providerEmailVerified: profile.emailVerified,
          emailVerifiedFromProvider,
        },
      });
    }
    await AuditLog.insertMany(auditEntries).catch(() => undefined);
    if (emailVerifiedFromProvider) {
      await AuditLog.create({
        companyId: resolved.user.companyId ?? null,
        actorId: resolved.user._id,
        actorEmail: resolved.user.email,
        actorRole: resolved.user.role,
        action: "EMAIL_VERIFICATION_COMPLETED",
        entityType: "User",
        entityId: resolved.user._id.toString(),
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
        metadata: {
          verificationMethod: "OIDC",
          provider,
          providerEmailVerified: true,
        },
      }).catch(() => undefined);
    }

    return callbackRedirect(
      request,
      provider,
      twoFactorToken
        ? "/login?two_factor=required"
        : destination,
      twoFactorToken,
    );
  } catch (error) {
    failureCode =
      error instanceof OAuthFlowError
        ? error.code
        : "provider_error";
    if (transaction) {
      await auditFailure(
        request,
        provider,
        transaction.intent,
        failureCode,
        transaction.initiatingUserId?.toString(),
      );
    }
    return callbackRedirect(
      request,
      provider,
      failureDestination(
        transaction?.intent ?? "login",
        failureCode,
      ),
    );
  }
}
