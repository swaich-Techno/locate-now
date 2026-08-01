import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  handleRouteError,
  jsonSuccess,
} from "@/lib/http";
import { Notification } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    assertRateLimit(`read-all-notifications:${session.id}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    await dbConnect();
    const readAt = new Date();
    const result = await Notification.updateMany(
      {
        companyId: session.companyId,
        userId: session.id,
        readAt: null,
      },
      { $set: { readAt } },
    );
    return jsonSuccess({
      markedRead: result.modifiedCount,
      readAt,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
