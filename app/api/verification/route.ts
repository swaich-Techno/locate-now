import { z } from "zod";
import { requireCompanySession } from "@/lib/auth";
import {
  getCompanyVerificationView,
  updateBusinessVerificationDraft,
} from "@/lib/business/service";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
  readJson,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const optionalUrl = z.union([
  z.literal(""),
  z.string().trim().url().max(500),
]);

const updateVerificationSchema = z
  .object({
    website: optionalUrl.optional(),
    publicBusinessProfile: optionalUrl.optional(),
    stateBusinessRegistrationNumber: z
      .string()
      .trim()
      .max(80)
      .optional(),
    stateBusinessRegistrationState: z
      .string()
      .trim()
      .max(80)
      .optional(),
    repairFacilityLicenseNumber: z
      .string()
      .trim()
      .max(120)
      .optional(),
    towingLicenseNumber: z.string().trim().max(120).optional(),
    taxRegistrationType: z.string().trim().max(40).optional(),
    taxRegistrationLastFour: z
      .union([z.literal(""), z.string().trim().regex(/^\d{4}$/)])
      .optional(),
    applicantResponse: z.string().trim().max(2_000).optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "Provide at least one verification detail to update.",
  });

export async function GET(request: Request) {
  try {
    const session = await requireCompanySession(request);
    await dbConnect();
    return jsonSuccess(
      await getCompanyVerificationView(session.companyId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    assertRateLimit(`verification-draft:${session.id}`, {
      limit: 20,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, updateVerificationSchema);
    await dbConnect();
    return jsonSuccess(
      await updateBusinessVerificationDraft(
        session.companyId,
        input,
        {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        },
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
