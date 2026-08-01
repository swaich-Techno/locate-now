import { Types, type ClientSession } from "mongoose";
import { startTrialSubscription } from "@/lib/billing/service";
import { dbConnect } from "@/lib/db";
import {
  HttpError,
  isMongoDuplicateKey,
} from "@/lib/http";
import {
  AuditLog,
  BusinessVerification,
  Company,
  Subscription,
  TrialAppeal,
  TrialEligibilityDecision,
  TrialIdentity,
  TrialRiskEvent,
  TRIAL_APPEAL_STATUSES,
  type TrialAppealDocument,
  type TrialAppealStatus,
  type TrialEligibilityDecisionDocument,
  type TrialIdentityKind,
} from "@/models";
import {
  serializeTrialDecisionSummary,
  trialAppealApprovalSafety,
  trialRiskLevel,
  type TrialDecisionSummary,
} from "./appeal-policy";
import { evaluateTrialEligibility } from "./service";

export {
  serializeTrialDecisionSummary,
  trialAppealApprovalSafety,
} from "./appeal-policy";

export const ADMIN_TRIAL_APPEAL_ACTIONS = [
  "APPROVE",
  "DENY",
  "SAVE_NOTES",
] as const;

export type AdminTrialAppealAction =
  (typeof ADMIN_TRIAL_APPEAL_ACTIONS)[number];

export type TrialAppealActor = {
  id: string;
  email: string;
  role: string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export type CompanyTrialAppealView = {
  decision: TrialDecisionSummary | null;
  appeal: {
    id: string;
    status: TrialAppealStatus;
    appealReason: string;
    reviewReason: string | null;
    submittedAt: string;
    reviewedAt: string | null;
  } | null;
  trial: {
    subscriptionId: string;
    status: string;
    trialStart: string;
    trialEnd: string | null;
  } | null;
  canAppeal: boolean;
};

const APPROVAL_LEASE_MS = 10 * 60 * 1_000;

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function companyAppeal(
  appeal: TrialAppealDocument | null,
): CompanyTrialAppealView["appeal"] {
  if (!appeal) return null;
  return {
    id: appeal._id.toString(),
    status: appeal.status,
    appealReason: appeal.appealReason,
    reviewReason: appeal.reviewReason?.trim() || null,
    submittedAt:
      iso(appeal.submittedAt) ?? new Date(0).toISOString(),
    reviewedAt: iso(appeal.reviewedAt),
  };
}

function canAppealDecision(
  decision: TrialEligibilityDecisionDocument | null,
) {
  return Boolean(
    decision &&
      !decision.eligible &&
      ["BLOCKED_PREVIOUS_TRIAL", "MANUAL_REVIEW"].includes(
        decision.decision,
      ),
  );
}

async function appealDecisionForCompany(
  companyId: string,
  appeal: TrialAppealDocument | null,
) {
  if (appeal) {
    return TrialEligibilityDecision.findOne({
      _id: appeal.decisionId,
      companyId,
    });
  }
  return TrialEligibilityDecision.findOne({
    companyId,
    eligible: false,
    decision: { $in: ["BLOCKED_PREVIOUS_TRIAL", "MANUAL_REVIEW"] },
  }).sort({ createdAt: -1 });
}

export async function getCompanyTrialAppealView(
  companyId: string,
): Promise<CompanyTrialAppealView> {
  await dbConnect();
  const appeal = await TrialAppeal.findOne({ companyId });
  const [decision, subscription] = await Promise.all([
    appealDecisionForCompany(companyId, appeal),
    Subscription.findOne({
      companyId,
      trialStart: { $type: "date" },
    }).select("status trialStart trialEnd"),
  ]);
  return {
    decision: serializeTrialDecisionSummary(decision),
    appeal: companyAppeal(appeal),
    trial:
      subscription?.trialStart
        ? {
            subscriptionId: subscription._id.toString(),
            status: subscription.status,
            trialStart:
              iso(subscription.trialStart) ??
              new Date(0).toISOString(),
            trialEnd: iso(subscription.trialEnd),
          }
        : null,
    canAppeal: canAppealDecision(decision) && !appeal,
  };
}

async function writeAppealAudit(
  input: {
    appeal: TrialAppealDocument;
    actor: TrialAppealActor;
    action: string;
    metadata?: Record<string, unknown>;
  },
  session?: ClientSession,
) {
  const documents = [
    {
      companyId: input.appeal.companyId,
      actorId: input.actor.id,
      actorEmail: input.actor.email,
      actorRole: input.actor.role,
      action: input.action,
      entityType: "TrialAppeal",
      entityId: input.appeal._id.toString(),
      ipAddress: input.actor.ipAddress ?? null,
      userAgent: input.actor.userAgent ?? null,
      metadata: input.metadata ?? {},
    },
  ];
  if (session) {
    await AuditLog.create(documents, { session });
  } else {
    await AuditLog.create(documents);
  }
}

export async function submitTrialAppeal(input: {
  companyId: string;
  decisionId: string;
  reason: string;
  actor: TrialAppealActor;
}): Promise<CompanyTrialAppealView> {
  if (!Types.ObjectId.isValid(input.decisionId)) {
    throw new HttpError(
      404,
      "TRIAL_DECISION_NOT_FOUND",
      "The trial decision was not found.",
    );
  }
  const connection = await dbConnect();
  const existing = await TrialAppeal.findOne({
    companyId: input.companyId,
  });
  if (existing) return getCompanyTrialAppealView(input.companyId);

  const appealId = new Types.ObjectId();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      const [decision, activatedTrial, currentAppeal] = await Promise.all([
        TrialEligibilityDecision.findOne({
          _id: input.decisionId,
          companyId: input.companyId,
          eligible: false,
          decision: {
            $in: ["BLOCKED_PREVIOUS_TRIAL", "MANUAL_REVIEW"],
          },
        }).session(session),
        Subscription.exists({
          companyId: input.companyId,
          trialStart: { $type: "date" },
        }).session(session),
        TrialAppeal.findOne({
          companyId: input.companyId,
        }).session(session),
      ]);
      if (currentAppeal) return;
      if (!decision) {
        throw new HttpError(
          409,
          "TRIAL_APPEAL_UNAVAILABLE",
          "Only a blocked or manual-review trial decision can be appealed.",
        );
      }
      if (activatedTrial) {
        throw new HttpError(
          409,
          "TRIAL_ALREADY_ACTIVATED",
          "This company has already activated its free trial.",
        );
      }
      const [appeal] = await TrialAppeal.create(
        [
          {
            _id: appealId,
            companyId: input.companyId,
            decisionId: decision._id,
            submittedById: input.actor.id,
            appealReason: input.reason.trim(),
            status: "SUBMITTED",
            submittedAt: new Date(),
          },
        ],
        { session },
      );
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_SUBMITTED",
          metadata: {
            originalDecision: decision.decision,
            matchedPreviousTrial:
              decision.matchedPreviousTrial,
            reasonProvided: true,
          },
        },
        session,
      );
    });
  } catch (error) {
    if (!isMongoDuplicateKey(error)) throw error;
    const concurrent = await TrialAppeal.findOne({
      companyId: input.companyId,
    });
    if (!concurrent) throw error;
  } finally {
    await session.endSession();
  }
  return getCompanyTrialAppealView(input.companyId);
}

