import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export const BUSINESS_IDENTITY_CLAIM_TYPES = [
  "USDOT",
  "STATE_BUSINESS_REGISTRATION",
  "VERIFIED_BUSINESS_PHONE",
  "VERIFIED_REPRESENTATIVE_PHONE",
] as const;

export type BusinessIdentityClaimType =
  (typeof BUSINESS_IDENTITY_CLAIM_TYPES)[number];

export const BUSINESS_IDENTITY_CLAIM_STATES = [
  "RESERVED",
  "VERIFIED",
] as const;

export type BusinessIdentityClaimState =
  (typeof BUSINESS_IDENTITY_CLAIM_STATES)[number];

export interface BusinessIdentityClaimRecord {
  companyId: Types.ObjectId;
  verificationId: Types.ObjectId;
  identityType: BusinessIdentityClaimType;
  identityHash: string;
  claimState: BusinessIdentityClaimState;
  reservedAt: Date;
  verifiedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const businessIdentityClaimSchema =
  new Schema<BusinessIdentityClaimRecord>(
    {
      companyId: {
        type: Schema.Types.ObjectId,
        ref: "Company",
        required: true,
      },
      verificationId: {
        type: Schema.Types.ObjectId,
        ref: "BusinessVerification",
        required: true,
      },
      identityType: {
        type: String,
        enum: BUSINESS_IDENTITY_CLAIM_TYPES,
        required: true,
      },
      identityHash: {
        type: String,
        required: true,
        trim: true,
        minlength: 64,
        maxlength: 64,
        select: false,
      },
      claimState: {
        type: String,
        enum: BUSINESS_IDENTITY_CLAIM_STATES,
        required: true,
      },
      reservedAt: {
        type: Date,
        required: true,
        default: Date.now,
      },
      verifiedAt: { type: Date, default: null },
    },
    { timestamps: true, versionKey: false },
  );

businessIdentityClaimSchema.index(
  { identityType: 1, identityHash: 1 },
  {
    unique: true,
    name: "unique_business_identity_claim",
  },
);
businessIdentityClaimSchema.index(
  { verificationId: 1, identityType: 1 },
  {
    unique: true,
    name: "unique_verification_identity_type",
  },
);
businessIdentityClaimSchema.index({
  companyId: 1,
  claimState: 1,
  createdAt: -1,
});

export type BusinessIdentityClaimDocument =
  HydratedDocument<BusinessIdentityClaimRecord>;

export const BusinessIdentityClaim =
  (models.BusinessIdentityClaim as
    | Model<BusinessIdentityClaimRecord>
    | undefined) ??
  model<BusinessIdentityClaimRecord>(
    "BusinessIdentityClaim",
    businessIdentityClaimSchema,
  );
