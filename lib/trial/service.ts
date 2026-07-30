import { Types, type ClientSession } from "mongoose";
import { startTrialSubscription } from "@/lib/billing/service";
import { dbConnect } from "@/lib/db";
import { HttpError, isMongoDuplicateKey } from "@/lib/http";
import {
  AuditLog,
  BusinessVerification,
  Subscription,
  TrialEligibilityDecision,
  TrialIdentity,
  TrialRiskEvent,
  TrustedDevice,
  type TrialEligibilityDecisionDocument,
  type TrialIdentityKind,
  type TrustedDeviceDocument,
} from "@/models";
import { keyedTrialHash } from "./privacy";

const STRONG_IDENTITY_KINDS = new Set<TrialIdentityKind>([
  "COMPANY",
  "BUSINESS_PHONE",
  "USDOT",
  "BUSINESS_REGISTRATION",
  "REPRESENTATIVE_PHONE",
  "TRUSTED_DEVICE",
]);

export const TRIAL_REUSE_MESSAGE =
  "This business or device has already used a Locate Now free trial. Select a paid plan or contact support if you believe this is incorrect.";

type IdentityCandidate = {
  kind: TrialIdentityKind;
  valueHash: string;
  strong: boolean;
};

export interface TrialEligibilityEvaluation {
  eligible: boolean;
  riskScore: number;
  matchedPreviousTrial: boolean;
  matchedSignals: TrialIdentityKind[];
  decision:
    | "ELIGIBLE"
    | "BLOCKED_PREVIOUS_TRIAL"
    | "MANUAL_REVIEW"
    | "INELIGIBLE_UNVERIFIED";
  decisionReason: string;
  requiresManualReview: boolean;
  candidates: IdentityCandidate[];
}

function candidate(
  kind: TrialIdentityKind,
  canonicalValue: string | null | undefined,
): IdentityCandidate | null {
  if (!canonicalValue) return null;
  return {
    kind,
    valueHash: keyedTrialHash(
      `trial-identity:${kind}`,
      canonicalValue,
    ),
    strong: STRONG_IDENTITY_KINDS.has(kind),
  };
}

function uniqueKinds(
  values: TrialIdentityKind[],
): TrialIdentityKind[] {
  return [...new Set(values)];
}

function candidatesForVerification(input: {
  companyId: string;
  trustedDeviceId: string;
  businessPhone: string;
  representativePhone: string;
  usdotNumber?: string | null;
  registrationNumber?: string | null;
  registrationCountry: string;
  registrationState?: string | null;
  companyDomain?: string | null;
}): IdentityCandidate[] {
  const registrationKey = input.registrationNumber
    ? [
        input.registrationCountry,
        input.registrationState ?? "",
        input.registrationNumber,
      ].join(":")
    : null;
  return [
    candidate("COMPANY", input.companyId),
    candidate("BUSINESS_PHONE", input.businessPhone),
    candidate("USDOT", input.usdotNumber),
    candidate("BUSINESS_REGISTRATION", registrationKey),
    candidate("COMPANY_DOMAIN", input.companyDomain),
    candidate("REPRESENTATIVE_PHONE", input.representativePhone),
    candidate("TRUSTED_DEVICE", input.trustedDeviceId),
  ].filter((value): value is IdentityCandidate => value !== null);
}