async function logBlockedApproval(
  appeal: TrialAppealDocument,
  actor: TrialAppealActor,
  code: string,
) {
  await writeAppealAudit({
    appeal,
    actor,
    action: "TRIAL_APPEAL_APPROVAL_BLOCKED",
    metadata: { code, failClosed: true },
  }).catch(() => undefined);
}

async function reserveTrialAppealApproval(input: {
  appealId: string;
  reason: string;
  internalNotes?: string;
  actor: TrialAppealActor;
}) {
  const connection = await dbConnect();
  const current = await TrialAppeal.findById(input.appealId).select(
    "+internalNotes +lastActivationErrorCode +approvalAttemptId",
  );
  if (!current) {
    throw new HttpError(
      404,
      "TRIAL_APPEAL_NOT_FOUND",
      "The trial appeal was not found.",
    );
  }
  if (current.status === "APPROVED") {
    return {
      appeal: current,
      attemptId: null,
      alreadyApproved: true,
    } as const;
  }
  if (current.status === "DENIED") {
    throw new HttpError(
      409,
      "TRIAL_APPEAL_ALREADY_DENIED",
      "A denied trial appeal cannot be approved.",
    );
  }

  const attemptId = new Types.ObjectId();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      if (current.status === "APPROVING") {
        const appeal = await TrialAppeal.findOne({
          _id: input.appealId,
          status: "APPROVING",
          approvalAttemptId: current.approvalAttemptId ?? null,
        })
          .select(
            "+internalNotes +lastActivationErrorCode +approvalAttemptId",
          )
          .session(session);
        if (!appeal) return;

        const [activatedTrial, reservedIdentity] = await Promise.all([
          Subscription.exists({
            companyId: appeal.companyId,
            trialStart: { $type: "date" },
          }).session(session),
          TrialIdentity.exists({
            companyId: appeal.companyId,
            decisionId: appeal.decisionId,
            subscriptionId: null,
          }).session(session),
        ]);
        const startedAt =
          appeal.approvalStartedAt?.getTime() ?? 0;
        const leaseExpired =
          Date.now() - startedAt >= APPROVAL_LEASE_MS;
        if (!activatedTrial && !leaseExpired) {
          throw new HttpError(
            409,
            "TRIAL_APPEAL_APPROVAL_IN_PROGRESS",
            "Trial activation is already in progress. Refresh the appeal before retrying.",
          );
        }
        if (!reservedIdentity) {
          throw new HttpError(
            409,
            "TRIAL_APPROVAL_NOT_SAFE",
            "The protected identity reservation is unavailable. Approval remains fail-closed.",
          );
        }

        appeal.approvalAttemptId = attemptId;
        appeal.approvalStartedAt = new Date();
        appeal.reviewedById = new Types.ObjectId(input.actor.id);
        appeal.internalNotes =
          input.internalNotes?.trim() || appeal.internalNotes || null;
        await appeal.save({ session });
        await writeAppealAudit(
          {
            appeal,
            actor: input.actor,
            action: "TRIAL_APPEAL_APPROVAL_RESUMED",
            metadata: {
              subscriptionActivated: Boolean(activatedTrial),
              internalNotesUpdated:
                input.internalNotes !== undefined,
            },
          },
          session,
        );
        return;
      }

      const appeal = await TrialAppeal.findOne({
        _id: input.appealId,
        status: "SUBMITTED",
      })
        .select(
          "+internalNotes +lastActivationErrorCode +approvalAttemptId",
        )
        .session(session);
      if (!appeal) return;
      const [decision, conflictingSubscription] =
        await Promise.all([
          TrialEligibilityDecision.findOne({
            _id: appeal.decisionId,
            companyId: appeal.companyId,
          }).session(session),
          Subscription.findOne({
            companyId: appeal.companyId,
            trialStart: { $exists: false },
          }).session(session),
        ]);
      if (!decision) {
        throw new HttpError(
          409,
          "TRIAL_APPEAL_DECISION_MISSING",
          "The original trial decision is unavailable.",
        );
      }
      if (conflictingSubscription) {
        throw new HttpError(
          409,
          "TRIAL_SUBSCRIPTION_CONFLICT",
          "A non-trial subscription already exists for this company.",
        );
      }
      const evaluation = await evaluateTrialEligibility({
        companyId: appeal.companyId.toString(),
        userId: decision.userId.toString(),
        trustedDeviceId: decision.trustedDeviceId.toString(),
        requestIp: "review-signal-not-used",
        ignoreIpSignal: true,
        session,
      });
      const safety = trialAppealApprovalSafety({
        originalDecision: decision.decision,
        originalMatchedPreviousTrial:
          decision.matchedPreviousTrial,
        reevaluatedDecision: evaluation.decision,
        reevaluatedMatchedPreviousTrial:
          evaluation.matchedPreviousTrial,
        candidateCount: evaluation.candidates.length,
      });
      if (!safety.safe) {
        throw new HttpError(
          409,
          safety.code,
          "This appeal cannot be approved safely. Deny the appeal or investigate the confirmed prior-trial identity match.",
        );
      }

      const now = new Date();
      await TrialIdentity.insertMany(
        evaluation.candidates.map((item) => ({
          companyId: appeal.companyId,
          decisionId: decision._id,
          kind: item.kind,
          valueHash: item.valueHash,
          claimKey: item.strong
            ? `${item.kind}:${item.valueHash}`
            : null,
          firstClaimedAt: now,
          createdAt: now,
        })),
        { session },
      );
      appeal.status = "APPROVING";
      appeal.reviewReason = input.reason.trim();
      appeal.internalNotes =
        input.internalNotes?.trim() || appeal.internalNotes || null;
      appeal.reviewedById = new Types.ObjectId(input.actor.id);
      appeal.approvalAttemptId = attemptId;
      appeal.approvalStartedAt = now;
      appeal.lastActivationErrorCode = null;
      await appeal.save({ session });
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_APPROVAL_STARTED",
          metadata: {
            originalDecision: decision.decision,
            reasonProvided: true,
            internalNotesUpdated:
              input.internalNotes !== undefined,
            identityClaimsReserved: true,
          },
        },
        session,
      );
    });
  } catch (error) {
    if (
      error instanceof HttpError &&
      [
        "TRIAL_STRONG_IDENTITY_COLLISION",
        "TRIAL_APPROVAL_NOT_SAFE",
      ].includes(error.code)
    ) {
      await logBlockedApproval(current, input.actor, error.code);
      throw error;
    }
    if (isMongoDuplicateKey(error)) {
      const raced = await TrialAppeal.findById(input.appealId).select(
        "+internalNotes +lastActivationErrorCode +approvalAttemptId",
      );
      if (raced?.status === "APPROVED") {
        return {
          appeal: raced,
          attemptId: null,
          alreadyApproved: true,
        } as const;
      }
      if (raced?.status === "APPROVING") {
        throw new HttpError(
          409,
          "TRIAL_APPEAL_APPROVAL_IN_PROGRESS",
          "Trial activation is already in progress. Refresh the appeal before retrying.",
        );
      }
      await logBlockedApproval(
        current,
        input.actor,
        "TRIAL_STRONG_IDENTITY_COLLISION",
      );
      throw new HttpError(
        409,
        "TRIAL_STRONG_IDENTITY_COLLISION",
        "This appeal cannot be approved safely because a protected prior-trial identity is already claimed.",
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
  const reserved = await TrialAppeal.findById(input.appealId).select(
    "+internalNotes +lastActivationErrorCode +approvalAttemptId",
  );
  if (!reserved) {
    throw new HttpError(
      404,
      "TRIAL_APPEAL_NOT_FOUND",
      "The trial appeal was not found.",
    );
  }
  if (reserved.status === "APPROVED") {
    return {
      appeal: reserved,
      attemptId: null,
      alreadyApproved: true,
    } as const;
  }
  if (
    reserved.status !== "APPROVING" ||
    !reserved.approvalAttemptId?.equals(attemptId)
  ) {
    throw new HttpError(
      409,
      "TRIAL_APPEAL_APPROVAL_IN_PROGRESS",
      "Trial activation is already in progress. Refresh the appeal before retrying.",
    );
  }
  return {
    appeal: reserved,
    attemptId,
    alreadyApproved: false,
  } as const;
}

async function finalizeApprovedAppeal(input: {
  appeal: TrialAppealDocument;
  attemptId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  actor: TrialAppealActor;
  recovered: boolean;
}) {
  const connection = await dbConnect();
  const session = await connection.startSession();
  let finalized = false;
  try {
    await session.withTransaction(async () => {
      finalized = false;
      const appeal = await TrialAppeal.findOne({
        _id: input.appeal._id,
        status: "APPROVING",
        approvalAttemptId: input.attemptId,
      }).session(session);
      if (!appeal) return;
      const now = new Date();
      appeal.status = "APPROVED";
      appeal.approvedSubscriptionId = input.subscriptionId;
      appeal.approvalAttemptId = null;
      appeal.reviewedAt = now;
      appeal.lastActivationErrorCode = null;
      await appeal.save({ session });
      await TrialIdentity.updateMany(
        {
          companyId: appeal.companyId,
          decisionId: appeal.decisionId,
          subscriptionId: null,
        },
        { $set: { subscriptionId: input.subscriptionId } },
        { session },
      );
      const decision =
        await TrialEligibilityDecision.findById(
          appeal.decisionId,
        ).session(session);
      await TrialRiskEvent.create(
        [
          {
            companyId: appeal.companyId,
            userId: appeal.submittedById,
            decisionId: appeal.decisionId,
            type: "TRIAL_APPEAL_APPROVED",
            severity: "INFO",
            signalTypes:
              (decision?.matchedSignals as TrialIdentityKind[]) ?? [],
            metadata: {
              manualOverride: true,
              activationRecovered: input.recovered,
            },
          },
        ],
        { session },
      );
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_APPROVED",
          metadata: {
            status: appeal.status,
            subscriptionActivated: true,
            activationRecovered: input.recovered,
          },
        },
        session,
      );
      finalized = true;
    });
  } finally {
    await session.endSession();
  }
  return finalized;
}

