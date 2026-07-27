import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { z } from "zod";
import {
  hashPassword,
  setSessionCookie,
  toSessionUser,
} from "@/lib/auth";
import { startTrialSubscription } from "@/lib/billing/service";
import { isValidCountryCode } from "@/lib/countries";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  isMongoDuplicateKey,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { AuditLog, Company, User } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid time zone.");

const registerSchema = z
  .object({
    companyName: z.string().trim().min(2).max(120),
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/[a-z]/, "Use at least one lowercase letter.")
      .regex(/[A-Z]/, "Use at least one uppercase letter.")
      .regex(/[0-9]/, "Use at least one number."),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isValidCountryCode, "Choose a valid country."),
    timeZone: timeZoneSchema.default("UTC"),
    acceptTerms: z.literal(true),
    acceptPrivacy: z.literal(true),
  })
  .strict();

function companySlug(name: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 72) || "company";
  return `${base}-${randomBytes(4).toString("hex")}`;
}

export async function POST(request: Request) {
  let createdCompanyId: Types.ObjectId | null = null;

  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`register:${ipAddress}`, {
      limit: 5,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, registerSchema);

    await dbConnect();
    const duplicate = await User.exists({ email: input.email });
    if (duplicate) {
      throw new HttpError(
        409,
        "EMAIL_IN_USE",
        "An account with this email already exists.",
      );
    }

    const now = new Date();
    const ownerId = new Types.ObjectId();
    const companyId = new Types.ObjectId();
    createdCompanyId = companyId;

    const [passwordHash] = await Promise.all([
      hashPassword(input.password),
    ]);

    const company = await Company.create({
      _id: companyId,
      name: input.companyName,
      slug: companySlug(input.companyName),
      ownerId,
      billingEmail: input.email,
      countryCode: input.countryCode,
      timeZone: input.timeZone,
      status: "ACTIVE",
    });

    let user;
    try {
      user = await User.create({
        _id: ownerId,
        companyId,
        fullName: input.fullName,
        email: input.email,
        passwordHash,
        role: "COMPANY_ADMIN",
        status: "ACTIVE",
        sessionVersion: 1,
        locale: "en",
        timeZone: input.timeZone,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
      });
    } catch (error) {
      await Company.deleteOne({ _id: companyId }).catch(() => undefined);
      createdCompanyId = null;
      if (isMongoDuplicateKey(error)) {
        throw new HttpError(
          409,
          "EMAIL_IN_USE",
          "An account with this email already exists.",
        );
      }
      throw error;
    }

    let trialStarted = false;
    try {
      await startTrialSubscription(
        company._id.toString(),
        user._id.toString(),
      );
      trialStarted = true;
    } catch (error) {
      console.error("Trial initialization will be retried", error);
    }

    await AuditLog.create({
      companyId,
      actorId: ownerId,
      actorEmail: user.email,
      actorRole: user.role,
      action: "COMPANY_REGISTERED",
      entityType: "Company",
      entityId: companyId.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: { trialStarted },
    }).catch((error: unknown) => {
      console.error("Registration audit log failed", error);
    });

    const session = toSessionUser(user, { method: "password" });
    await setSessionCookie(session);
    createdCompanyId = null;

    return jsonSuccess(
      {
        user: session,
        company: {
          id: company._id.toString(),
          name: company.name,
          slug: company.slug,
          countryCode: company.countryCode,
          timeZone: company.timeZone,
        },
        trialStarted,
      },
      201,
    );
  } catch (error) {
    if (createdCompanyId) {
      await Promise.allSettled([
        User.deleteMany({ companyId: createdCompanyId }),
        Company.deleteOne({ _id: createdCompanyId }),
      ]);
    }
    return handleRouteError(error);
  }
}
