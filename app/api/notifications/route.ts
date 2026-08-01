import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { handleRouteError, jsonSuccess } from "@/lib/http";
import { Notification } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

function safeActionUrl(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export async function GET(request: Request) {
  try {
    const session = await requireVerifiedCompanySession(request);
    const input = listSchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    await dbConnect();

    const filter = {
      companyId: session.companyId,
      userId: session.id,
    };
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter)
        .select(
          "_id type trackingEvent trackingRequestId severity title message actionUrl readAt createdAt",
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(input.limit)
        .lean(),
      Notification.countDocuments({ ...filter, readAt: null }),
    ]);

    return jsonSuccess({
      notifications: notifications.map((notification) => ({
        id: notification._id.toString(),
        type: notification.type,
        event: notification.trackingEvent ?? null,
        trackingRequestId:
          notification.trackingRequestId?.toString() ?? null,
        severity: notification.severity,
        title: notification.title,
        message: notification.message,
        actionUrl: safeActionUrl(notification.actionUrl),
        readAt: notification.readAt ?? null,
        createdAt: notification.createdAt,
      })),
      unreadCount,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
