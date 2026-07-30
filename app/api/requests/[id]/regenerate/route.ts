import { Types } from "mongoose";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import {
  canManageTrackingRequest,
  createTrackingAccessToken,
  isRegenerableTrackingStatus,
} from "@/lib/tracking-lifecycle";
import { AuditLog, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireVerifiedCompanySession(request);
    const { id } = await context.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new HttpError(404, "REQUEST_NOT_FOUND", "Tracking request not found.");
    }
    const ipAddress = getClientIp(request);
    assertRateLimit(`regenerate-request:${session.companyId}:${session.id}`, {
      limit: 10,
      windowMs: 60 * 60 * 1_000,
    });

    const database = await dbConnect();
    const { token, hash: nextAccessTokenHash } =
      createTrackingAccessToken();
    const regeneratedAt = new Date();
    let result:
      | {
          request: {
            id: string;
            status: "CREATED";
            tokenVersion: number;
            expiresAt: Date;
          };
          trackingUrl: string;
        }
      | null = null;

    const transaction = await database.startSession();
    try {
      await transaction.withTransaction(async () => {
        const record = await TrackingRequest.findOne({
          _id: id,
          companyId: session.companyId,
        })
          .select(
            "+accessTokenHash +replacedAccessTokenHashes companyId createdById status expiresAt tokenVersion",
          )
          .session(transaction);
        if (!record) {
          throw new HttpError(
            404,
            "REQUEST_NOT_FOUND",
            "Tracking request not found.",
          );
        }
        if (!canManageTrackingRequest(session, record)) {
          throw new HttpError(
            403,
            "REQUEST_MANAGEMENT_FORBIDDEN",
            "Only the request sender or a company administrator can replace this link.",
          );
        }
        if (
          !isRegenerableTrackingStatus(record.status) ||
          record.expiresAt.getTime() <= regeneratedAt.getTime()
        ) {
          throw new HttpError(
            409,
            "REQUEST_NOT_REGENERABLE",
            "Only an open, unexpired request can receive a replacement link.",
          );
        }

        const previousAccessTokenHash = record.accessTokenHash;
        const previousStatus = record.status;
        const nextTokenVersion = (record.tokenVersion || 1) + 1;
        const updated = await TrackingRequest.findOneAndUpdate(
          {
            _id: record._id,
            companyId: session.companyId,
            accessTokenHash: previousAccessTokenHash,
            status: previousStatus,
            expiresAt: { $gt: regeneratedAt },
          },
          {
            $set: {
              accessTokenHash: nextAccessTokenHash,
              status: "CREATED",
              tokenVersion: nextTokenVersion,
              tokenRegeneratedAt: regeneratedAt,
              tokenRegeneratedById: session.id,
              lastRecipientEvent: null,
              lastRecipientEventAt: null,
              recipientStoppedAt: null,
              recipientSharingResumedAt: null,
              endedAt: null,
              endedById: null,
              cancelledById: null,
            },
            $push: {
              replacedAccessTokenHashes: previousAccessTokenHash,
            },
          },
          { new: true, session: transaction },
        );
        if (!updated) {
          throw new HttpError(
            409,
            "REQUEST_STATE_CHANGED",
            "The request changed before its link could be replaced. Refresh and try again.",
          );
        }

        await AuditLog.create(
          [
            {
              companyId: session.companyId,
              actorId: session.id,
              actorEmail: session.email,
              actorRole: session.role,
              action: "TRACKING_REQUEST_LINK_REGENERATED",
              entityType: "TrackingRequest",
              entityId: id,
              ipAddress,
              userAgent: getUserAgent(request),
              metadata: {
                previousStatus,
                nextStatus: "CREATED",
                tokenVersion: nextTokenVersion,
                regeneratedAt,
                expiresAt: record.expiresAt,
                usageConsumed: false,
              },
            },
          ],
          { session: transaction },
        );

        const origin =
          process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ??
          new URL(request.url).origin;
        result = {
          request: {
            id,
            status: "CREATED",
            tokenVersion: nextTokenVersion,
            expiresAt: record.expiresAt,
          },
          trackingUrl: `${origin}/track/${token}`,
        };
      });
    } finally {
      await transaction.endSession();
    }

    if (!result) {
      throw new HttpError(
        409,
        "REQUEST_STATE_CHANGED",
        "The link could not be replaced. Refresh and try again.",
      );
    }
    return jsonSuccess(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
