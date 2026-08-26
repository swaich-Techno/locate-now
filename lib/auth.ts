import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { dbConnect } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { RuntimeDiagnosticError } from "@/lib/runtime-diagnostics";
import {
  BusinessVerification,
  Company,
  USER_ROLES,
  User,
  type BusinessVerificationStatus,
  type UserDocument,
  type UserRole,
} from "@/models";

const SESSION_ISSUER = "locate-now";
const SESSION_AUDIENCE = "locate-now-web";
const DEFAULT_COOKIE_NAME = "locate_now_session";
const DEFAULT_SESSION_SECONDS = 7 * 24 * 60 * 60;
const DUMMY_PASSWORD_HASH =
  "$2b$12$dDo3cGkTm.GiQx3qbiJX7.ii9LfPWxvFH3nazpyc/8kTPT7apVJ4m";

export const COMPANY_ROLES = ["COMPANY_ADMIN", "DISPATCH"] as const;

export type AuthMethod = "password" | "oauth";

export interface SessionUser {
  id: string;
  companyId?: string;
  fullName: string;
  email: string;
  emailVerifiedAt?: string;
  role: UserRole;
  sessionVersion: number;
  authMethod: AuthMethod;
  authenticatedAt: number;
  twoFactorVerifiedAt?: number;
  sessionId: string;
}

export interface AuthContext extends SessionUser {
  isSuperAdmin: boolean;
  isCompanyAdmin: boolean;
}

export type StartTrialHook = (context: {
  companyId: string;
  ownerId: string;
}) => Promise<void>;

declare global {
  var __locateNowStartTrialHook: StartTrialHook | undefined;
}

function authSettings() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new RuntimeDiagnosticError(
      "REQUIRED_SECRET_MISSING",
      "AUTH_SECRET must contain at least 32 characters.",
    );
  }

  const configuredTtl = Number(process.env.AUTH_SESSION_TTL_SECONDS);
  const ttlSeconds =
    Number.isInteger(configuredTtl) &&
    configuredTtl >= 900 &&
    configuredTtl <= 30 * 24 * 60 * 60
      ? configuredTtl
      : DEFAULT_SESSION_SECONDS;

  return {
    secret: new TextEncoder().encode(secret),
    cookieName:
      process.env.AUTH_COOKIE_NAME?.trim() || DEFAULT_COOKIE_NAME,
    ttlSeconds,
    secure:
      process.env.COOKIE_SECURE === "true" ||
      process.env.NODE_ENV === "production",
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

function constantTimeTextEqual(first: string, second: string): boolean {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  if (firstBuffer.length !== secondBuffer.length) return false;
  return timingSafeEqual(firstBuffer, secondBuffer);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

export function registerStartTrialHook(hook: StartTrialHook): void {
  globalThis.__locateNowStartTrialHook = hook;
}

export async function startCompanyTrial(
  companyId: string,
  ownerId: string,
): Promise<boolean> {
  const hook = globalThis.__locateNowStartTrialHook;
  if (!hook) {
    // Billing can register this hook without making account creation depend on
    // a billing module that is not part of the first standalone release.
    return false;
  }

  await hook({ companyId, ownerId });
  return true;
}

export function toSessionUser(
  user: UserDocument,
  authentication: {
    method?: AuthMethod;
    authenticatedAt?: number;
    twoFactorVerifiedAt?: number;
    sessionId?: string;
  } = {},
): SessionUser {
  return {
    id: user._id.toString(),
    companyId: user.companyId?.toString() || undefined,
    fullName: user.fullName,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString(),
    role: user.role,
    sessionVersion: user.sessionVersion,
    authMethod: authentication.method ?? "password",
    authenticatedAt: authentication.authenticatedAt ?? Date.now(),
    twoFactorVerifiedAt: authentication.twoFactorVerifiedAt,
    sessionId:
      authentication.sessionId ??
      randomBytes(16).toString("base64url"),
  };
}

export async function signSession(user: SessionUser): Promise<string> {
  const { secret, ttlSeconds } = authSettings();
  return new SignJWT({
    companyId: user.companyId,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt,
    name: user.fullName,
    role: user.role,
    sessionVersion: user.sessionVersion,
    authMethod: user.authMethod,
    authTime: user.authenticatedAt,
    mfaTime: user.twoFactorVerifiedAt,
    amr: user.twoFactorVerifiedAt
      ? [user.authMethod, "totp"]
      : [user.authMethod],
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setJti(user.sessionId)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secret);
}

export async function verifySessionToken(token: string): Promise<SessionUser> {
  const { secret } = authSettings();
  const { payload } = await jwtVerify(token, secret, {
    issuer: SESSION_ISSUER,
    audience: SESSION_AUDIENCE,
    algorithms: ["HS256"],
  });

  if (
    !payload.sub ||
    typeof payload.email !== "string" ||
    typeof payload.name !== "string" ||
    !validRole(payload.role) ||
    typeof payload.sessionVersion !== "number"
  ) {
    throw new Error("Invalid session claims.");
  }

  const authMethod: AuthMethod =
    payload.authMethod === "oauth" ? "oauth" : "password";
  const authenticatedAt =
    typeof payload.authTime === "number"
      ? payload.authTime
      : typeof payload.iat === "number"
        ? payload.iat * 1_000
        : 0;
  if (!Number.isFinite(authenticatedAt) || authenticatedAt <= 0) {
    throw new Error("Invalid authentication time.");
  }
  const twoFactorVerifiedAt =
    typeof payload.mfaTime === "number" &&
    Number.isFinite(payload.mfaTime) &&
    payload.mfaTime > 0
      ? payload.mfaTime
      : undefined;
  const sessionId =
    typeof payload.jti === "string" && payload.jti
      ? payload.jti
      : createHash("sha256").update(token).digest("base64url");

  return {
    id: payload.sub,
    companyId:
      typeof payload.companyId === "string" ? payload.companyId : undefined,
    fullName: payload.name,
    email: payload.email,
    emailVerifiedAt:
      typeof payload.emailVerifiedAt === "string"
        ? payload.emailVerifiedAt
        : undefined,
    role: payload.role,
    sessionVersion: payload.sessionVersion,
    authMethod,
    authenticatedAt,
    twoFactorVerifiedAt,
    sessionId,
  };
}

function tokenFromCookieHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const { cookieName } = authSettings();

  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== cookieName) continue;
    return part.slice(separator + 1).trim() || null;
  }
  return null;
}

