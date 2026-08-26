import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  model,
} from "mongoose";
import {
  DEMO_SESSION_STATUSES,
  type DemoSessionStatus,
} from "../lib/demo-session";

const { models } = mongoose;

export interface DemoLocationSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: Date;
  receivedAt: Date;
  clientEventId: string;
}

export interface DemoSessionRecord {
  senderTokenHash: string;
  recipientTokenHash: string;
  recipientDeviceIdHash?: string | null;
  status: DemoSessionStatus;
  latestLocation?: DemoLocationSnapshot | null;
  locationCount: number;
  openedAt?: Date | null;
  consentRequestedAt?: Date | null;
  firstLocationAt?: Date | null;
  stoppedAt?: Date | null;
  declinedAt?: Date | null;
  endedAt?: Date | null;
  expiredAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const demoLocationSchema = new Schema<DemoLocationSnapshot>(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracy: {
      type: Number,
      required: true,
      min: Number.MIN_VALUE,
      max: 100_000,
    },
    capturedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    clientEventId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
  },
  { _id: false, versionKey: false },
);

const demoSessionSchema = new Schema<DemoSessionRecord>(
  {
    senderTokenHash: {
      type: String,
      required: true,
      select: false,
      minlength: 64,
      maxlength: 64,
    },
    recipientTokenHash: {
      type: String,
      required: true,
      select: false,
      minlength: 64,
      maxlength: 64,
    },
    recipientDeviceIdHash: {
      type: String,
      select: false,
      minlength: 64,
      maxlength: 64,
      default: null,
    },
    status: {
      type: String,
      enum: DEMO_SESSION_STATUSES,
      required: true,
      default: "CREATED",
    },
    latestLocation: { type: demoLocationSchema, default: null },
    locationCount: { type: Number, required: true, min: 0, default: 0 },
    openedAt: { type: Date, default: null },
    consentRequestedAt: { type: Date, default: null },
    firstLocationAt: { type: Date, default: null },
    stoppedAt: { type: Date, default: null },
    declinedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);

demoSessionSchema.index(
  { senderTokenHash: 1 },
  { unique: true, name: "unique_demo_sender_token" },
);
demoSessionSchema.index(
  { recipientTokenHash: 1 },
  { unique: true, name: "unique_demo_recipient_token" },
);
demoSessionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "demo_session_expiry_ttl" },
);
demoSessionSchema.index({ status: 1, expiresAt: 1 });

export type DemoSessionDocument = HydratedDocument<DemoSessionRecord>;

export const DemoSession =
  (models.DemoSession as Model<DemoSessionRecord> | undefined) ??
  model<DemoSessionRecord>("DemoSession", demoSessionSchema);
