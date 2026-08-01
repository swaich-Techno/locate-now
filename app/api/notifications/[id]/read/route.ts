import { Types } from "mongoose";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import { Notification } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    const { id } = await context.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new HttpError(
        404,
        "NOTIFICATION_NOT_FOUND",
        "Notification not found.",
      );
    }
    assertRateLimit(`read-notification:${session.id}`, {
      limit: 180,
      windowMs: 60 * 60 * 1_000,
    });
    await dbConnect();

    const notification = await Notification.findOneAndUpdate(
      {
        _id: id,
        companyId: session.companyId,
        userId: session.id,
      },
      { $set: { readAt: new Date() } },
      { new: true },
    )
      .select("_id readAt")
      .lean();
    if (!notification) {
      throw new HttpError(
        404,
        "NOTIFICATION_NOT_FOUND",
        "Notification not found.",
      );
    }

    return jsonSuccess({
      id: notification._id.toString(),
      readAt: notification.readAt,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
