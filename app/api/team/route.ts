import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  hashPassword,
  requireVerifiedCompanySession,
} from "@/lib/auth";
import { canAddUser } from "@/lib/billing/service";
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

const createDispatcherSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

function temporaryPassword(): string {
  return `Ln!${randomBytes(24).toString("base64url")}9aA`;
}

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    await dbConnect();

    const users = await User.find({
      companyId: session.companyId,
      role: { $in: ["COMPANY_ADMIN", "DISPATCH"] },
    })
      .select(
        "_id fullName email role status mustChangePassword invitedAt lastLoginAt createdAt",
      )
      .sort({ role: 1, fullName: 1 })
      .limit(250)
      .lean();

    return jsonSuccess({
      team: users.map((user) => ({
        id: user._id.toString(),
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        status: user.status,
        mustChangePassword: user.mustChangePassword,
        invitedAt: user.invitedAt ?? null,
        lastLoginAt: user.lastLoginAt ?? null,
        createdAt: user.createdAt,
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    const ipAddress = getClientIp(request);
    assertRateLimit(`create-dispatcher:${session.companyId}:${ipAddress}`, {
      limit: 20,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, createDispatcherSchema);
    await dbConnect();

    const entitlement = await canAddUser(session.companyId, "DISPATCH");
    if (!entitlement.allowed) {
      throw new HttpError(
        402,
        "DISPATCH_USER_LIMIT_REACHED",
        entitlement.limit > 0
          ? `Your plan includes ${entitlement.limit} active dispatch user${
              entitlement.limit === 1 ? "" : "s"
            }. Upgrade to add another.`
          : "Your current subscription does not include dispatch users.",
        {
          used: entitlement.used,
          limit: entitlement.limit,
          upgradeUrl: "/dashboard/billing",
        },
      );
    }

    if (await User.exists({ email: input.email })) {
      throw new HttpError(
        409,
        "EMAIL_IN_USE",
        "An account with this email already exists.",
      );
    }

    const company = await Company.findById(session.companyId)
      .select("timeZone")
      .lean();
    if (!company) {
      throw new HttpError(
        404,
        "COMPANY_NOT_FOUND",
        "Company account not found.",
      );
    }

    const password = temporaryPassword();
    let dispatcher;
    try {
      dispatcher = await User.create({
        companyId: session.companyId,
        fullName: input.fullName,
        email: input.email,
        passwordHash: await hashPassword(password),
        role: "DISPATCH",
        status: "ACTIVE",
        sessionVersion: 1,
        locale: "en",
        timeZone: company.timeZone,
        mustChangePassword: true,
        invitedAt: new Date(),
        invitedById: session.id,
        termsAcceptedAt: null,
        privacyAcceptedAt: null,
      });
    } catch (error) {
      if (isMongoDuplicateKey(error)) {
        throw new HttpError(
          409,
          "EMAIL_IN_USE",
          "An account with this email already exists.",
        );
      }
      throw error;
    }

    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "DISPATCH_USER_CREATED",
      entityType: "User",
      entityId: dispatcher._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: { dispatcherEmail: dispatcher.email },
    }).catch((error: unknown) => {
      console.error("Dispatcher creation audit log failed", error);
    });

    return jsonSuccess(
      {
        user: {
          id: dispatcher._id.toString(),
          fullName: dispatcher.fullName,
          email: dispatcher.email,
          role: dispatcher.role,
          status: dispatcher.status,
          mustChangePassword: true,
        },
        temporaryPassword: password,
        passwordNotice:
          "Copy this temporary password now. It will not be shown again.",
        entitlement: {
          used: entitlement.used + 1,
          limit: entitlement.limit,
        },
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
