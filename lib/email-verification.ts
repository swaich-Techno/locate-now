import {
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { dbConnect } from "@/lib/db";
import {
  emailVerificationDevelopmentDiagnosticsEnabled,
  hashEmailVerificationValue,
  oidcClaimCanVerifyAccountEmail,
} from "@/lib/email-verification-security";
import {
  AuditLog,
  User,
  type UserDocument,
} from "@/models/core";
import { EmailVerificationToken } from "@/models/email-verification";

const DEFAULT_VERIFICATION_WINDOW_MINUTES = 60;
const MIN_VERIFICATION_WINDOW_MINUTES = 10;
const MAX_VERIFICATION_WINDOW_MINUTES = 24 * 60;

export const EMAIL_VERIFICATION_GENERIC_MESSAGE =
  "If that active account still needs verification, we sent a new link.";

export const EMAIL_VERIFICATION_INVALID_MESSAGE =
  "This verification link is invalid, has expired, or was already used. Request a new link.";

export type EmailVerificationAuditContext = {
  ipAddress: string;
  userAgent: string;
};

export type EmailVerificationDelivery =
  | "SENT"
  | "NOT_CONFIGURED"
  | "FAILED";

export type EmailVerificationIssueResult = {
  delivery: EmailVerificationDelivery;
  expiresAt?: Date;
  developmentVerifyUrl?: string;
};

type VerificationUser = Pick<
  UserDocument,
  | "_id"
  | "companyId"
  | "email"
  | "fullName"
  | "role"
  | "status"
  | "sessionVersion"
  | "emailVerifiedAt"
>;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function markUserEmailVerifiedFromOidc(input: {
  user: UserDocument;
  providerEmail?: string;
  providerEmailVerified: boolean;
}): Promise<boolean> {
  if (
    input.user.emailVerifiedAt ||
    !oidcClaimCanVerifyAccountEmail({
      accountEmail: input.user.email,
      providerEmail: input.providerEmail,
      providerEmailVerified: input.providerEmailVerified,
    })
  ) {
    return false;
  }

  input.user.emailVerifiedAt = new Date();
  await input.user.save();
  await EmailVerificationToken.updateMany(
    {
      userId: input.user._id,
      consumedAt: null,
      invalidatedAt: null,
    },
    { $set: { invalidatedAt: input.user.emailVerifiedAt } },
  ).catch((error: unknown) => {
    console.error(
      "OIDC email-token invalidation failed",
      safeErrorMessage(error),
    );
  });
  return true;
}

function constantTimeHashEqual(first: string, second: string): boolean {
  const firstBuffer = Buffer.from(first, "hex");
  const secondBuffer = Buffer.from(second, "hex");
  if (firstBuffer.length !== secondBuffer.length) return false;
  return timingSafeEqual(firstBuffer, secondBuffer);
}

function verificationWindowMs(): number {
  const configured = Number(
    process.env.EMAIL_VERIFICATION_TTL_MINUTES,
  );
  const minutes =
    Number.isInteger(configured) &&
    configured >= MIN_VERIFICATION_WINDOW_MINUTES &&
    configured <= MAX_VERIFICATION_WINDOW_MINUTES
      ? configured
      : DEFAULT_VERIFICATION_WINDOW_MINUTES;
  return minutes * 60 * 1_000;
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`.slice(0, 500)
    : "Unknown email verification error";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function configuredApplicationUrl(requestUrl: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "NEXT_PUBLIC_APP_URL is required for email verification links.",
      );
    }
    return new URL(requestUrl).origin;
  }

  const url = new URL(configured);
  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:"
  ) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL must use HTTPS in production.",
    );
  }
  return url.origin;
}

function verificationUrl(
  token: string,
  requestUrl: string,
): string {
  const url = new URL(
    "/verify-email",
    configuredApplicationUrl(requestUrl),
  );
  // A fragment keeps the bearer token out of origin access logs and referrer
  // headers. The client removes it before exchanging it over a same-origin POST.
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

async function sendEmailVerificationEmail(input: {
  email: string;
  fullName: string;
  verifyUrl: string;
  expiresAt: Date;
}): Promise<Exclude<EmailVerificationDelivery, "FAILED">> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.EMAIL_VERIFICATION_EMAIL_FROM?.trim() ||
    process.env.PASSWORD_RESET_EMAIL_FROM?.trim() ||
    process.env.BILLING_EMAIL_FROM?.trim();
  if (!apiKey || !from) return "NOT_CONFIGURED";

  const expirationMinutes = Math.round(
    (input.expiresAt.getTime() - Date.now()) / 60_000,
  );
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.email],
      subject: "Verify your Locate Now work email",
      text: [
        `Hello ${input.fullName},`,
        "",
        "Verify your work email before submitting business verification or using operational tools:",
        input.verifyUrl,
        "",
        `This single-use link expires in ${expirationMinutes} minutes.`,
        "If you did not create this account, you can ignore this email.",
      ].join("\n"),
      html: [
        '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#102a2a;line-height:1.6">',
        '<p style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e">Locate Now account security</p>',
        '<h1 style="font-size:26px;line-height:1.25">Verify your work email</h1>',
        `<p>Hello ${escapeHtml(input.fullName)},</p>`,
        `<p>Verify this email before submitting business verification or using operational tools. This single-use link expires in ${expirationMinutes} minutes.</p>`,
        `<p><a href="${escapeHtml(input.verifyUrl)}" style="display:inline-block;padding:12px 18px;background:#0f766e;color:#fff;text-decoration:none;border-radius:8px;font-weight:700">Verify work email</a></p>`,
        '<p style="color:#58706f">If you did not create this account, you can safely ignore this email.</p>',
        "</div>",
      ].join(""),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(
      `Email verification delivery failed (${response.status}).`,
    );
  }
  return "SENT";
}

async function writeEmailVerificationAudit(input: {
  user?: VerificationUser | null;
  context: EmailVerificationAuditContext;
  action: string;
  metadata: Record<string, unknown>;
}): Promise<void> {
  await AuditLog.create({
    companyId: input.user?.companyId ?? null,
    actorId: input.user?._id ?? null,
    actorEmail: input.user?.email ?? null,
    actorRole: input.user?.role ?? null,
    action: input.action,
    entityType: "User",
    entityId: input.user?._id.toString() ?? null,
    ipAddress: input.context.ipAddress,
    userAgent: input.context.userAgent,
    metadata: input.metadata,
  }).catch((error: unknown) => {
    console.error(
      "Email verification audit failed",
      safeErrorMessage(error),
    );
  });
}

async function createLatestVerificationToken(
  user: VerificationUser,
  requestUrl: string,
): Promise<{
  rawToken: string;
  verifyUrl: string;
  expiresAt: Date;
}> {
  const now = new Date();
  await EmailVerificationToken.init();

  // The partial unique index enforces one active token per user. Retrying
  // safely resolves two concurrent resend requests without exposing either
  // raw token.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await EmailVerificationToken.updateMany(
      {
        userId: user._id,
        consumedAt: null,
        invalidatedAt: null,
      },
      { $set: { invalidatedAt: now } },
    );

    const rawToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(
      Date.now() + verificationWindowMs(),
    );
    try {
      await EmailVerificationToken.create({
        userId: user._id,
        tokenHash: hashEmailVerificationValue(rawToken),
        emailHash: hashEmailVerificationValue(
          normalizeEmail(user.email),
        ),
        expiresAt,
        consumedAt: null,
        invalidatedAt: null,
      });
      return {
        rawToken,
        expiresAt,
        verifyUrl: verificationUrl(rawToken, requestUrl),
      };
    } catch (error) {
      const duplicate =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === 11000;
      if (!duplicate || attempt === 2) throw error;
    }
  }
  throw new Error("Could not create an email verification token.");
}

export async function issueEmailVerificationForUser(input: {
  user: VerificationUser;
  requestUrl: string;
  context: EmailVerificationAuditContext;
}): Promise<EmailVerificationIssueResult> {
  if (
    input.user.status !== "ACTIVE" ||
    input.user.emailVerifiedAt
  ) {
    return { delivery: "NOT_CONFIGURED" };
  }

  const token = await createLatestVerificationToken(
    input.user,
    input.requestUrl,
  );
  let delivery: EmailVerificationDelivery = "FAILED";
  try {
    delivery = await sendEmailVerificationEmail({
      email: input.user.email,
      fullName: input.user.fullName,
      verifyUrl: token.verifyUrl,
      expiresAt: token.expiresAt,
    });
  } catch (error) {
    console.error(
      "Email verification delivery failed",
      safeErrorMessage(error),
    );
  }

  await writeEmailVerificationAudit({
    user: input.user,
    context: input.context,
    action: "EMAIL_VERIFICATION_REQUESTED",
    metadata: {
      accountMatched: true,
      delivery,
      expiresAt: token.expiresAt.toISOString(),
    },
  });

  return {
    delivery,
    expiresAt: token.expiresAt,
    developmentVerifyUrl:
      emailVerificationDevelopmentDiagnosticsEnabled()
        ? token.verifyUrl
        : undefined,
  };
}

export async function requestEmailVerification(input: {
  email: string;
  requestUrl: string;
  context: EmailVerificationAuditContext;
}): Promise<EmailVerificationIssueResult> {
  await dbConnect();
  const email = normalizeEmail(input.email);
  const user = await User.findOne({
    email,
    status: "ACTIVE",
  }).select(
    "_id companyId email fullName role status sessionVersion emailVerifiedAt",
  );

  if (!user || user.emailVerifiedAt) {
    await writeEmailVerificationAudit({
      user: user ?? undefined,
      context: input.context,
      action: "EMAIL_VERIFICATION_REQUESTED",
      metadata: {
        accountMatched: Boolean(user),
        alreadyVerified: Boolean(user?.emailVerifiedAt),
      },
    });
    return { delivery: "NOT_CONFIGURED" };
  }

  return issueEmailVerificationForUser({
    user,
    requestUrl: input.requestUrl,
    context: input.context,
  });
}

export async function consumeEmailVerification(input: {
  token: string;
  context: EmailVerificationAuditContext;
}): Promise<UserDocument | null> {
  await dbConnect();
  const now = new Date();
  const tokenHash = hashEmailVerificationValue(input.token);
  const pending = await EmailVerificationToken.findOne({
    tokenHash,
    consumedAt: null,
    invalidatedAt: null,
    expiresAt: { $gt: now },
  }).select("+tokenHash +emailHash");

  if (!pending) {
    await writeEmailVerificationAudit({
      context: input.context,
      action: "EMAIL_VERIFICATION_REJECTED",
      metadata: { reason: "INVALID_EXPIRED_OR_USED" },
    });
    return null;
  }

  const user = await User.findOne({
    _id: pending.userId,
    status: "ACTIVE",
  }).select(
    "_id companyId email fullName role status sessionVersion emailVerifiedAt",
  );
  const currentEmailHash = user
    ? hashEmailVerificationValue(normalizeEmail(user.email))
    : "";
  if (
    !user ||
    !constantTimeHashEqual(pending.emailHash, currentEmailHash)
  ) {
    await EmailVerificationToken.updateOne(
      { _id: pending._id, consumedAt: null },
      { $set: { invalidatedAt: now } },
    );
    await writeEmailVerificationAudit({
      context: input.context,
      action: "EMAIL_VERIFICATION_REJECTED",
      metadata: { reason: "ACCOUNT_OR_EMAIL_CHANGED" },
    });
    return null;
  }

  const consumed = await EmailVerificationToken.findOneAndUpdate(
    {
      _id: pending._id,
      tokenHash,
      consumedAt: null,
      invalidatedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { consumedAt: now } },
    { new: true },
  );
  if (!consumed) {
    await writeEmailVerificationAudit({
      context: input.context,
      action: "EMAIL_VERIFICATION_REJECTED",
      metadata: { reason: "CONCURRENTLY_USED" },
    });
    return null;
  }

  if (!user.emailVerifiedAt) {
    user.emailVerifiedAt = now;
    await user.save();
  }
  await EmailVerificationToken.updateMany(
    {
      userId: user._id,
      _id: { $ne: consumed._id },
      consumedAt: null,
      invalidatedAt: null,
    },
    { $set: { invalidatedAt: now } },
  );

  await writeEmailVerificationAudit({
    user,
    context: input.context,
    action: "EMAIL_VERIFICATION_COMPLETED",
    metadata: {
      verificationMethod: "EMAIL_LINK",
      currentSessionRevoked: false,
    },
  });
  return user;
}
