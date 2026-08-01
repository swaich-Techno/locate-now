import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export interface PasswordResetTokenRecord {
  userId: Types.ObjectId;
  tokenHash: string;
  sessionVersionAtIssue: number;
  expiresAt: Date;
  consumedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetTokenSchema = new Schema<PasswordResetTokenRecord>(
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
    sessionVersionAtIssue: {
      type: Number,
      required: true,
      min: 1,
    },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

passwordResetTokenSchema.index(
  { tokenHash: 1 },
  { unique: true, name: "unique_password_reset_token_hash" },
);
passwordResetTokenSchema.index({ userId: 1, createdAt: -1 });
passwordResetTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "password_reset_expiry_ttl" },
);

export type PasswordResetTokenDocument =
  HydratedDocument<PasswordResetTokenRecord>;

export const PasswordResetToken =
  (models.PasswordResetToken as
    | Model<PasswordResetTokenRecord>
    | undefined) ??
  model<PasswordResetTokenRecord>(
    "PasswordResetToken",
    passwordResetTokenSchema,
  );
