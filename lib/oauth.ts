import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
} from "jose";
import type { OAuthIntent, OAuthProvider } from "@/models";

const OAUTH_TRANSACTION_SECONDS = 10 * 60;
const OAUTH_ENCRYPTION_CONTEXT = Buffer.from(
  "locate-now-oauth-transaction-v1",
);
const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1024;

export type OAuthFailureCode =
  | "account_required"
  | "account_unavailable"
  | "company_unavailable"
  | "email_unverified"
  | "identity_conflict"
  | "invalid_callback"
  | "link_email_mismatch"
  | "password_change_required"
  | "provider_denied"
  | "provider_error"
  | "provider_unavailable"
  | "reauth_required"
  | "session_expired";

export type ProviderConfig = {
  provider: OAuthProvider;
  clientId: string;
  clientSecret: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userInfoEndpoint: string;
  jwksUri: string;
  issuers: string[];
  canonicalIssuer: string;
  scopes: string;
  usesPkce: boolean;
};

export type NewOAuthTransaction = {
  provider: OAuthProvider;
  intent: OAuthIntent;
  state: string;
  browserBinding: string;
  nonce: string;
  codeVerifier?: string;
  returnTo: string;
  expiresAt: Date;
};

export type OAuthTransactionSecrets = {
  nonce: string;
  codeVerifier?: string;
};

export type OAuthProfile = {
  issuer: string;
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
};

type TokenResponse = {
  accessToken: string;
  idToken: string;
};

export class OAuthFlowError extends Error {
  constructor(
    public readonly code: OAuthFailureCode,
    message: string,
  ) {
    super(message);
    this.name = "OAuthFlowError";
  }
}

function cleanEnvironmentValue(value: string | undefined): string {
  return value?.trim() ?? "";
}

function providerCredentials(provider: OAuthProvider) {
  if (provider === "google") {
    return {
      clientId: cleanEnvironmentValue(process.env.GOOGLE_CLIENT_ID),
      clientSecret: cleanEnvironmentValue(process.env.GOOGLE_CLIENT_SECRET),
    };
  }

  return {
    clientId: cleanEnvironmentValue(process.env.LINKEDIN_CLIENT_ID),
    clientSecret: cleanEnvironmentValue(process.env.LINKEDIN_CLIENT_SECRET),
  };
}

export function getOAuthProviderAvailability(): Record<
  OAuthProvider,
  boolean
> {
  const google = providerCredentials("google");
  const linkedin = providerCredentials("linkedin");
  const transactionProtectionReady =
    cleanEnvironmentValue(process.env.OAUTH_TRANSACTION_SECRET)
      .length >= 32;
  return {
    google: Boolean(
      google.clientId &&
        google.clientSecret &&
        transactionProtectionReady,
    ),
    linkedin: Boolean(
      linkedin.clientId &&
        linkedin.clientSecret &&
        transactionProtectionReady,
    ),
  };
}

export function getOAuthProviderConfig(
  provider: OAuthProvider,
): ProviderConfig {
  const credentials = providerCredentials(provider);
  if (!credentials.clientId || !credentials.clientSecret) {
    throw new OAuthFlowError(
      "provider_unavailable",
      `${provider} sign-in is not configured.`,
    );
  }

  if (provider === "google") {
    return {
      provider,
      ...credentials,
      authorizationEndpoint:
        "https://accounts.google.com/o/oauth2/v2/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      userInfoEndpoint:
        "https://openidconnect.googleapis.com/v1/userinfo",
      jwksUri: "https://www.googleapis.com/oauth2/v3/certs",
      issuers: ["https://accounts.google.com", "accounts.google.com"],
      canonicalIssuer: "https://accounts.google.com",
      scopes: "openid email profile",
      usesPkce: true,
    };
  }

  return {
    provider,
    ...credentials,
    authorizationEndpoint:
      "https://www.linkedin.com/oauth/v2/authorization",
    tokenEndpoint: "https://www.linkedin.com/oauth/v2/accessToken",
    userInfoEndpoint: "https://api.linkedin.com/v2/userinfo",
    jwksUri: "https://www.linkedin.com/oauth/openid/jwks",
    issuers: [
      "https://www.linkedin.com/oauth",
      "https://www.linkedin.com",
    ],
    canonicalIssuer: "https://www.linkedin.com/oauth",
    scopes: "openid profile email",
    usesPkce: false,
  };
}

