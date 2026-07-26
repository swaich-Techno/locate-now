import { Types } from "mongoose";
import { z } from "zod";
import { requireCompanySession } from "@/lib/auth";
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
import { AuditLog, TrackingRequest } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z
  .object({ action: z.enum(["CANCEL", "COMPLETE"]) })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request);
    const { id } = await context.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new HttpError(404, "REQUEST_NOT_FOUND", "Tracking request not found.");
    }
    const input = await readJson(request, updateSchema);
    await dbConnect();

    const nextStatus = input.action === "CANCEL" ? "CANCELLED" : "COMPLETED";
    const record = await TrackingRequest.findOneAndUpdate(
      {
        _id: id,
        companyId: session.companyId,
        status: { $in: ["ACTIVE", "DRAFT"] },
      },
      {
        $set: {
          status: nextStatus,
          endedAt: new Date(),
          ...(input.action === "CANCEL" ? { cancelledById: session.id } : {}),
        },
      },
      { new: true },
    );
    if (!record) {
      throw new HttpError(
        404,
        "REQUEST_NOT_FOUND",
        "This active tracking request was not found.",
      );
    }

    await AuditLog.create({
      companyId: session.companyId,
      actorId: session.id,
      actorEmail: session.email,
      actorRole: session.role,
      action: `TRACKING_REQUEST_${nextStatus}`,
      entityType: "TrackingRequest",
      entityId: id,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
      metadata: {},
    });

    return jsonSuccess({ id, status: nextStatus });
  } catch (error) {
    return handleRouteError(error);
  }
}
