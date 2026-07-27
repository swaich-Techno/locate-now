import { NextRequest, NextResponse } from "next/server";
import { getSession, requireSession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  getClientIp,
} from "@/lib/http";
import {
  buildOAuthAuthorizationUrl,
  createOAuthTransaction,
  encryptOAuthTransactionSecrets,
  getOAuthProviderConfig,
  hashOAuthRequester,
  hashOAuthValue,
  OAuthFlowError,
  oauthTransactionCookieName,
  oauthTransactionCookieOptions,
  parseOAuthProvider,
  sanitizeReturnTo,
} from "@/lib/oauth";
import { OAuthTransaction } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ provider: string }>;
};

function errorRedirect(
  request: NextRequest,
  code: string,
  linkIntent: boolean,
) {
  const destination = new URL(
    linkIntent ? "/dashboard/settings" : "/login",
    request.url,
  );
  destination.searchParams.set("oauth_error", code);
  return NextResponse.redirect(destination);
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  let linkIntent = false;

  try {
    const provider = parseOAuthProvider((await context.params).provider);
    const config = getOAuthProviderConfig(provider);
    const ipAddress = getClientIp(request);
    assertRateLimit(`oauth-start:${provider}:${ipAddress}`, {
      limit: 12,
      windowMs: 15 * 60 * 1_000,
    });

    linkIntent =
      request.nextUrl.searchParams.get("intent") === "link";
    const requestedNext = sanitizeReturnTo(
      request.nextUrl.searchParams.get("next"),
    );
    let initiatingUserId: string | null = null;
    let initiatingSessionVersion: number | null = null;
    let initiatingSessionId: string | null = null;
    let initiatingAuthenticatedAt: number | null = null;
    let initiatingAuthMethod: "password" | "oauth" | null = null;

    if (linkIntent) {
      const session = await getSession(request);
      if (!session) {
        throw new OAuthFlowError(
          "reauth_required",
          "Log in before linking a social account.",
        );
      }
      const activeSession = await requireSession(request);
      const recentAuthentication =
        Date.now() - activeSession.authenticatedAt <= 5 * 60 * 1_000;
      const superAdminPasswordVerified =
        activeSession.role !== "SUPER_ADMIN" ||
        activeSession.authMethod === "password";
      if (!recentAuthentication || !superAdminPasswordVerified) {
        throw new OAuthFlowError(
          "reauth_required",
          "Authenticate again before linking a social account.",
        );
      }
      initiatingUserId = activeSession.id;
      initiatingSessionVersion = activeSession.sessionVersion;
      initiatingSessionId = activeSession.sessionId;
      initiatingAuthenticatedAt = activeSession.authenticatedAt;
      initiatingAuthMethod = activeSession.authMethod;
    }

    const transaction = createOAuthTransaction(
      provider,
      linkIntent ? "link" : "login",
      linkIntent ? "/dashboard/settings" : requestedNext,
    );
    const authorizationUrl = buildOAuthAuthorizationUrl(
      config,
      transaction,
      request,
    );
    const encryptedSecrets = encryptOAuthTransactionSecrets({
      nonce: transaction.nonce,
      codeVerifier: transaction.codeVerifier,
    });

    await dbConnect();
    const requesterHash = hashOAuthRequester(
      `${provider}:${ipAddress}`,
    );
    const recentStarts = await OAuthTransaction.countDocuments({
      provider,
      requesterHash,
      createdAt: {
        $gte: new Date(Date.now() - 10 * 60 * 1_000),
      },
    });
    if (recentStarts >= 8) {
      throw new OAuthFlowError(
        "provider_error",
        "Too many social sign-in attempts.",
      );
    }
    await OAuthTransaction.create({
      provider,
      intent: transaction.intent,
      stateHash: hashOAuthValue(transaction.state),
      browserBindingHash: hashOAuthValue(
        transaction.browserBinding,
      ),
      requesterHash,
      encryptedSecrets,
      returnTo: transaction.returnTo,
      initiatingUserId,
      initiatingSessionVersion,
      initiatingSessionId,
      initiatingAuthenticatedAt,
      initiatingAuthMethod,
      expiresAt: transaction.expiresAt,
    });

    const response = NextResponse.redirect(authorizationUrl);
    response.cookies.set(
      oauthTransactionCookieName(provider),
      transaction.browserBinding,
      oauthTransactionCookieOptions(),
    );
    response.headers.set("cache-control", "no-store");
    response.headers.set("referrer-policy", "no-referrer");
    return response;
  } catch (error) {
    const code =
      error instanceof OAuthFlowError
        ? error.code
        : "provider_error";
    return errorRedirect(request, code, linkIntent);
  }
}