export function parseOAuthProvider(value: string): OAuthProvider {
  if (value === "google" || value === "linkedin") return value;
  throw new OAuthFlowError(
    "provider_unavailable",
    "This sign-in provider is not supported.",
  );
}

function transactionEncryptionKey(): Buffer {
  const configured = cleanEnvironmentValue(
    process.env.OAUTH_TRANSACTION_SECRET,
  );
  if (configured.length < 32) {
    throw new OAuthFlowError(
      "provider_unavailable",
      "OAuth transaction protection is not configured.",
    );
  }
  return createHash("sha256").update(configured).digest();
}

function randomUrlSafeValue(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashOAuthValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashOAuthRequester(value: string): string {
  return createHmac("sha256", transactionEncryptionKey())
    .update(value)
    .digest("hex");
}

function constantTimeTextEqual(first: string, second: string): boolean {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  if (firstBuffer.length !== secondBuffer.length) return false;
  return timingSafeEqual(firstBuffer, secondBuffer);
}

export function encryptOAuthTransactionSecrets(
  secrets: OAuthTransactionSecrets,
): string {
  const initializationVector = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    transactionEncryptionKey(),
    initializationVector,
  );
  cipher.setAAD(OAUTH_ENCRYPTION_CONTEXT);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(secrets), "utf8"),
    cipher.final(),
  ]);
  const authenticationTag = cipher.getAuthTag();
  return Buffer.concat([
    initializationVector,
    authenticationTag,
    ciphertext,
  ]).toString("base64url");
}

export function decryptOAuthTransactionSecrets(
  encrypted: string,
): OAuthTransactionSecrets {
  try {
    const packed = Buffer.from(encrypted, "base64url");
    if (packed.length < 29) throw new Error("Invalid encrypted payload.");
    const initializationVector = packed.subarray(0, 12);
    const authenticationTag = packed.subarray(12, 28);
    const ciphertext = packed.subarray(28);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      transactionEncryptionKey(),
      initializationVector,
    );
    decipher.setAAD(OAUTH_ENCRYPTION_CONTEXT);
    decipher.setAuthTag(authenticationTag);
    const raw = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const nonce =
      typeof parsed.nonce === "string" ? parsed.nonce : "";
    const codeVerifier =
      typeof parsed.codeVerifier === "string"
        ? parsed.codeVerifier
        : undefined;
    if (!nonce) throw new Error("Missing nonce.");
    return { nonce, codeVerifier };
  } catch (error) {
    if (error instanceof OAuthFlowError) throw error;
    throw new OAuthFlowError(
      "session_expired",
      "This sign-in attempt could not be restored.",
    );
  }
}

function configuredAppOrigin(request: Request): string {
  const configured = cleanEnvironmentValue(
    process.env.NEXT_PUBLIC_APP_URL,
  );
  if (configured) {
    try {
      const url = new URL(configured);
      const isProduction = process.env.NODE_ENV === "production";
      if (
        url.protocol === "https:" ||
        (!isProduction && url.protocol === "http:")
      ) {
        return url.origin;
      }
    } catch {
      // Production fails closed below; development can use its request URL.
    }
  }

  if (process.env.NODE_ENV === "production") {
    throw new OAuthFlowError(
      "provider_unavailable",
      "NEXT_PUBLIC_APP_URL must be a valid HTTPS origin for social sign-in.",
    );
  }

  return new URL(request.url).origin;
}

export function oauthCallbackUrl(
  provider: OAuthProvider,
  request: Request,
): string {
  return new URL(
    `/api/auth/oauth/${provider}/callback`,
    configuredAppOrigin(request),
  ).toString();
}

export function sanitizeReturnTo(value: string | null): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return "/dashboard";
  }

  try {
    const parsed = new URL(value, "https://locate-now.invalid");
    if (parsed.origin !== "https://locate-now.invalid") return "/dashboard";
    if (
      parsed.pathname.startsWith("/api/") ||
      parsed.pathname === "/login" ||
      parsed.pathname === "/signup"
    ) {
      return "/dashboard";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/dashboard";
  }
}

export function createOAuthTransaction(
  provider: OAuthProvider,
  intent: OAuthIntent,
  returnTo: string,
): NewOAuthTransaction {
  return {
    provider,
    intent,
    state: randomUrlSafeValue(),
    browserBinding: randomUrlSafeValue(),
    nonce: randomUrlSafeValue(),
    codeVerifier:
      provider === "google" ? randomUrlSafeValue(48) : undefined,
    returnTo: sanitizeReturnTo(returnTo),
    expiresAt: new Date(Date.now() + OAUTH_TRANSACTION_SECONDS * 1_000),
  };
}

