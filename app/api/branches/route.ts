import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { canAddBranch } from "@/lib/billing/service";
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
import { AuditLog, Branch } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createBranchSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(32)
      .regex(
        /^[A-Z0-9][A-Z0-9_-]*$/,
        "Use letters, numbers, hyphens, or underscores.",
      ),
  })
  .strict();

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request);
    await dbConnect();

    const branches = await Branch.find({ companyId: session.companyId })
      .sort({ active: -1, name: 1 })
      .limit(250)
      .lean();

    return jsonSuccess({
      branches: branches.map((branch) => ({
        id: branch._id.toString(),
        name: branch.name,
        code: branch.code,
        active: branch.active,
        createdAt: branch.createdAt,
        updatedAt: branch.updatedAt,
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
    assertRateLimit(`create-branch:${session.companyId}:${ipAddress}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, createBranchSchema);
    await dbConnect();

    const entitlement = await canAddBranch(session.companyId);
    if (!entitlement.allowed) {
      throw new HttpError(
        402,
        "BRANCH_LIMIT_REACHED",
        entitlement.limit > 0
          ? `Your plan includes ${entitlement.limit} active branch${
              entitlement.limit === 1 ? "" : "es"
            }. Upgrade to add another.`
          : "Your current subscription does not include branches.",
        {
          used: entitlement.used,
          limit: entitlement.limit,
          upgradeUrl: "/dashboard/billing",
        },
      );
    }

    let branch;
    try {
      branch = await Branch.create({
        companyId: session.companyId,
        name: input.name,
        code: input.code,
        active: true,
      });
    } catch (error) {
      if (isMongoDuplicateKey(error)) {
        throw new HttpError(
          409,
          "BRANCH_CODE_IN_USE",
          "This branch code is already in use.",
        );
      }
      throw error;
    }

    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "BRANCH_CREATED",
      entityType: "Branch",
      entityId: branch._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: { code: branch.code, name: branch.name },
    }).catch((error: unknown) => {
      console.error("Branch creation audit log failed", error);
    });

    return jsonSuccess(
      {
        branch: {
          id: branch._id.toString(),
          name: branch.name,
          code: branch.code,
          active: branch.active,
          createdAt: branch.createdAt,
        },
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