export async function getSession(
  request?: Request,
): Promise<SessionUser | null> {
  let token: string | null;
  if (request) {
    token = tokenFromCookieHeader(request.headers.get("cookie"));
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(authSettings().cookieName)?.value ?? null;
  }

  if (!token) return null;
  try {
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const settings = authSettings();
  const cookieStore = await cookies();
  cookieStore.set(settings.cookieName, await signSession(user), {
    httpOnly: true,
    secure: settings.secure,
    sameSite: "lax",
    path: "/",
    maxAge: settings.ttlSeconds,
    priority: "high",
  });
}

export async function clearSessionCookie(): Promise<void> {
  const settings = authSettings();
  const cookieStore = await cookies();
  cookieStore.set(settings.cookieName, "", {
    httpOnly: true,
    secure: settings.secure,
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
    priority: "high",
  });
}

export async function requireSession(
  request?: Request,
  allowedRoles?: readonly UserRole[],
): Promise<AuthContext> {
  const session = await getSession(request);
  if (!session) {
    throw new HttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  }

  await dbConnect();
  const user = await User.findById(session.id);
  if (!user || user.status !== "ACTIVE") {
    throw new HttpError(
      403,
      "ACCOUNT_UNAVAILABLE",
      "This account is unavailable. Contact your administrator.",
    );
  }
  if (
    user.sessionVersion !== session.sessionVersion ||
    user.role !== session.role ||
    user.email !== session.email
  ) {
    throw new HttpError(
      401,
      "SESSION_EXPIRED",
      "Your session has changed. Sign in again.",
    );
  }
  if (user.twoFactorEnabled && !session.twoFactorVerifiedAt) {
    throw new HttpError(
      401,
      "TWO_FACTOR_REQUIRED",
      "Complete two-factor authentication to continue.",
    );
  }
  if (user.mustChangePassword) {
    throw new HttpError(
      403,
      "PASSWORD_CHANGE_REQUIRED",
      "Set a new password with Forgot password before continuing.",
    );
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "You do not have permission to perform this action.",
    );
  }
  if (
    user.role === "SUPER_ADMIN" &&
    allowedRoles?.includes("SUPER_ADMIN") &&
    !user.emailVerifiedAt
  ) {
    throw new HttpError(
      403,
      "EMAIL_VERIFICATION_REQUIRED",
      "Verify your administrator email before using the control center.",
      {
        verificationUrl:
          "/verify-email?next=%2Fadmin%2Fbilling",
      },
    );
  }

  if (user.role !== "SUPER_ADMIN") {
    if (!user.companyId) {
      throw new HttpError(
        403,
        "COMPANY_REQUIRED",
        "This account is not connected to a company.",
      );
    }
    const company = await Company.findById(user.companyId)
      .select("status")
      .lean();
    if (!company || company.status !== "ACTIVE") {
      throw new HttpError(
        403,
        "COMPANY_UNAVAILABLE",
        "This company account is unavailable.",
      );
    }
  }

  const current = toSessionUser(user, {
    method: session.authMethod,
    authenticatedAt: session.authenticatedAt,
    twoFactorVerifiedAt: session.twoFactorVerifiedAt,
    sessionId: session.sessionId,
  });
  return {
    ...current,
    isSuperAdmin: current.role === "SUPER_ADMIN",
    isCompanyAdmin: current.role === "COMPANY_ADMIN",
  };
}