async function rollBackFailedApproval(input: {
  appeal: TrialAppealDocument;
  attemptId: Types.ObjectId;
  actor: TrialAppealActor;
  errorCode: string;
}) {
  const connection = await dbConnect();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      const appeal = await TrialAppeal.findOne({
        _id: input.appeal._id,
        status: "APPROVING",
        approvalAttemptId: input.attemptId,
      })
        .select("+lastActivationErrorCode +approvalAttemptId")
        .session(session);
      if (!appeal) return;
      await TrialIdentity.deleteMany(
        {
          companyId: appeal.companyId,
          decisionId: appeal.decisionId,
          subscriptionId: null,
        },
        { session },
      );
      appeal.status = "SUBMITTED";
      appeal.reviewReason = null;
      appeal.reviewedById = null;
      appeal.approvalAttemptId = null;
      appeal.approvalStartedAt = null;
      appeal.lastActivationErrorCode = input.errorCode;
      await appeal.save({ session });
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_APPROVAL_FAILED",
          metadata: {
            status: appeal.status,
            code: input.errorCode,
            identityClaimsReleased: true,
          },
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
}

async function approveTrialAppeal(input: {
  appealId: string;
  reason: string;
  internalNotes?: string;
  actor: TrialAppealActor;
}) {
  const reservation = await reserveTrialAppealApproval(input);
  if (reservation.alreadyApproved || !reservation.attemptId) {
    return getAdminTrialAppealDetail(input.appealId);
  }
  const { appeal, attemptId } = reservation;

  try {
    const existing = await Subscription.findOne({
      companyId: appeal.companyId,
    });
    if (existing && !existing.trialStart) {
      throw new HttpError(
        409,
        "TRIAL_SUBSCRIPTION_CONFLICT",
        "A non-trial subscription already exists for this company.",
      );
    }
    const subscription =
      existing ??
      (await startTrialSubscription(
        appeal.companyId.toString(),
        input.actor.id,
      ));
    if (!subscription.trialStart) {
      throw new HttpError(
        409,
        "TRIAL_SUBSCRIPTION_CONFLICT",
        "The company subscription could not be converted to a free trial.",
      );
    }
    const finalized = await finalizeApprovedAppeal({
      appeal,
      attemptId,
      subscriptionId: subscription._id,
      actor: input.actor,
      recovered: Boolean(existing),
    });
    if (!finalized) {
      throw new HttpError(
        409,
        "TRIAL_APPEAL_APPROVAL_IN_PROGRESS",
        "Another review attempt now owns trial activation. Refresh the appeal.",
      );
    }
    return getAdminTrialAppealDetail(input.appealId);
  } catch (error) {
    const recovered = await Subscription.findOne({
      companyId: appeal.companyId,
      trialStart: { $type: "date" },
    });
    if (recovered) {
      const finalized = await finalizeApprovedAppeal({
        appeal,
        attemptId,
        subscriptionId: recovered._id,
        actor: input.actor,
        recovered: true,
      });
      if (finalized) {
        return getAdminTrialAppealDetail(input.appealId);
      }
      throw new HttpError(
        409,
        "TRIAL_APPEAL_APPROVAL_IN_PROGRESS",
        "Another review attempt now owns trial activation. Refresh the appeal.",
      );
    }
    const errorCode =
      error instanceof HttpError
        ? error.code
        : "TRIAL_ACTIVATION_FAILED";
    await rollBackFailedApproval({
      appeal,
      attemptId,
      actor: input.actor,
      errorCode,
    });
    throw error;
  }
}