async function evaluateCurrentMatches(input: {
  companyId: string;
  device: TrustedDeviceDocument;
  candidates: IdentityCandidate[];
  requestIpHash: string;
  session?: ClientSession;
}): Promise<TrialEligibilityEvaluation> {
  const hashes = input.candidates.map((item) => item.valueHash);
  const identitiesQuery = TrialIdentity.find({
    companyId: { $ne: input.companyId },
    valueHash: { $in: hashes },
  }).select("+valueHash");
  if (input.session) identitiesQuery.session(input.session);
  const priorIdentities = await identitiesQuery;
  const candidateByHash = new Map(
    input.candidates.map((item) => [item.valueHash, item]),
  );
  const matched = priorIdentities
    .map((identity) => candidateByHash.get(identity.valueHash))
    .filter((value): value is IdentityCandidate => Boolean(value));
  const strongMatches = matched.filter((item) => item.strong);
  const domainMatched = matched.some(
    (item) => item.kind === "COMPANY_DOMAIN",
  );

  let fingerprintMatched = false;
  if (input.device.deviceFingerprintHash) {
    const query = TrustedDevice.exists({
      _id: { $ne: input.device._id },
      companyId: { $ne: input.companyId },
      trustStatus: "TRUSTED",
      deviceFingerprintHash: input.device.deviceFingerprintHash,
    });
    if (input.session) query.session(input.session);
    fingerprintMatched = Boolean(await query);
  }

  const ipQuery = TrustedDevice.exists({
    _id: { $ne: input.device._id },
    companyId: { $ne: input.companyId },
    trustStatus: "TRUSTED",
    recentIpHashes: input.requestIpHash,
  });
  if (input.session) ipQuery.session(input.session);
  const ipMatched = Boolean(await ipQuery);

  if (strongMatches.length > 0 || (domainMatched && fingerprintMatched)) {
    return {
      eligible: false,
      riskScore: 100,
      matchedPreviousTrial: true,
      matchedSignals: uniqueKinds([
        ...strongMatches.map((item) => item.kind),
        ...(domainMatched ? (["COMPANY_DOMAIN"] as const) : []),
        ...(fingerprintMatched ? (["TRUSTED_DEVICE"] as const) : []),
      ]),
      decision: "BLOCKED_PREVIOUS_TRIAL",
      decisionReason: TRIAL_REUSE_MESSAGE,
      requiresManualReview: false,
      candidates: input.candidates,
    };
  }

  if (fingerprintMatched || (domainMatched && ipMatched)) {
    return {
      eligible: false,
      riskScore: fingerprintMatched ? 55 : 40,
      matchedPreviousTrial: false,
      matchedSignals: uniqueKinds([
        ...(domainMatched ? (["COMPANY_DOMAIN"] as const) : []),
        ...(fingerprintMatched ? (["TRUSTED_DEVICE"] as const) : []),
      ]),
      decision: "MANUAL_REVIEW",
      decisionReason:
        "This trial request needs manual review because privacy-preserving supporting signals overlap a previous trial.",
      requiresManualReview: true,
      candidates: input.candidates,
    };
  }

  return {
    eligible: true,
    riskScore: domainMatched ? 25 : ipMatched ? 10 : 0,
    matchedPreviousTrial: false,
    matchedSignals: domainMatched ? ["COMPANY_DOMAIN"] : [],
    decision: "ELIGIBLE",
    decisionReason:
      "No confirmed previous-trial identity matched this verified business and trusted installation.",
    requiresManualReview: false,
    candidates: input.candidates,
  };
}

export async function evaluateTrialEligibility(input: {
  companyId: string;
  userId: string;
  trustedDeviceId: string;
  requestIp: string;
  session?: ClientSession;
}): Promise<TrialEligibilityEvaluation> {
  await dbConnect();
  const verificationQuery = BusinessVerification.findOne({
    companyId: input.companyId,
  }).select(
    "+normalizedBusinessPhone +normalizedAuthorizedRepresentativePhone +normalizedUsdotNumber +normalizedStateBusinessRegistrationNumber +verifiedCompanyDomain",
  );
  const deviceQuery = TrustedDevice.findById(
    input.trustedDeviceId,
  ).select(
    "+installationIdHash +trustedCookieHash +deviceFingerprintHash +firstIpHash +recentIpHashes",
  );
  if (input.session) {
    verificationQuery.session(input.session);
    deviceQuery.session(input.session);
  }
  const [verification, device] = await Promise.all([
    verificationQuery,
    deviceQuery,
  ]);

  if (!verification || verification.verificationStatus !== "VERIFIED") {
    return {
      eligible: false,
      riskScore: 100,
      matchedPreviousTrial: false,
      matchedSignals: [],
      decision: "INELIGIBLE_UNVERIFIED",
      decisionReason:
        "Business verification must be approved before starting a free trial.",
      requiresManualReview: false,
      candidates: [],
    };
  }
  if (!device || device.trustStatus !== "TRUSTED") {
    throw new HttpError(
      409,
      "TRUSTED_DEVICE_REQUIRED",
      "Secure this browser before starting the free trial.",
    );
  }

  const candidates = candidatesForVerification({
    companyId: input.companyId,
    trustedDeviceId: device._id.toString(),
    businessPhone: verification.normalizedBusinessPhone,
    representativePhone:
      verification.normalizedAuthorizedRepresentativePhone,
    usdotNumber: verification.normalizedUsdotNumber,
    registrationNumber:
      verification.normalizedStateBusinessRegistrationNumber,
    registrationCountry: verification.country,
    registrationState: verification.stateBusinessRegistrationState,
    companyDomain: verification.verifiedCompanyDomain,
  });

  return evaluateCurrentMatches({
    companyId: input.companyId,
    device,
    candidates,
    requestIpHash: keyedTrialHash("request-ip", input.requestIp),
    session: input.session,
  });
}

