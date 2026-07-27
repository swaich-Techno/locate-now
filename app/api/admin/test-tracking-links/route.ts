import { randomBytes, randomUUID } from "node:crypto";
import {
  adminTestTrackingExpiresAt,
  adminTestTrackingIdSchema,
  adminTestTrackingPatchSchema,
  adminTestTrackingPostSchema,
  hashAdminTestTrackingToken,
  resolveAdminTestTrackingOrigin,
} from "@/lib/admin-test-tracking";
import { requireSession, type AuthContext } from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  isMongoDuplicateKey,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import {
  AuditLog,
  Company,
  LocationPing,
  TrackingRequest,
  User,
  type CompanyDocument,
  type TrackingRequestDocument,
} from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_WORKSPACE_SLUG = "locate-now-admin-test";
const TEST_WORKSPACE_NAME = "Locate Now Test Workspace";

async function verifyReservedWorkspace(
  workspace: CompanyDocument,
): Promise<void> {
  if (!workspace.isTest) {
    throw new HttpError(
      409,
      "ADMIN_TEST_WORKSPACE_CONFLICT",
      "The reserved workspace slug belongs to a non-test company. Resolve the workspace conflict before creating test links.",
    );
  }
  const ownerIsSuperAdmin = await User.exists({
    _id: workspace.ownerId,
    role: "SUPER_ADMIN",
  });
  if (!ownerIsSuperAdmin) {
    throw new HttpError(
      409,
      "ADMIN_TEST_WORKSPACE_CONFLICT",
      "The reserved test workspace is owned by a non-admin account. Resolve the workspace conflict before creating test links.",
    );
  }
}

async function activateReservedWorkspace(
  workspace: CompanyDocument,
  adminEmail: string,
): Promise<CompanyDocument> {
  await verifyReservedWorkspace(workspace);
  const activeWorkspace = await Company.findOneAndUpdate(
    { _id: workspace._id, slug: TEST_WORKSPACE_SLUG },
    {
      $set: {
        name: TEST_WORKSPACE_NAME,
        isTest: true,
        billingEmail: adminEmail,
        countryCode: "US",
        timeZone: "UTC",
        status: "ACTIVE",
        onboardingComplete: true,
        dataRetentionDays: 1,
        locationRefreshSeconds: 5,
        suspendedAt: null,
        suspensionReason: null,
      },
    },
    { new: true },
  );
  if (!activeWorkspace) {
    throw new HttpError(
      409,
      "ADMIN_TEST_WORKSPACE_UNAVAILABLE",
      "The test workspace changed while it was being prepared. Try again.",
    );
  }
  return activeWorkspace;
}

async function ensureAdminTestWorkspace(
  admin: AuthContext,
): Promise<CompanyDocument> {
  const existing = await Company.findOne({ slug: TEST_WORKSPACE_SLUG });
  if (existing) return activateReservedWorkspace(existing, admin.email);

  try {
    return await Company.create({
      name: TEST_WORKSPACE_NAME,
      slug: TEST_WORKSPACE_SLUG,
      ownerId: admin.id,
      isTest: true,
      billingEmail: admin.email,
      countryCode: "US",
      timeZone: "UTC",
      status: "ACTIVE",
      onboardingComplete: true,
      dataRetentionDays: 1,
      locationRefreshSeconds: 5,
    });
  } catch (error) {
    if (!isMongoDuplicateKey(error)) throw error;

    const racedWorkspace = await Company.findOne({
      slug: TEST_WORKSPACE_SLUG,
    });
    if (racedWorkspace) {
      return activateReservedWorkspace(racedWorkspace, admin.email);
    }

    const ownerConflict = await Company.exists({ ownerId: admin.id });
    if (ownerConflict) {
      throw new HttpError(
        409,
        "ADMIN_TEST_WORKSPACE_OWNER_CONFLICT",
        "This super-admin already owns another company, so the isolated test workspace cannot be created safely.",
      );
    }
    throw error;
  }
}

async function getAdminTestWorkspace(): Promise<CompanyDocument> {
  const workspace = await Company.findOne({
    slug: TEST_WORKSPACE_SLUG,
    isTest: true,
  });
  if (!workspace) {
    throw new HttpError(
      404,
      "ADMIN_TEST_WORKSPACE_NOT_FOUND",
      "Create a test tracking link before opening the test workspace.",
    );
  }
  await verifyReservedWorkspace(workspace);
  if (workspace.status !== "ACTIVE") {
    throw new HttpError(
      409,
      "ADMIN_TEST_WORKSPACE_UNAVAILABLE",
      "The test workspace is not active. Create a new test link to restore it.",
    );
  }
  return workspace;
}

function publicTestRequest(record: TrackingRequestDocument) {
  return {
    id: record._id.toString(),
    title: record.title,
    driverName: record.driverName,
    status: record.status,
    expiresAt: record.expiresAt,
    consentedAt: record.consentedAt ?? null,
    lastLocationAt: record.lastLocationAt ?? null,
    pingCount: record.pingCount,
  };
}

