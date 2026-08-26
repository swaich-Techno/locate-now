import {
  DEMO_MAX_FUTURE_CLOCK_SKEW_MS,
  DEMO_MAX_LOCATION_UPDATES,
  DEMO_MAX_PAST_CLOCK_SKEW_MS,
  demoLocationSchema,
  demoRecipientActionAllowed,
  demoRecipientActionSchema,
  hashDemoAccessToken,
  hashDemoDeviceId,
} from "@/lib/demo-session";
import {
  resolveDemoSession,
  throwForUnavailableDemoRecipient,
} from "@/lib/demo-session-server";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { DemoSession } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function rateLimitRecipient(
  request: Request,
  token: string,
  operation: "read" | "action" | "location",
) {
  const limits = {
    read: 120,
    action: 60,
    location: DEMO_MAX_LOCATION_UPDATES,
  };
  assertRateLimit(
    `demo-recipient-${operation}:${hashDemoAccessToken(token)}:${getClientIp(request)}`,
    { limit: limits[operation], windowMs: 15 * 60 * 1_000 },
  );
}
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    rateLimitRecipient(request, token, "read");
    const { session, tokenHash } = await resolveDemoSession(
      token,
      "recipient",
    );
    throwForUnavailableDemoRecipient(session);
    const now = new Date();
    const opened =
      session.status === "CREATED"
        ? await DemoSession.findOneAndUpdate(
            {
              _id: session._id,
              recipientTokenHash: tokenHash,
              status: "CREATED",
              expiresAt: { $gt: now },
            },
            { $set: { status: "OPENED", openedAt: now } },
            { new: true },
          )
        : session;
    if (!opened) {
      throw new HttpError(
        409,
        "DEMO_SESSION_CHANGED",
        "The demo session changed. Refresh this page.",
      );
    }

    return jsonSuccess({
      request: {
        companyName: "Locate Now Demo",
        purpose: "Show how roadside dispatch receives an exact location.",
        temporaryNotice:
          "This consent-only demo expires after 15 minutes and keeps no permanent location history.",
        status: opened.status,
        expiresAt: opened.expiresAt.toISOString(),
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    assertSameOrigin(request);
    rateLimitRecipient(request, token, "action");
    const input = await readJson(request, demoRecipientActionSchema, 512);
    const { session, tokenHash } = await resolveDemoSession(
      token,
      "recipient",
    );
    throwForUnavailableDemoRecipient(session);
    if (!demoRecipientActionAllowed(session.status, input.action)) {
      throw new HttpError(
        409,
        "DEMO_ACTION_NOT_ALLOWED",
        "This action is not available for the current demo state.",
      );
    }

    const now = new Date();
    const deviceHash = hashDemoDeviceId(input.deviceId);
    const duplicate =
      input.action === "REQUEST_CONSENT" &&
      ["CONSENT_REQUESTED", "LOCATION_RECEIVED"].includes(session.status) &&
      session.recipientDeviceIdHash === deviceHash;
    if (duplicate) {
      return jsonSuccess({ status: session.status, duplicate: true });
    }

    const nextStatus = {
      REQUEST_CONSENT: "CONSENT_REQUESTED",
      DECLINE: "DECLINED",
      STOP: "STOPPED",
    } as const;
    const timestampField = {
      REQUEST_CONSENT: "consentRequestedAt",
      DECLINE: "declinedAt",
      STOP: "stoppedAt",
    } as const;
    const update = await DemoSession.findOneAndUpdate(
      {
        _id: session._id,
        recipientTokenHash: tokenHash,
        status: session.status,
        expiresAt: { $gt: now },
        $or: [
          { recipientDeviceIdHash: null },
          { recipientDeviceIdHash: deviceHash },
        ],
      },
      {
        $set: {
          status: nextStatus[input.action],
          recipientDeviceIdHash: deviceHash,
          [timestampField[input.action]]: now,
          ...(input.action === "REQUEST_CONSENT"
            ? {}
            : { latestLocation: null }),
        },
      },
      { new: true },
    ).select("+recipientDeviceIdHash");
    if (!update) {
      throw new HttpError(
        409,
        "DEMO_RECIPIENT_MISMATCH",
        "This demo link is already active on another recipient device or changed state.",
      );
    }

    return jsonSuccess({ status: update.status, duplicate: false });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    assertSameOrigin(request);
    rateLimitRecipient(request, token, "location");
    const input = await readJson(request, demoLocationSchema, 2_048);
    const currentTime = Date.now();
    if (
      input.capturedAt < currentTime - DEMO_MAX_PAST_CLOCK_SKEW_MS ||
      input.capturedAt > currentTime + DEMO_MAX_FUTURE_CLOCK_SKEW_MS
    ) {
      throw new HttpError(
        422,
        "INVALID_TIMESTAMP",
        "The location timestamp is outside the accepted demo window.",
      );
    }

    const { session, tokenHash } = await resolveDemoSession(
      token,
      "recipient",
    );
    throwForUnavailableDemoRecipient(session);
    if (!["CONSENT_REQUESTED", "LOCATION_RECEIVED"].includes(session.status)) {
      throw new HttpError(
        409,
        "DEMO_CONSENT_REQUIRED",
        "Location can be shared only after explicit consent.",
      );
    }

    const now = new Date();
    const deviceHash = hashDemoDeviceId(input.deviceId);
    const updated = await DemoSession.findOneAndUpdate(
      {
        _id: session._id,
        recipientTokenHash: tokenHash,
        recipientDeviceIdHash: deviceHash,
        status: { $in: ["CONSENT_REQUESTED", "LOCATION_RECEIVED"] },
        expiresAt: { $gt: now },
        locationCount: { $lt: DEMO_MAX_LOCATION_UPDATES },
        "latestLocation.clientEventId": { $ne: input.clientEventId },
      },
      {
        $set: {
          status: "LOCATION_RECEIVED",
          firstLocationAt: session.firstLocationAt ?? now,
          latestLocation: {
            latitude: input.latitude,
            longitude: input.longitude,
            accuracy: input.accuracy,
            capturedAt: new Date(input.capturedAt),
            receivedAt: now,
            clientEventId: input.clientEventId,
          },
        },
        $inc: { locationCount: 1 },
      },
      { new: true },
    );
    if (!updated) {
      if (session.latestLocation?.clientEventId === input.clientEventId) {
        return jsonSuccess({ delivered: true, duplicate: true });
      }
      throw new HttpError(
        409,
        "DEMO_LOCATION_REJECTED",
        "The location update was rejected because the demo ended or changed device.",
      );
    }

    return jsonSuccess(
      {
        delivered: true,
        duplicate: false,
        receivedAt: now.toISOString(),
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
