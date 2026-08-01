import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { AuditLog, User, type UserDocument } from "@/models/core";
import { PasswordResetToken } from "@/models/password-reset";

const RESET_WINDOW_MS = 30 * 60 * 1_000;

export const PASSWORD_RESET_GENERIC_MESSAGE =
  "If an active account matches that email, we sent a password reset link.";

export const PASSWORD_RESET_INVALID_MESSAGE =
  "This password reset link is invalid or has expired. Request a new link.";

export type PasswordResetAuditContext = {
  ipAddress: string;
  userAgent: string;
};

type PasswordResetDelivery = "SENT" | "NOT_CONFIGURED" | "FAILED";

type ResetUser = Pick<
  UserDocument,
  "_id" | "companyId" | "email" | "fullName" | "role"
>;

class PasswordResetConcurrencyError extends Error {
  constructor() {
    super("The password reset token was used concurrently.");
    this.name = "PasswordResetConcurrencyError";
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function tokenDigest(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`.slice(0, 500)
    : "Unknown password reset error";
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
        "NEXT_PUBLIC_APP_URL is required for password reset links.",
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

async function sendPasswordResetEmail(input: {
  email: string;
  fullName: string;
  resetUrl: string;
}): Promise<Exclude<PasswordResetDelivery, "FAILED">> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.PASSWORD_RESET_EMAIL_FROM?.trim() ||
    process.env.BILLING_EMAIL_FROM?.trim();
  if (!apiKey || !from) return "NOT_CONFIGURED";

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.email],
      subject: "Reset your Locate Now password",
      text: [
        `Hello ${input.fullName},`,
        "",
        "Use this secure link to choose a new Locate Now password:",
        input.resetUrl,
        "",
        "The link expires in 30 minutes and can be used only once.",
        "If you did not request this change, you can ignore this email.",
      ].join("\n"),
      html: [
        '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#102a2a;line-height:1.6">',
        '<p style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e">Locate Now account security</p>',
        `<h1 style="font-size:26px;line-height:1.25">Reset your password</h1>`,
        `<p>Hello ${escapeHtml(input.fullName)},</p>`,
        "<p>Use the secure button below to choose a new password. This link expires in 30 minutes and can be used only once.</p>",
        `<p><a href="${escapeHtml(input.resetUrl)}" style="display:inline-block;padding:12px 18px;background:#0369a1;color:#fff;text-decoration:none;border-radius:8px;font-weight:700">Choose a new password</a></p>`,
        '<p style="color:#58706f">If you did not request this change, you can safely ignore this email.</p>',
        "</div>",
      ].join(""),
    }),
  });

  if (!response.ok) {
    throw new Error(`Password reset email delivery failed (${response.status}).`);
  }
  return "SENT";
}

async function writePasswordResetAudit(input: {
  user?: ResetUser | null;
  context: PasswordResetAuditContext;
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
    console.error("Password reset audit failed", safeErrorMessage(error));
  });
}

export async function requestPasswordReset(input: {
  email: string;
  requestUrl: string;
  context: PasswordResetAuditContext;
}): Promise<void> {
  await dbConnect();
  const email = normalizeEmail(input.email);
  const user = await User.findOne({
    email,
    status: "ACTIVE",
  }).select("_id companyId email fullName role sessionVersion");

  if (!user) {
    await writePasswordResetAudit({
      context: input.context,
      action: "PASSWORD_RESET_REQUESTED",
      metadata: { accountMatched: false },
    });
    return;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESET_WINDOW_MS);
  const token = randomBytes(32).toString("base64url");

  await PasswordResetToken.init();
  await PasswordResetToken.create({
    userId: user._id,
    tokenHash: tokenDigest(token),
    sessionVersionAtIssue: user.sessionVersion,
    expiresAt,
    consumedAt: null,
  });

  const resetUrl = new URL(
    "/reset-password",
    configuredApplicationUrl(input.requestUrl),
  );
  // Keep this bearer token out of HTTP requests, reverse-proxy logs,
  // referrers, and server-rendered search parameters. The client scrubs the
  // fragment before it renders the password form.
  resetUrl.hash = new URLSearchParams({ token }).toString();

  let delivery: PasswordResetDelivery = "FAILED";
  try {
    delivery = await sendPasswordResetEmail({
      email: user.email,
      fullName: user.fullName,
      resetUrl: resetUrl.toString(),
    });
  } catch (error) {
    console.error(
      "Password reset email delivery failed",
      safeErrorMessage(error),
    );
  }

  await writePasswordResetAudit({
    user,
    context: input.context,
    action: "PASSWORD_RESET_REQUESTED",
    metadata: {
      accountMatched: true,
      delivery,
      expiresAt: expiresAt.toISOString(),
    },
  });
}

export async function confirmPasswordReset(input: {
  token: string;
  password: string;
  context: PasswordResetAuditContext;
}): Promise<boolean> {
  const passwordHash = await hashPassword(input.password);
  const database = await dbConnect();
  const now = new Date();
  const digest = tokenDigest(input.token);
  let completedUser: ResetUser | null = null;
  let rejectionReason = "INVALID_EXPIRED_OR_USED";
  const transaction = await database.startSession();
  try {
    await transaction.withTransaction(async () => {
      completedUser = null;
      rejectionReason = "INVALID_EXPIRED_OR_USED";

      const reset = await PasswordResetToken.findOne({
        tokenHash: digest,
        consumedAt: null,
        expiresAt: { $gt: now },
      }).session(transaction);
      if (!reset) return;

      const user = await User.findOneAndUpdate(
        {
          _id: reset.userId,
          status: "ACTIVE",
          sessionVersion: reset.sessionVersionAtIssue,
        },
        {
          $set: {
            passwordHash,
            passwordChangedAt: now,
            mustChangePassword: false,
          },
          $inc: { sessionVersion: 1 },
        },
        {
          new: true,
          runValidators: true,
          session: transaction,
        },
      ).select("_id companyId email fullName role");
      if (!user) {
        rejectionReason = "ACCOUNT_UNAVAILABLE";
        return;
      }

      const consumed = await PasswordResetToken.updateOne(
        {
          _id: reset._id,
          tokenHash: digest,
          consumedAt: null,
          expiresAt: { $gt: now },
        },
        { $set: { consumedAt: now } },
        { session: transaction },
      );
      if (consumed.modifiedCount !== 1) {
        throw new PasswordResetConcurrencyError();
      }

      await PasswordResetToken.updateMany(
        {
          userId: user._id,
          _id: { $ne: reset._id },
          consumedAt: null,
        },
        { $set: { consumedAt: now } },
        { session: transaction },
      );
      completedUser = user;
    });
  } catch (error) {
    if (!(error instanceof PasswordResetConcurrencyError)) throw error;
    completedUser = null;
    rejectionReason = "CONCURRENTLY_USED";
  } finally {
    await transaction.endSession();
  }

  // Audits deliberately happen only after the transaction has committed or
  // aborted, so audit availability cannot partially apply a password reset.
  if (!completedUser) {
    await writePasswordResetAudit({
      context: input.context,
      action: "PASSWORD_RESET_REJECTED",
      metadata: { reason: rejectionReason },
    });
    return false;
  }
  await writePasswordResetAudit({
    user: completedUser,
    context: input.context,
    action: "PASSWORD_RESET_COMPLETED",
    metadata: { sessionsRevoked: true },
  });
  return true;
}
