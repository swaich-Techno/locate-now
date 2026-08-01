type RecipientTrackingRecord = {
  publicId: string;
  tokenVersion?: number | null;
  title: string;
  driverName: string;
  vehicleLabel?: string | null;
  jobNumber?: string | null;
  reasonForLocation?: string | null;
  requesterName?: string | null;
  requesterDepartment?: string | null;
  supportPhone?: string | null;
  startsAt: Date;
  expiresAt: Date;
  isTest: boolean;
  status: string;
};

type RecipientSenderContext = {
  companyName: string;
  legalBusinessName?: string | null;
  verificationStatus?: string | null;
  fallbackRequesterName?: string | null;
};

export function trackingSenderIsAvailable(input: {
  isTest: boolean;
  companyStatus?: string | null;
  verificationStatus?: string | null;
}) {
  return (
    input.companyStatus === "ACTIVE" &&
    (input.isTest || input.verificationStatus === "VERIFIED")
  );
}

function cleanOptionalText(value: string | null | undefined) {
  const cleaned = value?.trim();
  return cleaned || "";
}

export function requestedSharingDurationMinutes(
  startsAt: Date,
  expiresAt: Date,
) {
  const durationMs = expiresAt.getTime() - startsAt.getTime();
  return Math.max(1, Math.round(durationMs / 60_000));
}

/**
 * Public recipient payload allowlist.
 *
 * Keep this projection explicit: driver phone, internal notes, account email,
 * verification documents/results, billing data, and internal company fields
 * must never be copied into a bearer-link response.
 */
export function serializeRecipientRequestContext(
  record: RecipientTrackingRecord,
  sender: RecipientSenderContext,
) {
  const legalBusinessName =
    cleanOptionalText(sender.legalBusinessName) ||
    cleanOptionalText(sender.companyName);

  return {
    publicId: record.publicId,
    tokenVersion:
      Number.isSafeInteger(record.tokenVersion) &&
      Number(record.tokenVersion) > 0
        ? Number(record.tokenVersion)
        : 1,
    title: record.title,
    driverName: record.driverName,
    vehicleLabel: cleanOptionalText(record.vehicleLabel),
    jobNumber: cleanOptionalText(record.jobNumber),
    reasonForLocation:
      cleanOptionalText(record.reasonForLocation) || record.title,
    requesterName:
      cleanOptionalText(record.requesterName) ||
      cleanOptionalText(sender.fallbackRequesterName),
    requesterDepartment: cleanOptionalText(record.requesterDepartment),
    supportPhone: cleanOptionalText(record.supportPhone),
    companyName: sender.companyName,
    legalBusinessName,
    senderVerified:
      !record.isTest && sender.verificationStatus === "VERIFIED",
    requestedSharingMinutes: requestedSharingDurationMinutes(
      record.startsAt,
      record.expiresAt,
    ),
    isTest: record.isTest,
    expiresAt: record.expiresAt,
    status: record.status,
  };
}
