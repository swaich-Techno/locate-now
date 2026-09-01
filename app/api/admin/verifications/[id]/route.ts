import { Types } from "mongoose";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import {
  ADMIN_VERIFICATION_ACTIONS,
  reviewBusinessVerification,
  serializeAdminVerification,
} from "@/lib/business/service";
import { MANUAL_EVIDENCE_REVIEW_SOURCES } from "@/models/business-verification";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  AuditLog,
  BusinessVerification,
  Company,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attestationSchema = z
  .object({
    reviewSource: z.enum(MANUAL_EVIDENCE_REVIEW_SOURCES),
    documentCategoriesReviewed: z
      .array(z.string().trim().min(1).max(80))
      .min(1)
      .max(20),
    emailThreadReference: z.string().trim().max(200).optional(),
    attestationConfirmed: z.literal(true),
  })
  .strict();

const actionSchema = z
  .object({
    action: z.enum(ADMIN_VERIFICATION_ACTIONS),
    reason: z.string().trim().max(2_000).optional(),
    internalNotes: z.string().trim().max(5_000).optional(),
    attestation: attestationSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.action === "APPROVE" && !value.attestation) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Manual evidence attestation is required before approving a company.",
        path: ["attestation"],
      });
    }
  });

function assertVerificationId(id: string): void {
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
}

function safeAuditMetadata(
  value: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = [
    "beforeStatus",
    "status",
    "provider",
    "matchedFieldCount",
    "mismatchedFieldCount",
    "reasonProvided",
    "internalNotesUpdated",
    "appealSubmitted",
    "changedFields",
    "emailEvidenceReviewed",
    "evidenceSource",
    "documentCategoriesReviewed",
    "emailThreadReference",
  ] as const;
  return Object.fromEntries(
    allowed.flatMap((key) =>
      value[key] === undefined ? [] : [[key, value[key]]],
    ),
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(request, ["SUPER_ADMIN"]);
    const { id } = await context.params;
    assertVerificationId(id);
    await dbConnect();

    const verification = await BusinessVerification.findById(id).select(
      "+internalNotes +verificationResult",
    );
    if (!verification) {
      throw new HttpError(
        404,
        "BUSINESS_VERIFICATION_NOT_FOUND",
        "Business verification was not found.",
      );
    }
    const [company, audits] = await Promise.all([
      Company.findById(verification.companyId)
        .select("_id name status countryCode createdAt")
        .lean(),
      AuditLog.find({
        companyId: verification.companyId,
        entityType: "BusinessVerification",
        entityId: verification._id.toString(),
      })
        .select(
          "actorEmail actorRole action metadata createdAt",
        )
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
    ]);

    return jsonSuccess({
      verification: serializeAdminVerification(
        verification.toObject(),
      ),
      company: company
        ? {
            id: company._id.toString(),
            name: company.name,
            status: company.status,
            countryCode: company.countryCode,
            createdAt: company.createdAt.toISOString(),
          }
        : null,
      auditHistory: audits.map((audit) => ({
        id: audit._id.toString(),
        actorEmail: audit.actorEmail ?? null,
        actorRole: audit.actorRole ?? null,
        action: audit.action,
        metadata: safeAuditMetadata(audit.metadata),
        createdAt: audit.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession(request, ["SUPER_ADMIN"]);
    const { id } = await context.params;
    assertVerificationId(id);
    assertRateLimit(`admin-verification-review:${session.id}`, {
      limit: 120,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, actionSchema);
    await dbConnect();
    return jsonSuccess(
      await reviewBusinessVerification({
        verificationId: id,
        action: input.action,
        reason: input.reason,
        internalNotes: input.internalNotes,
        attestation: input.attestation,
        actor: {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        },
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
