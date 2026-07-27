import { requireSession } from "@/lib/auth";
import { handleRouteError, jsonSuccess } from "@/lib/http";
import { isTwoFactorAvailable } from "@/lib/two-factor";
import { User } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const user = await User.findById(session.id)
      .select("twoFactorEnabled twoFactorEnabledAt")
      .lean();
    return jsonSuccess({
      enabled: Boolean(user?.twoFactorEnabled),
      available: isTwoFactorAvailable(),
      enabledAt: user?.twoFactorEnabledAt?.toISOString() ?? null,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
