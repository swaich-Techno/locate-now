import { z } from "zod";
import { requireCompanySession } from "@/lib/auth";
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
import {
  trackingNotificationPreferences,
} from "@/lib/tracking-notifications";
import {
  AuditLog,
  NotificationPreference,
  TRACKING_NOTIFICATION_EVENTS,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const eventPreferenceSchema = z
  .object({
    LINK_OPENED: z.boolean().optional(),
    PERMISSION_GRANTED: z.boolean().optional(),
    FIRST_LOCATION: z.boolean().optional(),
    LOCATION_STALE: z.boolean().optional(),
    RECIPIENT_STOPPED: z.boolean().optional(),
    RECIPIENT_OFFLINE: z.boolean().optional(),
    EXPIRING_SOON: z.boolean().optional(),
    EXPIRED: z.boolean().optional(),
    LINK_REGENERATED: z.boolean().optional(),
    SUSPICIOUS_JUMP: z.boolean().optional(),
  })
  .strict();

const updateSchema = z
  .object({
    events: eventPreferenceSchema,
  })
  .strict()
  .refine((value) => Object.keys(value.events).length > 0, {
    message: "Choose at least one notification preference to update.",
  });

async function currentPreferences(companyId: string, userId: string) {
  const stored = await NotificationPreference.findOne({
    companyId,
    userId,
  })
    .select("events")
    .lean();
  return trackingNotificationPreferences(stored?.events);
}

export async function GET(request: Request) {
  try {
    const session = await requireCompanySession(request);
    await dbConnect();
    return jsonSuccess({
      channel: "IN_APP",
      events: await currentPreferences(session.companyId, session.id),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request);
    assertRateLimit(`notification-preferences:${session.id}`, {
      limit: 60,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, updateSchema);
    await dbConnect();

    const setFields = Object.fromEntries(
      Object.entries(input.events).map(([event, enabled]) => [
        `events.${event}`,
        enabled,
      ]),
    );
    await NotificationPreference.findOneAndUpdate(
      {
        companyId: session.companyId,
        userId: session.id,
      },
      {
        $set: setFields,
        $setOnInsert: {
          companyId: session.companyId,
          userId: session.id,
        },
      },
      {
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );

    const events = await currentPreferences(session.companyId, session.id);
    const changedEvents = TRACKING_NOTIFICATION_EVENTS.filter(
      (event) => event in input.events,
    );
    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: "NOTIFICATION_PREFERENCES_UPDATED",
      entityType: "User",
      entityId: session.id,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: {
        channel: "IN_APP",
        changedEvents,
      },
    }).catch((error: unknown) => {
      console.error("Notification preference audit failed", error);
    });

    return jsonSuccess({ channel: "IN_APP", events });
  } catch (error) {
    return handleRouteError(error);
  }
}
