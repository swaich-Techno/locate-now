import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

const objectId = Schema.Types.ObjectId;

export interface TwoFactorSetupRecord {
  userId: Types.ObjectId;
  encryptedSecret: string;
  sessionBindingHash: string;
  sessionVersionAtIssue: number;
  consumedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const twoFactorSetupSchema = new Schema<TwoFactorSetupRecord>(
  {
    userId: { type: objectId, ref: "User", required: true },
    encryptedSecret: { type: String, required: true, select: false },
    sessionBindingHash: {
      type: String,
      required: true,
      select: false,
    },
    sessionVersionAtIssue: {
      type: Number,
      required: true,
      min: 1,
    },
    consumedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);
twoFactorSetupSchema.index({ userId: 1 }, { unique: true });
twoFactorSetupSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "two_factor_setup_ttl" },
);

export interface TwoFactorChallengeRecord {
  challengeHash: string;
  userId: Types.ObjectId;
  authMethod: "password" | "oauth";
  returnTo: string;
  sessionVersion: number;
  attempts: number;
  maxAttempts: number;
  consumedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const twoFactorChallengeSchema =
  new Schema<TwoFactorChallengeRecord>(
    {
      challengeHash: {
        type: String,
        required: true,
        select: false,
      },
      userId: { type: objectId, ref: "User", required: true },
      authMethod: {
        type: String,
        enum: ["password", "oauth"],
        required: true,
      },
      returnTo: {
        type: String,
        required: true,
        maxlength: 500,
      },
      sessionVersion: {
        type: Number,
        required: true,
        min: 1,
      },
      attempts: {
        type: Number,
        required: true,
        min: 0,
        default: 0,
      },
      maxAttempts: {
        type: Number,
        required: true,
        min: 1,
        max: 10,
        default: 5,
      },
      consumedAt: { type: Date, default: null },
      expiresAt: { type: Date, required: true },
      createdAt: { type: Date, required: true, default: Date.now },
    },
    { versionKey: false },
  );
twoFactorChallengeSchema.index(
  { challengeHash: 1 },
  { unique: true },
);
twoFactorChallengeSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "two_factor_challenge_ttl" },
);
twoFactorChallengeSchema.index({ userId: 1, createdAt: -1 });

export interface AuthRateBucketRecord {
  action: string;
  keyHash: string;
  windowStart: Date;
  count: number;
  expiresAt: Date;
}

const authRateBucketSchema = new Schema<AuthRateBucketRecord>(
  {
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    keyHash: {
      type: String,
      required: true,
      select: false,
    },
    windowStart: { type: Date, required: true },
    count: { type: Number, required: true, min: 1, default: 1 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
authRateBucketSchema.index(
  { action: 1, keyHash: 1, windowStart: 1 },
  { unique: true },
);
authRateBucketSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "auth_rate_bucket_ttl" },
);

export type TwoFactorSetupDocument =
  HydratedDocument<TwoFactorSetupRecord>;
export type TwoFactorChallengeDocument =
  HydratedDocument<TwoFactorChallengeRecord>;
export type AuthRateBucketDocument =
  HydratedDocument<AuthRateBucketRecord>;

export const TwoFactorSetup =
  (models.TwoFactorSetup as
    | Model<TwoFactorSetupRecord>
    | undefined) ??
  model<TwoFactorSetupRecord>(
    "TwoFactorSetup",
    twoFactorSetupSchema,
  );

export const TwoFactorChallenge =
  (models.TwoFactorChallenge as
    | Model<TwoFactorChallengeRecord>
    | undefined) ??
  model<TwoFactorChallengeRecord>(
    "TwoFactorChallenge",
    twoFactorChallengeSchema,
  );

export const AuthRateBucket =
  (models.AuthRateBucket as
    | Model<AuthRateBucketRecord>
    | undefined) ??
  model<AuthRateBucketRecord>(
    "AuthRateBucket",
    authRateBucketSchema,
  );