async function findTestRequest(
  id: string,
  workspace: CompanyDocument,
): Promise<TrackingRequestDocument> {
  let record = await TrackingRequest.findOne({
    _id: id,
    companyId: workspace._id,
    isTest: true,
  });
  if (!record) {
    throw new HttpError(
      404,
      "TEST_TRACKING_REQUEST_NOT_FOUND",
      "The test tracking request was not found.",
    );
  }

  if (
    ["ACTIVE", "DRAFT"].includes(record.status) &&
    record.expiresAt.getTime() <= Date.now()
  ) {
    const expired = await TrackingRequest.findOneAndUpdate(
      {
        _id: record._id,
        companyId: workspace._id,
        isTest: true,
        status: { $in: ["ACTIVE", "DRAFT"] },
        expiresAt: { $lte: new Date() },
      },
      { $set: { status: "EXPIRED", endedAt: new Date() } },
      { new: true },
    );
    if (expired) record = expired;
  }
  return record;
}

async function latestTestLocation(
  workspace: CompanyDocument,
  record: TrackingRequestDocument,
) {
  const location = await LocationPing.findOne({
    companyId: workspace._id,
    trackingRequestId: record._id,
  })
    .sort({ capturedAt: -1 })
    .select("latitude longitude accuracy capturedAt receivedAt -_id")
    .lean();

  return location
    ? {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
        capturedAt: location.capturedAt,
        receivedAt: location.receivedAt,
      }
    : null;
}

export async function POST(request: Request) {
  let createdId = "";
  try {
    const admin = await requireSession(request, ["SUPER_ADMIN"]);
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`admin-test-tracking-create:${admin.id}:${ipAddress}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, adminTestTrackingPostSchema);
    const origin = resolveAdminTestTrackingOrigin(request);
    await dbConnect();

    const workspace = await ensureAdminTestWorkspace(admin);
    const token = randomBytes(32).toString("base64url");
    const startsAt = new Date();
    const expiresAt = adminTestTrackingExpiresAt(
      input.expiresInMinutes ?? 60,
      startsAt,
    );
    const record = await TrackingRequest.create({
      companyId: workspace._id,
      createdById: admin.id,
      isTest: true,
      publicId: randomUUID(),
      accessTokenHash: hashAdminTestTrackingToken(token),
      title: input.title || `${input.driverName} test location`,
      driverName: input.driverName,
      driverPhone: input.driverPhone || null,
      vehicleLabel: input.vehicleLabel || null,
      status: "ACTIVE",
      startsAt,
      expiresAt,
      pingCount: 0,
      notes: "Created in the isolated super-admin QA workspace.",
    });
    createdId = record._id.toString();

    await AuditLog.create({
      companyId: workspace._id,
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: "ADMIN_TEST_TRACKING_REQUEST_CREATED",
      entityType: "TrackingRequest",
      entityId: createdId,
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: {
        isTest: true,
        expiresAt,
        driverName: input.driverName,
      },
    });

    return jsonSuccess(
      {
        request: {
          id: createdId,
          title: record.title,
          driverName: record.driverName,
          status: record.status,
          expiresAt,
          consentedAt: null,
          lastLocationAt: null,
          pingCount: 0,
        },
        trackingUrl: `${origin}/track/${token}`,
        companyName: workspace.name,
      },
      201,
    );
  } catch (error) {
    if (createdId) {
      await TrackingRequest.deleteOne({
        _id: createdId,
        isTest: true,
      }).catch(() => undefined);
    }
    return handleRouteError(error);
  }
}

export async function GET(request: Request) {
  try {
    await requireSession(request, ["SUPER_ADMIN"]);
    await dbConnect();
    const id = adminTestTrackingIdSchema.parse(
      new URL(request.url).searchParams.get("id") ?? "",
    );
    const workspace = await getAdminTestWorkspace();
    const record = await findTestRequest(id, workspace);

    return jsonSuccess({
      request: publicTestRequest(record),
      latestLocation: await latestTestLocation(workspace, record),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireSession(request, ["SUPER_ADMIN"]);
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`admin-test-tracking-complete:${admin.id}:${ipAddress}`, {
      limit: 60,
      windowMs: 60 * 60 * 1_000,
    });
    const input = await readJson(request, adminTestTrackingPatchSchema);
    await dbConnect();
    const workspace = await getAdminTestWorkspace();
    const endedAt = new Date();
    const record = await TrackingRequest.findOneAndUpdate(
      {
        _id: input.id,
        companyId: workspace._id,
        isTest: true,
        status: "ACTIVE",
      },
      { $set: { status: "COMPLETED", endedAt } },
      { new: true },
    );
    if (!record) {
      throw new HttpError(
        404,
        "ACTIVE_TEST_TRACKING_REQUEST_NOT_FOUND",
        "An active test tracking request with this ID was not found.",
      );
    }

    await AuditLog.create({
      companyId: workspace._id,
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: "ADMIN_TEST_TRACKING_REQUEST_COMPLETED",
      entityType: "TrackingRequest",
      entityId: record._id.toString(),
      ipAddress,
      userAgent: getUserAgent(request),
      metadata: { isTest: true, endedAt },
    });

    return jsonSuccess({
      request: publicTestRequest(record),
      latestLocation: await latestTestLocation(workspace, record),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
