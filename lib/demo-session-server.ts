import { dbConnect } from "./db";
import {
  hashDemoAccessToken,
  isDemoAccessToken,
} from "./demo-session";
import { HttpError } from "./http";
import { trackingFreshnessThresholds } from "./tracking-freshness";
import { DemoSession, type DemoSessionDocument } from "../models";

export type DemoTokenRole = "sender" | "recipient";

export async function expireDemoSessionIfNeeded(
  session: DemoSessionDocument,
  now = new Date(),
): Promise<DemoSessionDocument> {
  if (session.expiresAt.getTime() > now.getTime()) return session;
  if (session.status === "EXPIRED") return session;

  const expired = await DemoSession.findOneAndUpdate(
    {
      _id: session._id,
      expiresAt: { $lte: now },
      status: { $ne: "EXPIRED" },
    },
    {
      $set: {
        status: "EXPIRED",
        expiredAt: now,
        latestLocation: null,
      },
    },
    { new: true },
  ).select("+senderTokenHash +recipientTokenHash +recipientDeviceIdHash");

  return expired ?? session;
}
export async function resolveDemoSession(
  token: string,
  role: DemoTokenRole,
): Promise<{
  session: DemoSessionDocument;
  tokenHash: string;
}> {
  if (!isDemoAccessToken(token)) {
    throw new HttpError(
      404,
      "DEMO_LINK_NOT_FOUND",
      "This demo link is invalid.",
    );
  }

  await dbConnect();
  const tokenHash = hashDemoAccessToken(token);
  const tokenField =
    role === "sender" ? "senderTokenHash" : "recipientTokenHash";
  const record = await DemoSession.findOne({ [tokenField]: tokenHash }).select(
    "+senderTokenHash +recipientTokenHash +recipientDeviceIdHash",
  );
  if (!record) {
    throw new HttpError(
      404,
      "DEMO_LINK_NOT_FOUND",
      "This demo link is invalid.",
    );
  }

  return {
    session: await expireDemoSessionIfNeeded(record),
    tokenHash,
  };
}

export function throwForUnavailableDemoRecipient(
  session: DemoSessionDocument,
): void {
  if (session.status === "EXPIRED") {
    throw new HttpError(
      410,
      "DEMO_LINK_EXPIRED",
      "This temporary demo link has expired.",
    );
  }
  if (session.status === "ENDED") {
    throw new HttpError(
      410,
      "DEMO_LINK_ENDED",
      "The sender ended this demo session.",
    );
  }
  if (session.status === "STOPPED") {
    throw new HttpError(
      410,
      "DEMO_SHARING_STOPPED",
      "Location sharing has stopped for this demo session.",
    );
  }
  if (session.status === "DECLINED") {
    throw new HttpError(
      410,
      "DEMO_SHARING_DECLINED",
      "Location sharing was declined for this demo session.",
    );
  }
  if (session.status === "ERROR") {
    throw new HttpError(
      410,
      "DEMO_SESSION_CLOSED",
      "This demo session is closed.",
    );
  }
}

export function serializeDemoSenderSession(
  session: DemoSessionDocument,
  now = new Date(),
) {
  const location =
    session.status === "LOCATION_RECEIVED" && session.latestLocation
      ? session.latestLocation
      : null;
  const secondsSinceUpdate = location
    ? Math.max(
        0,
        Math.floor(
          (now.getTime() - location.receivedAt.getTime()) / 1_000,
        ),
      )
    : null;
  const { staleAfterSeconds, offlineAfterSeconds } =
    trackingFreshnessThresholds();
  const connectionState =
    secondsSinceUpdate === null
      ? null
      : secondsSinceUpdate <= staleAfterSeconds
        ? "LIVE"
        : secondsSinceUpdate <= offlineAfterSeconds
          ? "DELAYED"
          : "OFFLINE";

  return {
    status: session.status,
    connectionState,
    expiresAt: session.expiresAt.toISOString(),
    remainingSeconds: Math.max(
      0,
      Math.ceil((session.expiresAt.getTime() - now.getTime()) / 1_000),
    ),
    location: location
      ? {
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy,
          capturedAt: location.capturedAt.toISOString(),
          receivedAt: location.receivedAt.toISOString(),
          secondsSinceUpdate,
        }
      : null,
  };
}
