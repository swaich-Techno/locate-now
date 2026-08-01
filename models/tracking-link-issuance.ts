import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export interface TrackingLinkIssuanceRecord {
  companyId: Types.ObjectId;
  trackingRequestId: Types.ObjectId;
  idempotencyKeyHash: string;
  encryptedToken: string;
  tokenVersion: number;
  requestExpiresAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const trackingLinkIssuanceSchema =
  new Schema<TrackingLinkIssuanceRecord>(
    {
      companyId: {
        type: Schema.Types.ObjectId,
        ref: "Company",
        required: true,
      },
      trackingRequestId: {
        type: Schema.Types.ObjectId,
        ref: "TrackingRequest",
        required: true,
      },
      idempotencyKeyHash: {
        type: String,
        required: true,
        select: false,
        minlength: 64,
        maxlength: 64,
      },
      encryptedToken: {
        type: String,
        required: true,
        select: false,
        maxlength: 512,
      },
      tokenVersion: {
        type: Number,
        required: true,
        min: 2,
      },
      requestExpiresAt: {
        type: Date,
        required: true,
      },
      expiresAt: {
        type: Date,
        required: true,
      },
    },
    { timestamps: true, versionKey: false },
  );

trackingLinkIssuanceSchema.index(
  {
    companyId: 1,
    trackingRequestId: 1,
    idempotencyKeyHash: 1,
  },
  {
    unique: true,
    name: "unique_tracking_link_regeneration_idempotency",
  },
);
trackingLinkIssuanceSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "tracking_link_issuance_expiry_ttl",
  },
);

export type TrackingLinkIssuanceDocument =
  HydratedDocument<TrackingLinkIssuanceRecord>;

export const TrackingLinkIssuance =
  (models.TrackingLinkIssuance as
    | Model<TrackingLinkIssuanceRecord>
    | undefined) ??
  model<TrackingLinkIssuanceRecord>(
    "TrackingLinkIssuance",
    trackingLinkIssuanceSchema,
  );