async function denyTrialAppeal(input: {
  appealId: string;
  reason: string;
  internalNotes?: string;
  actor: TrialAppealActor;
}) {
  const connection = await dbConnect();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      const appeal = await TrialAppeal.findById(input.appealId)
        .select("+internalNotes")
        .session(session);
      if (!appeal) {
        throw new HttpError(
          404,
          "TRIAL_APPEAL_NOT_FOUND",
          "The trial appeal was not found.",
        );
      }
      if (appeal.status === "DENIED") return;
      if (appeal.status !== "SUBMITTED") {
        throw new HttpError(
          409,
          "TRIAL_APPEAL_DECISION_IN_PROGRESS",
          "This appeal can no longer be denied from its current state.",
        );
      }
      appeal.status = "DENIED";
      appeal.reviewReason = input.reason.trim();
      appeal.internalNotes =
        input.internalNotes?.trim() || appeal.internalNotes || null;
      appeal.reviewedById = new Types.ObjectId(input.actor.id);
      appeal.reviewedAt = new Date();
      await appeal.save({ session });
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_DENIED",
          metadata: {
            status: appeal.status,
            reasonProvided: true,
            internalNotesUpdated:
              input.internalNotes !== undefined,
          },
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  return getAdminTrialAppealDetail(input.appealId);
}

