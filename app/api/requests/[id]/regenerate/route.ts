import { Types } from "mongoose";
import { z } from "zod";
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
  readJson,
} from "@/lib/http";
import {
  decryptIssuedTrackingToken,
  encryptIssuedTrackingToken,
  hashTrackingLinkIdempotencyKey,
} from "@/lib/tracking-link-issuance";
import {
  canManageTrackingRequest,
  createTrackingAccessToken,
  isRegenerableTrackingStatus,
} from "@/lib/tracking-lifecycle";
import { emitTrackingNotification } from "@/lib/tracking-notifications";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  AuditLog,
  TrackingLinkIssuance,
  TrackingRequest,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const regenerateSchema = z
  .object({
    idempotencyKey: z.string().trim().min(16).max(200),
  })
  .strict();

type RegenerationResult = {
  request: {
    id: string;
    status: "LINK_REPLACED";
    tokenVersion: number;
    expiresAt: Date;
  };
  trackingUrl: string;
};

function trackingOrigin(request: Request): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ??
    new URL(request.url).origin
  );
}

async function recoverIdempotentIssuance(input: {
  companyId: string;
  requestId: string;
  idempotencyKeyHash: string;
  request: Request;
}): Promise<RegenerationResult | null> {
  const issuance = await TrackingLinkIssuance.findOne({
    companyId: input.companyId,
    trackingRequestId: input.requestId,
    idempotencyKeyHash: input.idempotencyKeyHash,
    expiresAt: { $gt: new Date() },
  }).select("+encryptedToken +idempotencyKeyHash");
  if (!issuance) return null;

  const token = decryptIssuedTrackingToken(issuance.encryptedToken, {
    companyId: input.companyId,
    trackingRequestId: input.requestId,
    idempotencyKeyHash: input.idempotencyKeyHash,
    tokenVersion: issuance.tokenVersion,
  });
  return {
    request: {
      id: input.requestId,
      status: "LINK_REPLACED",
      tokenVersion: issuance.tokenVersion,
      expiresAt: issuance.requestExpiresAt,
    },
    trackingUrl: `${trackingOrigin(input.request)}/track/${token}`,
  };
}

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
    const input = await readJson(request, regenerateSchema, 4_096);
    const idempotencyKeyHash = hashTrackingLinkIdempotencyKey(
      input.idempotencyKey,
    );
    assertRateLimit(`regenerate-request:${session.companyId}:${session.id}`, {
      limit: 10,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "tracking-link-regenerate",
      `${session.companyId}:${session.id}:${ipAddress}`,
      {
        limit: 10,
        windowMs: 60 * 60 * 1_000,
      },
    );

    const database = await dbConnect();
    await TrackingLinkIssuance.init();
    const authorizedRecord = await TrackingRequest.findOne({
      _id: id,
      companyId: session.companyId,
    }).select("companyId createdById");
    if (!authorizedRecord) {
      throw new HttpError(
        404,
        "REQUEST_NOT_FOUND",
        "Tracking request not found.",
      );
    }
    if (!canManageTrackingRequest(session, authorizedRecord)) {
      throw new HttpError(
        403,
        "REQUEST_MANAGEMENT_FORBIDDEN",
        "Only the request sender or a company administrator can replace this link.",
      );
    }

    const recovered = await recoverIdempotentIssuance({
      companyId: session.companyId,
      requestId: id,
      idempotencyKeyHash,
      request,
    });
    if (recovered) return jsonSuccess(recovered);

    const { token, hash: nextAccessTokenHash } =
      createTrackingAccessToken();
    const regeneratedAt = new Date();
    let result: RegenerationResult | null = null;
    let transactionError: unknown = null;

    const transaction = await database.startSession();
    try {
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
                status: "LINK_REPLACED",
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

          await TrackingLinkIssuance.create(
            [
              {
                companyId: session.companyId,
                trackingRequestId: record._id,
                idempotencyKeyHash,
                encryptedToken: encryptIssuedTrackingToken(token, {
                  companyId: session.companyId,
                  trackingRequestId: id,
                  idempotencyKeyHash,
                  tokenVersion: nextTokenVersion,
                }),
                tokenVersion: nextTokenVersion,
                requestExpiresAt: record.expiresAt,
                expiresAt: new Date(
                  record.expiresAt.getTime() + 24 * 60 * 60 * 1_000,
                ),
              },
            ],
            { session: transaction },
          );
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
                  nextStatus: "LINK_REPLACED",
                  tokenVersion: nextTokenVersion,
                  regeneratedAt,
                  expiresAt: record.expiresAt,
                  usageConsumed: false,
                },
              },
            ],
            { session: transaction },
          );
          await emitTrackingNotification({
            event: "LINK_REGENERATED",
            trackingRequest: updated,
            occurrenceKey: `token-version:${nextTokenVersion}`,
            occurredAt: regeneratedAt,
            session: transaction,
          });

          result = {
            request: {
              id,
              status: "LINK_REPLACED",
              tokenVersion: nextTokenVersion,
              expiresAt: record.expiresAt,
            },
            trackingUrl: `${trackingOrigin(request)}/track/${token}`,
          };
        });
      } catch (error) {
        transactionError = error;
      }
    } finally {
      await transaction.endSession();
    }

    if (!result) {
      const replay = await recoverIdempotentIssuance({
        companyId: session.companyId,
        requestId: id,
        idempotencyKeyHash,
        request,
      });
      if (replay) return jsonSuccess(replay);
      if (transactionError) throw transactionError;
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