export function oauthTransactionCookieName(
  provider: OAuthProvider,
): string {
  const base = `locate_now_oauth_${provider}`;
  return process.env.NODE_ENV === "production" ? `__Host-${base}` : base;
}

export function oauthTransactionCookieOptions() {
  const secure =
    process.env.COOKIE_SECURE === "true" ||
    process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: OAUTH_TRANSACTION_SECONDS,
    priority: "high" as const,
  };
}

export function buildOAuthAuthorizationUrl(
  config: ProviderConfig,
  transaction: NewOAuthTransaction,
  request: Request,
): string {
  const url = new URL(config.authorizationEndpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set(
    "redirect_uri",
    oauthCallbackUrl(config.provider, request),
  );
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", config.scopes);
  url.searchParams.set("state", transaction.state);
  url.searchParams.set("nonce", transaction.nonce);

  if (config.provider === "google") {
    url.searchParams.set("prompt", "select_account");
  }

  if (config.usesPkce && transaction.codeVerifier) {
    const challenge = createHash("sha256")
      .update(transaction.codeVerifier)
      .digest("base64url");
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
  }

  return url.toString();
}

function recordFromUnknown(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

async function readLimitedJsonResponse(
  response: Response,
): Promise<Record<string, unknown>> {
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_PROVIDER_RESPONSE_BYTES
  ) {
    return {};
  }

  try {
    if (!response.body) return {};
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_PROVIDER_RESPONSE_BYTES) {
        await reader.cancel();
        return {};
      }
      chunks.push(value);
    }
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const raw = new TextDecoder().decode(combined);
    return recordFromUnknown(JSON.parse(raw));
  } catch {
    return {};
  }
}