async function saveTrialAppealNotes(input: {
  appealId: string;
  internalNotes?: string;
  actor: TrialAppealActor;
}) {
  const connection = await dbConnect();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      const appeal = await TrialAppeal.findById(input.appealId)
        .select("+internalNotes")
        .session(session);
      if (!appeal) {
        throw new HttpError(
          404,
          "TRIAL_APPEAL_NOT_FOUND",
          "The trial appeal was not found.",
        );
      }
      appeal.internalNotes = input.internalNotes?.trim() || null;
      await appeal.save({ session });
      await writeAppealAudit(
        {
          appeal,
          actor: input.actor,
          action: "TRIAL_APPEAL_INTERNAL_NOTES_UPDATED",
          metadata: { internalNotesUpdated: true },
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  return getAdminTrialAppealDetail(input.appealId);
}

export async function reviewTrialAppeal(input: {
  appealId: string;
  action: AdminTrialAppealAction;
  reason?: string;
  internalNotes?: string;
  actor: TrialAppealActor;
}) {
  if (!Types.ObjectId.isValid(input.appealId)) {
    throw new HttpError(
      404,
      "TRIAL_APPEAL_NOT_FOUND",
      "The trial appeal was not found.",
    );
  }
  if (
    input.action !== "SAVE_NOTES" &&
    (!input.reason || input.reason.trim().length < 20)
  ) {
    throw new HttpError(
      422,
      "TRIAL_APPEAL_REASON_REQUIRED",
      "Enter a clear review reason of at least 20 characters.",
    );
  }
  if (input.action === "APPROVE") {
    return approveTrialAppeal({
      appealId: input.appealId,
      reason: input.reason!,
      internalNotes: input.internalNotes,
      actor: input.actor,
    });
  }
  if (input.action === "DENY") {
    return denyTrialAppeal({
      appealId: input.appealId,
      reason: input.reason!,
      internalNotes: input.internalNotes,
      actor: input.actor,
    });
  }
  return saveTrialAppealNotes({
    appealId: input.appealId,
    internalNotes: input.internalNotes,
    actor: input.actor,
  });
}

function safeAuditMetadata(metadata: Record<string, unknown>) {
  const allowed = [
    "status",
    "code",
    "originalDecision",
    "matchedPreviousTrial",
    "reasonProvided",
    "internalNotesUpdated",
    "identityClaimsReserved",
    "identityClaimsReleased",
    "subscriptionActivated",
    "activationRecovered",
    "failClosed",
  ] as const;
  return Object.fromEntries(
    allowed.flatMap((key) =>
      metadata[key] === undefined ? [] : [[key, metadata[key]]],
    ),
  );
}

export async function listTrialAppeals(input: {
  status?: TrialAppealStatus;
  page: number;
  limit: number;
}) {
  await dbConnect();
  const filter = input.status ? { status: input.status } : {};
  const [appeals, total, counts] = await Promise.all([
    TrialAppeal.find(filter)
      .sort({ submittedAt: 1, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit)
      .lean(),
    TrialAppeal.countDocuments(filter),
    TrialAppeal.aggregate<{ _id: TrialAppealStatus; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);
  const [companies, verifications, decisions] = await Promise.all([
    Company.find({
      _id: { $in: appeals.map((appeal) => appeal.companyId) },
    })
      .select("name status countryCode")
      .lean(),
    BusinessVerification.find({
      companyId: {
        $in: appeals.map((appeal) => appeal.companyId),
      },
    })
      .select(
        "companyId legalBusinessName businessType verificationStatus",
      )
      .lean(),
    TrialEligibilityDecision.find({
      _id: { $in: appeals.map((appeal) => appeal.decisionId) },
    }).lean(),
  ]);
  const companyById = new Map(
    companies.map((company) => [
      company._id.toString(),
      company,
    ]),
  );
  const verificationByCompany = new Map(
    verifications.map((verification) => [
      verification.companyId.toString(),
      verification,
    ]),
  );
  const decisionById = new Map(
    decisions.map((decision) => [
      decision._id.toString(),
      decision,
    ]),
  );
  return {
    items: appeals.map((appeal) => {
      const company = companyById.get(appeal.companyId.toString());
      const verification = verificationByCompany.get(
        appeal.companyId.toString(),
      );
      const decision = decisionById.get(appeal.decisionId.toString());
      return {
        id: appeal._id.toString(),
        companyId: appeal.companyId.toString(),
        companyName:
          company?.name ??
          verification?.legalBusinessName ??
          "Unavailable company",
        legalBusinessName:
          verification?.legalBusinessName ??
          company?.name ??
          "Unavailable company",
        countryCode: company?.countryCode ?? "",
        companyStatus: company?.status ?? "UNKNOWN",
        verificationStatus:
          verification?.verificationStatus ?? "UNKNOWN",
        businessType: verification?.businessType ?? null,
        status: appeal.status,
        originalDecision:
          decision?.decision ?? "UNKNOWN",
        riskLevel: trialRiskLevel(decision?.riskScore ?? 100),
        matchedPreviousTrial:
          decision?.matchedPreviousTrial ?? false,
        submittedAt:
          iso(appeal.submittedAt) ?? new Date(0).toISOString(),
        reviewedAt: iso(appeal.reviewedAt),
      };
    }),
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / input.limit)),
    },
    counts: Object.fromEntries(
      TRIAL_APPEAL_STATUSES.map((status) => [
        status,
        counts.find((entry) => entry._id === status)?.count ?? 0,
      ]),
    ),
  };
}

export async function getAdminTrialAppealDetail(appealId: string) {
  if (!Types.ObjectId.isValid(appealId)) {
    throw new HttpError(
      404,
      "TRIAL_APPEAL_NOT_FOUND",
      "The trial appeal was not found.",
    );
  }
  await dbConnect();
  const appeal = await TrialAppeal.findById(appealId).select(
    "+internalNotes +lastActivationErrorCode",
  );
  if (!appeal) {
    throw new HttpError(
      404,
      "TRIAL_APPEAL_NOT_FOUND",
      "The trial appeal was not found.",
    );
  }
  const [decision, company, verification, subscription, audits] =
    await Promise.all([
      TrialEligibilityDecision.findOne({
        _id: appeal.decisionId,
        companyId: appeal.companyId,
      }),
      Company.findById(appeal.companyId)
        .select("name status countryCode createdAt")
        .lean(),
      BusinessVerification.findOne({
        companyId: appeal.companyId,
      })
        .select(
          "legalBusinessName businessType verificationStatus",
        )
        .lean(),
      Subscription.findOne({
        companyId: appeal.companyId,
        trialStart: { $type: "date" },
      }).select("status trialStart trialEnd"),
      AuditLog.find({
        companyId: appeal.companyId,
        entityType: "TrialAppeal",
        entityId: appeal._id.toString(),
      })
        .select("actorEmail actorRole action metadata createdAt")
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
    ]);
  return {
    appeal: {
      ...companyAppeal(appeal)!,
      internalNotes: appeal.internalNotes?.trim() || null,
      approvalStartedAt: iso(appeal.approvalStartedAt),
      lastActivationErrorCode:
        appeal.lastActivationErrorCode?.trim() || null,
    },
    decision: serializeTrialDecisionSummary(decision),
    company: company
      ? {
          id: company._id.toString(),
          name: company.name,
          legalBusinessName:
            verification?.legalBusinessName ?? company.name,
          status: company.status,
          countryCode: company.countryCode,
          businessType: verification?.businessType ?? null,
          verificationStatus:
            verification?.verificationStatus ?? "UNKNOWN",
          createdAt:
            iso(company.createdAt) ?? new Date(0).toISOString(),
        }
      : null,
    trial:
      subscription?.trialStart
        ? {
            subscriptionId: subscription._id.toString(),
            status: subscription.status,
            trialStart:
              iso(subscription.trialStart) ??
              new Date(0).toISOString(),
            trialEnd: iso(subscription.trialEnd),
          }
        : null,
    auditHistory: audits.map((audit) => ({
      id: audit._id.toString(),
      actorEmail: audit.actorEmail ?? null,
      actorRole: audit.actorRole ?? null,
      action: audit.action,
      metadata: safeAuditMetadata(audit.metadata),
      createdAt:
        iso(audit.createdAt) ?? new Date(0).toISOString(),
    })),
  };
}
