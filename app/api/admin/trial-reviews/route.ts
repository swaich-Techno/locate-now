import { z } from "zod";
import { requireSession } from "@/lib/auth";
import {
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import { listTrialAppeals } from "@/lib/trial/appeal-service";
import { TRIAL_APPEAL_STATUSES } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.enum(TRIAL_APPEAL_STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(10).max(50).default(25),
});

export async function GET(request: Request) {
  try {
    await requireSession(request, ["SUPER_ADMIN"]);
    const url = new URL(request.url);
    const input = querySchema.safeParse({
      status: url.searchParams.get("status") || undefined,
      page: url.searchParams.get("page") || 1,
      limit: url.searchParams.get("limit") || 25,
    });
    if (!input.success) {
      throw new HttpError(
        422,
        "INVALID_TRIAL_APPEAL_FILTERS",
        "Check the trial appeal queue filters.",
        input.error.flatten(),
      );
    }
    return jsonSuccess(await listTrialAppeals(input.data));
  } catch (error) {
    return handleRouteError(error);
  }
}
