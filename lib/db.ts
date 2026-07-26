import mongoose from "mongoose";

type MongooseCache = {
  connection: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

declare global {
  var __locateNowMongoose: MongooseCache | undefined;
}

const cache: MongooseCache = globalThis.__locateNowMongoose ?? {
  connection: null,
  promise: null,
};

globalThis.__locateNowMongoose = cache;

function mongoSettings() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error(
      "MONGODB_URI is not configured. Add a MongoDB Atlas connection string before using Locate Now.",
    );
  }

  return {
    uri,
    databaseName: process.env.MONGODB_DB_NAME?.trim() || "locate_now",
  };
}

export async function dbConnect(): Promise<typeof mongoose> {
  if (cache.connection) return cache.connection;

  if (!cache.promise) {
    const { uri, databaseName } = mongoSettings();
    mongoose.set("strictQuery", true);

    cache.promise = mongoose
      .connect(uri, {
        dbName: databaseName,
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 10_000,
        socketTimeoutMS: 45_000,
        bufferCommands: false,
      })
      .then((connection) => connection)
      .catch((error: unknown) => {
        cache.promise = null;
        throw error;
      });
  }

  cache.connection = await cache.promise;
  return cache.connection;
}

export function databaseReady(): boolean {
  return mongoose.connection.readyState === 1;
}
