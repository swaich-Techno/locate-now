import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  Types,
  model,
} from "mongoose";

const { models } = mongoose;

export const OAUTH_PROVIDERS = ["google", "linkedin"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const OAUTH_INTENTS = ["login", "link"] as const;
export type OAuthIntent = (typeof OAUTH_INTENTS)[number];

export interface OAuthIdentityRecord {
  provider: OAuthProvider;
  issuer: string;
  providerSubject: string;
  userId: Types.ObjectId;
  emailAtLink: string;
  emailVerifiedAtLink: boolean;
  lastUsedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const oauthIdentitySchema = new Schema<OAuthIdentityRecord>(
  {
    provider: {
      type: String,
      enum: OAUTH_PROVIDERS,
      required: true,
    },
    issuer: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    providerSubject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    emailAtLink: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    emailVerifiedAtLink: {
      type: Boolean,
      required: true,
      default: true,
    },
    lastUsedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { timestamps: true, versionKey: false },
);

oauthIdentitySchema.index(
  { issuer: 1, providerSubject: 1 },
  { unique: true, name: "unique_oauth_issuer_subject" },
);
oauthIdentitySchema.index(
  { provider: 1, userId: 1 },
  { unique: true, name: "unique_oauth_provider_user" },
);
oauthIdentitySchema.index({ userId: 1, lastUsedAt: -1 });

export type OAuthIdentityDocument =
  HydratedDocument<OAuthIdentityRecord>;

export const OAuthIdentity =
  (models.OAuthIdentity as Model<OAuthIdentityRecord> | undefined) ??
  model<OAuthIdentityRecord>("OAuthIdentity", oauthIdentitySchema);

export interface OAuthTransactionRecord {
  provider: OAuthProvider;
  intent: OAuthIntent;
  stateHash: string;
  browserBindingHash: string;
  requesterHash: string;
  encryptedSecrets: string;
  returnTo: string;
  initiatingUserId?: Types.ObjectId | null;
  initiatingSessionVersion?: number | null;
  initiatingSessionId?: string | null;
  initiatingAuthenticatedAt?: number | null;
  initiatingAuthMethod?: "password" | "oauth" | null;
  consumedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const oauthTransactionSchema = new Schema<OAuthTransactionRecord>(
  {
    provider: {
      type: String,
      enum: OAUTH_PROVIDERS,
      required: true,
    },
    intent: {
      type: String,
      enum: OAUTH_INTENTS,
      required: true,
      default: "login",
    },
    stateHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    browserBindingHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    requesterHash: {
      type: String,
      required: true,
      select: false,
      maxlength: 64,
    },
    encryptedSecrets: {
      type: String,
      required: true,
      select: false,
      maxlength: 2_048,
    },
    returnTo: {
      type: String,
      required: true,
      maxlength: 500,
      default: "/dashboard",
    },
    initiatingUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    initiatingSessionVersion: {
      type: Number,
      min: 1,
      default: null,
    },
    initiatingSessionId: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
    },
    initiatingAuthenticatedAt: {
      type: Number,
      min: 1,
      default: null,
    },
    initiatingAuthMethod: {
      type: String,
      enum: ["password", "oauth"],
      default: null,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { versionKey: false },
);

oauthTransactionSchema.index(
  { stateHash: 1 },
  { unique: true, name: "unique_oauth_state_hash" },
);
oauthTransactionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "oauth_transaction_ttl" },
);
oauthTransactionSchema.index({
  provider: 1,
  requesterHash: 1,
  createdAt: -1,
});
oauthTransactionSchema.index({
  initiatingUserId: 1,
  createdAt: -1,
});

export type OAuthTransactionDocument =
  HydratedDocument<OAuthTransactionRecord>;

export const OAuthTransaction =
  (models.OAuthTransaction as Model<OAuthTransactionRecord> | undefined) ??
  model<OAuthTransactionRecord>(
    "OAuthTransaction",
    oauthTransactionSchema,
  );
