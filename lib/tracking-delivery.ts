type ActiveTrackingRecord = {
  _id: unknown;
  consentedAt?: Date | null;
  firstLocationAt?: Date | null;
};

export function activeTrackingDeliveryMutation(
  record: ActiveTrackingRecord,
  receivedAt: Date,
) {
  if (!Number.isFinite(receivedAt.getTime())) {
    throw new Error("A valid location receipt time is required.");
  }

  return {
    filter: {
      _id: record._id,
      status: "ACTIVE" as const,
      expiresAt: { $gt: receivedAt },
    },
    update: {
      $set: {
        consentedAt: record.consentedAt ?? receivedAt,
        firstLocationAt: record.firstLocationAt ?? receivedAt,
        lastLocationAt: receivedAt,
      },
      $inc: { pingCount: 1 },
    },
  };
}
