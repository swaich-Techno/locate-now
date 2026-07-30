import { createHash, randomBytes } from "node:crypto";
import { TRACKING_OPEN_STATUSES } from "./tracking-delivery";

export const TRACKING_SENDER_ACTIONS = [
  "MARK_SENT",
  "END",
  "COMPLETE",
  "CANCEL",
  "EXPIRE",
  "ARCHIVE",
] as const;
export type TrackingSenderAction = (typeof TRACKING_SENDER_ACTIONS)[number];

export const TRACKING_TERMINAL_STATUSES = [
  "ENDED_BY_SENDER",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
  "ARCHIVED",
] as const;

const TERMINAL_BEFORE_ARCHIVE = [
  "ENDED_BY_SENDER",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
] as const;

export function createTrackingAccessToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashTrackingAccessToken(token) };
}

export function hashTrackingAccessToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isTrackingAccessToken(token: string) {
  return /^[A-Za-z0-9_-]{40,100}$/.test(token);
}

export function classifyTrackingAccessTokenHash(
  record: {
    accessTokenHash: string;
    replacedAccessTokenHashes?: readonly string[];
  },
  candidateHash: string,
) {
  if (record.accessTokenHash === candidateHash) return "ACTIVE" as const;
  if (record.replacedAccessTokenHashes?.includes(candidateHash)) {
    return "REPLACED" as const;
  }
  return "NO_MATCH" as const;
}

export function canManageTrackingRequest(
  actor: { id: string; role: string; companyId: string },
  record: { companyId: unknown; createdById: unknown },
) {
  if (String(record.companyId) !== actor.companyId) return false;
  return (
    actor.role === "COMPANY_ADMIN" || String(record.createdById) === actor.id
  );
}

export function senderActionAllowedStatuses(action: TrackingSenderAction) {
  if (action === "MARK_SENT") {
    return ["CREATED", "MESSAGE_SENT"] as const;
  }
  if (action === "ARCHIVE") {
    return TERMINAL_BEFORE_ARCHIVE;
  }
  return TRACKING_OPEN_STATUSES;
}

export function senderActionTargetStatus(action: TrackingSenderAction) {
  switch (action) {
    case "MARK_SENT":
      return "MESSAGE_SENT" as const;
    case "END":
      return "ENDED_BY_SENDER" as const;
    case "COMPLETE":
      return "COMPLETED" as const;
    case "CANCEL":
      return "CANCELLED" as const;
    case "EXPIRE":
      return "EXPIRED" as const;
    case "ARCHIVE":
      return "ARCHIVED" as const;
  }
}

export function senderActionFields(
  action: TrackingSenderAction,
  actorId: string,
  occurredAt: Date,
) {
  const status = senderActionTargetStatus(action);
  if (action === "MARK_SENT") {
    return { status };
  }
  if (action === "ARCHIVE") {
    return {
      status,
      archivedAt: occurredAt,
      archivedById: actorId,
    };
  }
  return {
    status,
    endedAt: occurredAt,
    endedById: actorId,
    ...(action === "CANCEL" ? { cancelledById: actorId } : {}),
    ...(action === "EXPIRE" ? { expiresAt: occurredAt } : {}),
  };
}

export function isRegenerableTrackingStatus(status: string) {
  return (TRACKING_OPEN_STATUSES as readonly string[]).includes(status);
}