export async function getActiveSession(
  allowedRoles?: readonly UserRole[],
): Promise<AuthContext | null> {
  try {
    return await requireSession(undefined, allowedRoles);
  } catch {
    return null;
  }
}

export async function requireCompanySession(
  request?: Request,
  allowedRoles: readonly UserRole[] = COMPANY_ROLES,
): Promise<AuthContext & { companyId: string }> {
  const session = await requireSession(request, allowedRoles);
  if (!session.companyId) {
    throw new HttpError(
      403,
      "COMPANY_REQUIRED",
      "This action requires a company account.",
    );
  }
  return { ...session, companyId: session.companyId };
}

export function assertVerifiedEmail(
  session: SessionUser,
): asserts session is SessionUser & { emailVerifiedAt: string } {
  if (!session.emailVerifiedAt) {
    throw new HttpError(
      403,
      "EMAIL_VERIFICATION_REQUIRED",
      "Verify your work email before using this feature.",
      {
        verificationUrl:
          "/verify-email?next=%2Fdashboard%2Fverification",
      },
    );
  }
}

export async function requireVerifiedEmailSession(
  request?: Request,
  allowedRoles?: readonly UserRole[],
): Promise<AuthContext & { emailVerifiedAt: string }> {
  const session = await requireSession(request, allowedRoles);
  assertVerifiedEmail(session);
  return session;
}

export async function getCompanyVerificationStatus(
  companyId: string,
): Promise<BusinessVerificationStatus | null> {
  await dbConnect();
  const verification = await BusinessVerification.findOne({ companyId })
    .select("verificationStatus")
    .lean();
  return verification?.verificationStatus ?? null;
}

export async function requireVerifiedCompanySession(
  request?: Request,
  allowedRoles: readonly UserRole[] = COMPANY_ROLES,
): Promise<
  AuthContext & { companyId: string; emailVerifiedAt: string }
> {
  const session = await requireCompanySession(request, allowedRoles);
  assertVerifiedEmail(session);
  const verificationStatus = await getCompanyVerificationStatus(
    session.companyId,
  );
  if (verificationStatus !== "VERIFIED") {
    throw new HttpError(
      403,
      verificationStatus === "SUSPENDED"
        ? "BUSINESS_VERIFICATION_SUSPENDED"
        : "BUSINESS_VERIFICATION_REQUIRED",
      verificationStatus === "SUSPENDED"
        ? "Business verification is suspended. Contact Locate Now support."
        : "Complete business verification before using this feature.",
      {
        verificationStatus: verificationStatus ?? "NOT_STARTED",
        verificationUrl: "/dashboard/settings",
      },
    );
  }
  return session;
}