export async function exchangeOAuthCode(
  config: ProviderConfig,
  code: string,
  codeVerifier: string | undefined,
  request: Request,
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: oauthCallbackUrl(config.provider, request),
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  if (config.usesPkce && codeVerifier) {
    body.set("code_verifier", codeVerifier);
  }

  let response: Response;
  try {
    response = await fetch(config.tokenEndpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new OAuthFlowError(
      "provider_error",
      "The sign-in provider could not be reached.",
    );
  }

  const payload = await readLimitedJsonResponse(response);
  const accessToken =
    typeof payload.access_token === "string" ? payload.access_token : "";
  const idToken =
    typeof payload.id_token === "string" ? payload.id_token : "";
  if (!response.ok || !accessToken || !idToken) {
    throw new OAuthFlowError(
      "provider_error",
      "The sign-in provider rejected the authorization code.",
    );
  }

  return { accessToken, idToken };
}

const remoteJwkSets = new Map<
  string,
  ReturnType<typeof createRemoteJWKSet>
>();

function remoteJwkSet(uri: string) {
  const cached = remoteJwkSets.get(uri);
  if (cached) return cached;
  const created = createRemoteJWKSet(new URL(uri), {
    timeoutDuration: 10_000,
    cooldownDuration: 30_000,
  });
  remoteJwkSets.set(uri, created);
  return created;
}

function profileFromClaims(
  payload: JWTPayload | Record<string, unknown>,
) {
  const givenName =
    typeof payload.given_name === "string" ? payload.given_name : "";
  const familyName =
    typeof payload.family_name === "string" ? payload.family_name : "";
  const derivedName = `${givenName} ${familyName}`.trim();
  const email =
    typeof payload.email === "string"
      ? payload.email.trim().toLowerCase()
      : "";
  const directName =
    typeof payload.name === "string" ? payload.name.trim() : "";
  return {
    subject: typeof payload.sub === "string" ? payload.sub : "",
    email: email || undefined,
    emailVerified: payload.email_verified === true,
    name: directName || derivedName || undefined,
  };
}

export function mergeOAuthClaimProfiles(
  idProfile: ReturnType<typeof profileFromClaims>,
  userProfile: ReturnType<typeof profileFromClaims>,
) {
  if (
    idProfile.email &&
    userProfile.email &&
    idProfile.email !== userProfile.email
  ) {
    throw new OAuthFlowError(
      "invalid_callback",
      "The provider returned conflicting email claims.",
    );
  }

  const verifiedSource =
    idProfile.email && idProfile.emailVerified
      ? idProfile
      : userProfile.email && userProfile.emailVerified
        ? userProfile
        : null;
  return {
    email:
      verifiedSource?.email ??
      idProfile.email ??
      userProfile.email,
    emailVerified: Boolean(verifiedSource),
    name: idProfile.name || userProfile.name,
  };
}

async function fetchUserInfo(
  config: ProviderConfig,
  accessToken: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(config.userInfoEndpoint, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return {};
  }
  return response.ok ? readLimitedJsonResponse(response) : {};
}

function verifyAccessTokenHash(
  expectedHash: unknown,
  accessToken: string,
): boolean {
  if (typeof expectedHash !== "string") return true;
  const actualHash = createHash("sha256")
    .update(accessToken)
    .digest()
    .subarray(0, 16)
    .toString("base64url");
  return constantTimeTextEqual(expectedHash, actualHash);
}

export async function verifyOAuthProfile(
  config: ProviderConfig,
  tokens: TokenResponse,
  expectedNonce: string,
): Promise<OAuthProfile> {
  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(
      tokens.idToken,
      remoteJwkSet(config.jwksUri),
      {
        algorithms: ["RS256"],
        audience: config.clientId,
        issuer: config.issuers,
        maxTokenAge: "15m",
        clockTolerance: 10,
      },
    );
    payload = verified.payload;
  } catch {
    throw new OAuthFlowError(
      "invalid_callback",
      "The identity response could not be verified.",
    );
  }

  const nonce =
    typeof payload.nonce === "string" ? payload.nonce : "";
  if (!nonce || !constantTimeTextEqual(nonce, expectedNonce)) {
    throw new OAuthFlowError(
      "invalid_callback",
      "The identity response did not match this sign-in attempt.",
    );
  }
  if (
    ((typeof payload.azp === "string" &&
      payload.azp !== config.clientId) ||
      (Array.isArray(payload.aud) &&
        payload.aud.length > 1 &&
        payload.azp !== config.clientId)) ||
    !verifyAccessTokenHash(payload.at_hash, tokens.accessToken)
  ) {
    throw new OAuthFlowError(
      "invalid_callback",
      "The identity response was issued for another client.",
    );
  }

  const issuer = typeof payload.iss === "string" ? payload.iss : "";
  const idProfile = profileFromClaims(payload);
  const userInfo = await fetchUserInfo(config, tokens.accessToken);
  const userProfile = profileFromClaims(userInfo);
  const subject = idProfile.subject;
  if (
    !issuer ||
    !subject ||
    (userProfile.subject && userProfile.subject !== subject)
  ) {
    throw new OAuthFlowError(
      "invalid_callback",
      "The identity response is incomplete.",
    );
  }

  const mergedProfile = mergeOAuthClaimProfiles(
    idProfile,
    userProfile,
  );
  return {
    issuer: config.canonicalIssuer,
    subject,
    email: mergedProfile.email,
    emailVerified: mergedProfile.emailVerified,
    name: mergedProfile.name,
  };
}

export function roleAwarePostLoginPath(
  role: string,
  requested: string | null,
): string {
  const safe = sanitizeReturnTo(requested);
  if (role === "SUPER_ADMIN") {
    return safe.startsWith("/admin") ? safe : "/admin/billing";
  }
  return safe === "/dashboard" || safe.startsWith("/dashboard/")
    ? safe
    : "/dashboard";
}

export function oauthErrorMessage(code: string | undefined): string {
  switch (code) {
    case "account_required":
      return "This social account is not linked yet. Log in with your password, then connect it in Settings.";
    case "account_unavailable":
      return "This account is unavailable. Contact your administrator.";
    case "company_unavailable":
      return "This company workspace is unavailable.";
    case "email_unverified":
      return "Your provider did not return a verified email address.";
    case "identity_conflict":
      return "That social account is already linked to another Locate Now user.";
    case "link_email_mismatch":
      return "Use the same verified email as your Locate Now account when linking.";
    case "password_change_required":
      return "Use Forgot password to replace your temporary password before social sign-in.";
    case "provider_denied":
      return "Social sign-in was cancelled before access was granted.";
    case "provider_unavailable":
      return "That social sign-in option still needs its provider credentials.";
    case "reauth_required":
      return "Log in again before connecting a social account.";
    case "session_expired":
      return "That social sign-in attempt expired. Please try again.";
    case "invalid_callback":
    case "provider_error":
      return "Social sign-in could not be completed. Please try again.";
    default:
      return "";
  }
}
