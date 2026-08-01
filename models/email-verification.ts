import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export interface EmailVerificationTokenRecord {
  userId: Types.ObjectId;
  tokenHash: string;
  emailHash: string;
  expiresAt: Date;
  consumedAt?: Date | null;
  invalidatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const emailVerificationTokenSchema =
  new Schema<EmailVerificationTokenRecord>(
    {
      userId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      tokenHash: {
        type: String,
        required: true,
        select: false,
        minlength: 64,
        maxlength: 64,
      },
      emailHash: {
        type: String,
        required: true,
        select: false,
        minlength: 64,
        maxlength: 64,
      },
      expiresAt: { type: Date, required: true },
      consumedAt: { type: Date, default: null },
      invalidatedAt: { type: Date, default: null },
    },
    { timestamps: true, versionKey: false },
  );

emailVerificationTokenSchema.index(
  { tokenHash: 1 },
  { unique: true, name: "unique_email_verification_token_hash" },
);
emailVerificationTokenSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      consumedAt: null,
      invalidatedAt: null,
    },
    name: "one_active_email_verification_per_user",
  },
);
emailVerificationTokenSchema.index({ userId: 1, createdAt: -1 });
emailVerificationTokenSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "email_verification_expiry_ttl",
  },
);

export type EmailVerificationTokenDocument =
  HydratedDocument<EmailVerificationTokenRecord>;

export const EmailVerificationToken =
  (models.EmailVerificationToken as
    | Model<EmailVerificationTokenRecord>
    | undefined) ??
  model<EmailVerificationTokenRecord>(
    "EmailVerificationToken",
    emailVerificationTokenSchema,
  );