async function verifyBootstrapCredentials(
  email: string,
  password: string,
): Promise<boolean> {
  const configuredEmail = normalizeEmail(
    process.env.SUPER_ADMIN_EMAIL?.trim() ?? "",
  );
  const candidateEmailHash = createHash("sha256")
    .update(normalizeEmail(email), "utf8")
    .digest("hex");
  const configuredEmailHash = createHash("sha256")
    .update(configuredEmail, "utf8")
    .digest("hex");
  const emailMatches =
    Boolean(configuredEmail) &&
    constantTimeTextEqual(candidateEmailHash, configuredEmailHash);

  const configuredHash = process.env.SUPER_ADMIN_PASSWORD_HASH?.trim();
  if (configuredHash) {
    const passwordMatches = await verifyPassword(
      password,
      configuredHash,
    );
    return emailMatches && passwordMatches;
  }

  await verifyPassword(password, DUMMY_PASSWORD_HASH);
  if (process.env.NODE_ENV === "production") return false;
  const configuredPassword = process.env.SUPER_ADMIN_PASSWORD;
  return Boolean(
    emailMatches &&
      configuredPassword &&
      constantTimeTextEqual(password, configuredPassword),
  );
}

async function bootstrapSuperAdmin(
  email: string,
  password: string,
): Promise<UserDocument | null> {
  if (!(await verifyBootstrapCredentials(email, password))) return null;

  const normalizedEmail = normalizeEmail(email);
  const configuredHash = process.env.SUPER_ADMIN_PASSWORD_HASH?.trim();
  const passwordHash = configuredHash || (await hashPassword(password));
  const fullName =
    process.env.SUPER_ADMIN_NAME?.trim().slice(0, 100) || "Locate Now Admin";
  const now = new Date();

  try {
    return await User.create({
      companyId: null,
      fullName,
      email: normalizedEmail,
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
      sessionVersion: 1,
      locale: "en",
      timeZone: "UTC",
      termsAcceptedAt: now,
      privacyAcceptedAt: now,
      emailVerifiedAt: now,
      lastLoginAt: null,
    });
  } catch (error) {
    const duplicate =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === 11000;
    if (duplicate) return null;
    throw error;
  }
}

export async function authenticateCredentials(
  email: string,
  password: string,
): Promise<UserDocument> {
  await dbConnect();
  const normalizedEmail = normalizeEmail(email);
  let user = await User.findOne({ email: normalizedEmail }).select(
    "+passwordHash",
  );
  if (!user) {
    user = await bootstrapSuperAdmin(email, password);
    if (!user) {
      throw new HttpError(
        401,
        "INVALID_CREDENTIALS",
        "The email or password is incorrect.",
      );
    }
  }
  const valid =
    Boolean(user?.passwordHash) &&
    (await verifyPassword(password, user?.passwordHash ?? ""));

  if (!user || !valid) {
    throw new HttpError(
      401,
      "INVALID_CREDENTIALS",
      "The email or password is incorrect.",
    );
  }
  if (user.status !== "ACTIVE") {
    throw new HttpError(
      403,
      "ACCOUNT_UNAVAILABLE",
      "This account is unavailable. Contact your administrator.",
    );
  }

  if (user.role !== "SUPER_ADMIN") {
    const company = user.companyId
      ? await Company.findById(user.companyId).select("status").lean()
      : null;
    if (!company || company.status !== "ACTIVE") {
      throw new HttpError(
        403,
        "COMPANY_UNAVAILABLE",
        "This company account is unavailable.",
      );
    }
  }
  if (user.mustChangePassword) {
    throw new HttpError(
      403,
      "PASSWORD_CHANGE_REQUIRED",
      "Use Forgot password to replace your temporary password before signing in.",
    );
  }

  return user;
}
