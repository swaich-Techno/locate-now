import { Types } from "mongoose";
import { z } from "zod";
import { requireVerifiedCompanySession } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  TRACKING_SENDER_ACTIONS,
  canManageTrackingRequest,
  senderActionAllowedStatuses,
  senderActionFields,
  senderActionTargetStatus,
} from "@/lib/tracking-lifecycle";
import { AuditLog, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z
  .object({ action: z.enum(TRACKING_SENDER_ACTIONS) })
  .strict();

export async function PATCH(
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
    const input = await readJson(request, updateSchema);
    const database = await dbConnect();
    const occurredAt = new Date();
    const nextStatus = senderActionTargetStatus(input.action);
    const allowedStatuses = senderActionAllowedStatuses(input.action);
    let response: { id: string; status: string; duplicate: boolean } | null =
      null;
    const transaction = await database.startSession();
    try {
      await transaction.withTransaction(async () => {
        const record = await TrackingRequest.findOne({
          _id: id,
          companyId: session.companyId,
        })
          .select("companyId createdById status")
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
            "Only the request sender or a company administrator can manage this request.",
          );
        }
        if (record.status === nextStatus) {
          response = { id, status: nextStatus, duplicate: true };
          return;
        }
        if (
          input.action === "MARK_SENT" &&
          record.status !== "CREATED"
        ) {
          response = { id, status: record.status, duplicate: true };
          return;
        }
        if (
          !(allowedStatuses as readonly string[]).includes(record.status)
        ) {
          throw new HttpError(
            409,
            "INVALID_REQUEST_TRANSITION",
            `This request cannot be changed from ${record.status.toLowerCase()}.`,
          );
        }

        const updated = await TrackingRequest.findOneAndUpdate(
          {
            _id: id,
            companyId: session.companyId,
            status: record.status,
          },
          {
            $set: senderActionFields(
              input.action,
              session.id,
              occurredAt,
            ),
          },
          { new: true, session: transaction },
        );
        if (!updated) {
          throw new HttpError(
            409,
            "REQUEST_STATE_CHANGED",
            "The request changed before this action could be completed. Refresh and try again.",
          );
        }

        await AuditLog.create(
          [
            {
              companyId: session.companyId,
              actorId: session.id,
              actorEmail: session.email,
              actorRole: session.role,
              action: `TRACKING_REQUEST_${nextStatus}`,
              entityType: "TrackingRequest",
              entityId: id,
              ipAddress: getClientIp(request),
              userAgent: getUserAgent(request),
              metadata: {
                senderAction: input.action,
                previousStatus: record.status,
                nextStatus,
                occurredAt,
              },
            },
          ],
          { session: transaction },
        );
        response = { id, status: nextStatus, duplicate: false };
      });
    } finally {
      await transaction.endSession();
    }
    if (!response) {
      throw new HttpError(
        409,
        "REQUEST_STATE_CHANGED",
        "The request could not be updated. Refresh and try again.",
      );
    }
    return jsonSuccess(response);
  } catch (error) {
    return handleRouteError(error);
  }
}