async function createDecisionAndClaims(input: {
  companyId: string;
  userId: string;
  trustedDeviceId: string;
  idempotencyKey: string;
  requestIp: string;
}): Promise<TrialEligibilityDecisionDocument> {
  const connection = await dbConnect();
  const session = await connection.startSession();
  const decisionId = new Types.ObjectId();
  let evaluation: TrialEligibilityEvaluation | null = null;

  try {
    await session.withTransaction(async () => {
      evaluation = await evaluateTrialEligibility({
        companyId: input.companyId,
        userId: input.userId,
        trustedDeviceId: input.trustedDeviceId,
        requestIp: input.requestIp,
        session,
      });
      const current = evaluation;
      await TrialEligibilityDecision.create(
        [
          {
            _id: decisionId,
            companyId: input.companyId,
            userId: input.userId,
            trustedDeviceId: input.trustedDeviceId,
            idempotencyKey: input.idempotencyKey,
            eligible: current.eligible,
            riskScore: current.riskScore,
            matchedPreviousTrial: current.matchedPreviousTrial,
            matchedSignals: current.matchedSignals,
            decision: current.decision,
            decisionReason: current.decisionReason,
            requiresManualReview: current.requiresManualReview,
            createdAt: new Date(),
          },
        ],
        { session },
      );

      if (current.eligible) {
        await TrialIdentity.insertMany(
          current.candidates.map((item) => ({
            companyId: input.companyId,
            decisionId,
            kind: item.kind,
            valueHash: item.valueHash,
            claimKey: item.strong
              ? `${item.kind}:${item.valueHash}`
              : null,
            firstClaimedAt: new Date(),
            createdAt: new Date(),
          })),
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }

  if (!evaluation) {
    throw new HttpError(
      503,
      "TRIAL_DECISION_FAILED",
      "The trial decision could not be recorded. Please try again.",
    );
  }
  const decision = await TrialEligibilityDecision.findById(decisionId);
  if (!decision) {
    throw new HttpError(
      503,
      "TRIAL_DECISION_FAILED",
      "The trial decision could not be restored. Please try again.",
    );
  }
  return decision;
}

export async function activateVerifiedCompanyTrial(input: {
  companyId: string;
  userId: string;
  trustedDeviceId: string;
  idempotencyKey: string;
  requestIp: string;
  userAgent: string;
}) {
  if (
    !input.idempotencyKey ||
    input.idempotencyKey.length > 200
  ) {
    throw new HttpError(
      422,
      "IDEMPOTENCY_KEY_REQUIRED",
      "A valid trial-activation idempotency key is required.",
    );
  }
  await dbConnect();

  let decision = await TrialEligibilityDecision.findOne({
    companyId: input.companyId,
    idempotencyKey: input.idempotencyKey,
  });
  if (!decision) {
    decision = await TrialEligibilityDecision.findOne({
      companyId: input.companyId,
      eligible: true,
    }).sort({ createdAt: 1 });
  }
  if (!decision) {
    try {
      decision = await createDecisionAndClaims(input);
    } catch (error) {
      if (!isMongoDuplicateKey(error)) throw error;
      decision = await TrialEligibilityDecision.findOne({
        companyId: input.companyId,
        idempotencyKey: input.idempotencyKey,
      });
      if (!decision) {
        const evaluation = await evaluateTrialEligibility(input);
        throw new HttpError(
          409,
          "TRIAL_ALREADY_USED",
          evaluation.decisionReason || TRIAL_REUSE_MESSAGE,
        );
      }
    }
  }

  await TrialRiskEvent.create({
    companyId: input.companyId,
    userId: input.userId,
    trustedDeviceId: input.trustedDeviceId,
    decisionId: decision._id,
    type: `TRIAL_${decision.decision}`,
    severity: decision.eligible
      ? "INFO"
      : decision.requiresManualReview
        ? "WARNING"
        : "HIGH",
    signalTypes: decision.matchedSignals,
    ipHash: keyedTrialHash("request-ip", input.requestIp),
    metadata: {
      riskScore: decision.riskScore,
      matchedPreviousTrial: decision.matchedPreviousTrial,
    },
  });

  if (!decision.eligible) {
    return { decision, subscription: null };
  }

  const subscription = await startTrialSubscription(
    input.companyId,
    input.userId,
  );
  await TrialIdentity.updateMany(
    {
      companyId: input.companyId,
      decisionId: decision._id,
      subscriptionId: null,
    },
    { $set: { subscriptionId: subscription._id } },
  );
  await AuditLog.create({
    companyId: input.companyId,
    actorId: input.userId,
    actorRole: "COMPANY_ADMIN",
    action: "TRIAL_ELIGIBILITY_DECIDED",
    entityType: "TrialEligibilityDecision",
    entityId: decision._id.toString(),
    ipAddress: null,
    userAgent: input.userAgent,
    metadata: {
      eligible: true,
      riskScore: decision.riskScore,
      matchedSignals: decision.matchedSignals,
    },
  }).catch(() => undefined);

  return { decision, subscription };
}

export async function companyHasActivatedTrial(
  companyId: string,
): Promise<boolean> {
  await dbConnect();
  return Boolean(
    await Subscription.exists({
      companyId,
      trialStart: { $type: "date" },
    }),
  );
}
