import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  model,
} from "mongoose";

const { models } = mongoose;

export interface ReverseGeocodeCacheRecord {
  latitudeBucket: number;
  longitudeBucket: number;
  approximateAddress: string;
  provider: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const reverseGeocodeCacheSchema =
  new Schema<ReverseGeocodeCacheRecord>(
    {
      latitudeBucket: {
        type: Number,
        required: true,
        min: -90,
        max: 90,
      },
      longitudeBucket: {
        type: Number,
        required: true,
        min: -180,
        max: 180,
      },
      approximateAddress: {
        type: String,
        required: true,
        trim: true,
        maxlength: 500,
      },
      provider: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
      expiresAt: { type: Date, required: true },
    },
    { timestamps: true, versionKey: false },
  );

reverseGeocodeCacheSchema.index(
  { latitudeBucket: 1, longitudeBucket: 1 },
  { unique: true, name: "unique_reverse_geocode_bucket" },
);
reverseGeocodeCacheSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "reverse_geocode_cache_ttl" },
);

export type ReverseGeocodeCacheDocument =
  HydratedDocument<ReverseGeocodeCacheRecord>;

export const ReverseGeocodeCache =
  (models.ReverseGeocodeCache as
    | Model<ReverseGeocodeCacheRecord>
    | undefined) ??
  model<ReverseGeocodeCacheRecord>(
    "ReverseGeocodeCache",
    reverseGeocodeCacheSchema,
  );
