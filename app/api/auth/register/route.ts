import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { after } from "next/server";
import { z } from "zod";
import {
  hashPassword,
  setSessionCookie,
  toSessionUser,
} from "@/lib/auth";
import { createBusinessVerificationDraft } from "@/lib/business/service";
import {
  BUSINESS_TYPES,
  isMotorCarrierBusiness,
} from "@/lib/business/types";
import { isValidCountryCode } from "@/lib/countries";
import { dbConnect } from "@/lib/db";
import {
  issueEmailVerificationForUser,
  type EmailVerificationIssueResult,
} from "@/lib/email-verification";
import {
  emailVerificationDevelopmentDiagnosticsEnabled,
} from "@/lib/email-verification-security";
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
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  applyTrustedDeviceCookie,
  bindTrustedDeviceToAccount,
  resolveOrCreateTrustedDevice,
} from "@/lib/trial/device";
import {
  AuditLog,
  BusinessVerification,
  Company,
  User,
} from "@/models";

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

const internationalPhoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+[1-9]\d{7,14}$/,
    "Use an international phone number beginning with + and country code.",
  );

const optionalText = (maximum: number) =>
  z.string().trim().max(maximum).optional();

const registerSchema = z
  .object({
    companyName: z.string().trim().min(2).max(160),
    dbaName: optionalText(160),
    businessType: z.enum(BUSINESS_TYPES),
    fullName: z.string().trim().min(2).max(100),
    representativeJobTitle: z.string().trim().min(2).max(120),
    representativePhone: internationalPhoneSchema,
    businessPhone: internationalPhoneSchema,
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
    registeredBusinessAddress: z.string().trim().min(5).max(500),
    city: z.string().trim().min(2).max(120),
    stateOrProvince: z.string().trim().min(2).max(80),
    postalCode: z.string().trim().min(2).max(24),
    website: optionalText(500),
    publicBusinessProfile: optionalText(500),
    usdotNumber: optionalText(24),
    mcNumber: optionalText(24),
    mxNumber: optionalText(24),
    ffNumber: optionalText(24),
    stateBusinessRegistrationNumber: optionalText(80),
    timeZone: timeZoneSchema.default("UTC"),
    installationRecoveryId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .optional(),
    deviceSignals: z
      .object({
        timezone: z.string().trim().min(1).max(80),
        locale: z.string().trim().min(1).max(35),
        screenSizeBucket: z.enum([
          "SMALL",
          "MEDIUM",
          "LARGE",
          "XLARGE",
          "UNKNOWN",
        ]),
      })
      .strict(),
    authorityConfirmed: z.literal(true),
    acceptTerms: z.literal(true),
    acceptPrivacy: z.literal(true),
  })
  .strict()
  .superRefine((input, context) => {
    const carrier = isMotorCarrierBusiness(input.businessType);
    if (
      input.countryCode === "US" &&
      carrier &&
      !input.usdotNumber?.trim()
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["usdotNumber"],
        message: "A USDOT number is required for US carriers and fleets.",
      });
    }
    if (
      (input.countryCode !== "US" || !carrier) &&
      !input.stateBusinessRegistrationNumber?.trim()
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stateBusinessRegistrationNumber"],
        message:
          "A business-registration number is required for this business type.",
      });
    }
    if (
      !carrier &&
      !input.website?.trim() &&
      !input.publicBusinessProfile?.trim()
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["website"],
        message:
          "Repair and roadside businesses need a website or public business profile.",
      });
    }
  });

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
  let trustedCookieToken: string | undefined;

  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`register:${ipAddress}`, {
      limit: 5,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit("register-ip", ipAddress, {
      limit: 8,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, registerSchema, 16_384);

    const database = await dbConnect();
    if (await User.exists({ email: input.email })) {
      throw new HttpError(
        409,
        "EMAIL_IN_USE",
        "An account with this email already exists.",
      );
    }
    const trustedDevice = await resolveOrCreateTrustedDevice({
      request,
      recoveryId: input.installationRecoveryId,
      signals: input.deviceSignals,
      ipAddress,
      userAgent: getUserAgent(request),
    });
    trustedCookieToken = trustedDevice.cookieToken;

    const now = new Date();
    const ownerId = new Types.ObjectId();
    const companyId = new Types.ObjectId();
    const passwordHash = await hashPassword(input.password);
    const transaction = await database.startSession();

    try {
      await transaction.withTransaction(async () => {
        const companyRecord = new Company({
          _id: companyId,
          name: input.companyName,
          slug: companySlug(input.companyName),
          ownerId,
          billingEmail: input.email,
          countryCode: input.countryCode,
          timeZone: input.timeZone,
          status: "ACTIVE",
          onboardingComplete: false,
        });
        await companyRecord.save({ session: transaction });

        const userRecord = new User({
          _id: ownerId,
          companyId,
          fullName: input.fullName,
          email: input.email,
          emailVerifiedAt: null,
          passwordHash,
          role: "COMPANY_ADMIN",
          status: "ACTIVE",
          sessionVersion: 1,
          locale: "en",
          timeZone: input.timeZone,
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
        });
        await userRecord.save({ session: transaction });

        await createBusinessVerificationDraft(
          {
            companyId,
            country: input.countryCode,
            businessType: input.businessType,
            legalBusinessName: input.companyName,
            dbaName: input.dbaName,
            businessEmail: input.email,
            businessPhone: input.businessPhone,
            website: input.website,
            publicBusinessProfile: input.publicBusinessProfile,
            registeredBusinessAddress: input.registeredBusinessAddress,
            city: input.city,
            stateOrProvince: input.stateOrProvince,
            postalCode: input.postalCode,
            usdotNumber: input.usdotNumber,
            mcNumber: input.mcNumber,
            mxNumber: input.mxNumber,
            ffNumber: input.ffNumber,
            stateBusinessRegistrationNumber:
              input.stateBusinessRegistrationNumber,
            stateBusinessRegistrationState: input.stateOrProvince,
            authorizedRepresentativeName: input.fullName,
            authorizedRepresentativeJobTitle:
              input.representativeJobTitle,
            authorizedRepresentativePhone:
              input.representativePhone,
            authorityConfirmed: true,
            authorityConfirmedAt: now,
          },
          transaction,
        );
        await bindTrustedDeviceToAccount({
          deviceId: trustedDevice.device._id,
          companyId,
          userId: ownerId,
          session: transaction,
        });
      });
    } finally {
      await transaction.endSession();
    }

    const [company, user, verification] = await Promise.all([
      Company.findById(companyId),
      User.findById(ownerId),
      BusinessVerification.findOne({ companyId }),
    ]);
    if (!company || !user || !verification) {
      throw new HttpError(
        503,
        "REGISTRATION_FAILED",
        "The business workspace could not be created. Please try again.",
      );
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
      metadata: {
        businessType: input.businessType,
        verificationStatus: verification.verificationStatus,
        trialStarted: false,
      },
    }).catch((error: unknown) => {
      console.error("Registration audit log failed", error);
    });

    let emailVerification:
      | EmailVerificationIssueResult
      | undefined;
    const issueVerification = () =>
      issueEmailVerificationForUser({
        user,
        requestUrl: request.url,
        context: {
          ipAddress,
          userAgent: getUserAgent(request),
        },
      });
    if (emailVerificationDevelopmentDiagnosticsEnabled()) {
      try {
        emailVerification = await issueVerification();
      } catch (error) {
        console.error(
          "Initial email verification request failed",
          error instanceof Error
            ? `${error.name}: ${error.message}`.slice(0, 500)
            : "Unknown email verification error",
        );
      }
    } else {
      after(async () => {
        try {
          await issueVerification();
        } catch (error) {
          console.error(
            "Deferred initial email verification request failed",
            error instanceof Error
              ? `${error.name}: ${error.message}`.slice(0, 500)
              : "Unknown deferred email verification error",
          );
        }
      });
    }

    const session = toSessionUser(user, { method: "password" });
    await setSessionCookie(session);
    const response = jsonSuccess(
      {
        user: session,
        company: {
          id: company._id.toString(),
          name: company.name,
          slug: company.slug,
          countryCode: company.countryCode,
          timeZone: company.timeZone,
        },
        verification: {
          id: verification._id.toString(),
          status: verification.verificationStatus,
          businessType: verification.businessType,
        },
        installationRecoveryId: trustedDevice.recoveryId,
        trialStarted: false,
        emailVerification: {
          required: true,
          delivery:
            emailVerification?.delivery ??
            (emailVerificationDevelopmentDiagnosticsEnabled()
              ? "FAILED"
              : "QUEUED"),
        },
        developmentVerifyUrl:
          emailVerification?.developmentVerifyUrl,
        redirectTo:
          emailVerification?.developmentVerifyUrl ??
          "/verify-email?next=%2Fdashboard%2Fverification",
      },
      201,
    );
    if (trustedCookieToken) {
      applyTrustedDeviceCookie(response, trustedCookieToken);
    }
    return response;
  } catch (error) {
    if (isMongoDuplicateKey(error)) {
      return handleRouteError(
        new HttpError(
          409,
          "BUSINESS_OR_EMAIL_IN_USE",
          "An account or business verification with these details already exists.",
        ),
      );
    }
    const response = handleRouteError(error);
    if (trustedCookieToken) {
      applyTrustedDeviceCookie(response, trustedCookieToken);
    }
    return response;
  }
}
