import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import {
  BUSINESS_VERIFICATION_STATUSES,
  BusinessVerification,
  Company,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.enum(BUSINESS_VERIFICATION_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(10).max(50).default(25),
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(request: Request) {
  try {
    await requireSession(request, ["SUPER_ADMIN"]);
    await dbConnect();
    const url = new URL(request.url);
    const input = querySchema.safeParse({
      status: url.searchParams.get("status") || undefined,
      search: url.searchParams.get("search") || undefined,
      page: url.searchParams.get("page") || 1,
      limit: url.searchParams.get("limit") || 25,
    });
    if (!input.success) {
      throw new HttpError(
        422,
        "INVALID_VERIFICATION_FILTERS",
        "Check the verification queue filters.",
        input.error.flatten(),
      );
    }

    const filter: Record<string, unknown> = {};
    if (input.data.status) {
      filter.verificationStatus = input.data.status;
    }
    if (input.data.search) {
      const search = new RegExp(
        escapeRegExp(input.data.search),
        "i",
      );
      filter.$or = [
        { legalBusinessName: search },
        { dbaName: search },
        { businessEmail: search },
        { businessPhone: search },
        { usdotNumber: search },
        { stateBusinessRegistrationNumber: search },
      ];
    }

    const [records, total, counts] = await Promise.all([
      BusinessVerification.find(filter)
        .select(
          [
            "companyId",
            "country",
            "businessType",
            "legalBusinessName",
            "dbaName",
            "businessEmail",
            "businessPhone",
            "usdotNumber",
            "stateBusinessRegistrationNumber",
            "verificationDocuments.documentType",
            "verificationDocuments.uploadedAt",
            "verificationMethod",
            "verificationStatus",
            "verificationRiskScore",
            "submittedAt",
            "appealedAt",
            "updatedAt",
          ].join(" "),
        )
        .sort({ submittedAt: 1, createdAt: 1, _id: 1 })
        .skip((input.data.page - 1) * input.data.limit)
        .limit(input.data.limit)
        .lean(),
      BusinessVerification.countDocuments(filter),
      BusinessVerification.aggregate<{
        _id: string;
        count: number;
      }>([
        { $group: { _id: "$verificationStatus", count: { $sum: 1 } } },
      ]),
    ]);

    const companies = await Company.find({
      _id: { $in: records.map((record) => record.companyId) },
    })
      .select("_id name status")
      .lean();
    const companiesById = new Map(
      companies.map((company) => [
        company._id.toString(),
        {
          name: company.name,
          status: company.status,
        },
      ]),
    );

    return jsonSuccess({
      items: records.map((record) => {
        const company = companiesById.get(record.companyId.toString());
        return {
          id: record._id.toString(),
          companyId: record.companyId.toString(),
          companyName: company?.name ?? record.legalBusinessName,
          companyStatus: company?.status ?? "UNKNOWN",
          legalBusinessName: record.legalBusinessName,
          dbaName: record.dbaName ?? null,
          country: record.country,
          businessType: record.businessType,
          businessEmail: record.businessEmail,
          businessPhone: record.businessPhone,
          usdotNumber: record.usdotNumber ?? null,
          stateBusinessRegistrationNumber:
            record.stateBusinessRegistrationNumber ?? null,
          documentCount: record.verificationDocuments.length,
          verificationMethod: record.verificationMethod,
          verificationStatus: record.verificationStatus,
          verificationRiskScore: record.verificationRiskScore,
          submittedAt: record.submittedAt?.toISOString() ?? null,
          appealedAt: record.appealedAt?.toISOString() ?? null,
          updatedAt: record.updatedAt.toISOString(),
        };
      }),
      pagination: {
        page: input.data.page,
        limit: input.data.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / input.data.limit)),
      },
      counts: Object.fromEntries(
        counts.map((entry) => [entry._id, entry.count]),
      ),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
