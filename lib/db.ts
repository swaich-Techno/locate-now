import mongoose from "mongoose";
import {
  mongoConnectionDiagnostic,
  RuntimeDiagnosticError,
} from "./runtime-diagnostics";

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

type MongoEnvironment = {
  MONGODB_URI?: string;
  MONGODB_DB_NAME?: string;
};

export function mongoSettings(environment?: MongoEnvironment) {
  const settings = environment ?? {
    MONGODB_URI: process.env.MONGODB_URI,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
  };
  const uri = settings.MONGODB_URI?.trim();
  if (!uri) {
    throw new RuntimeDiagnosticError(
      "MONGODB_URI_MISSING",
      "MONGODB_URI is not configured. Add a MongoDB Atlas connection string before using Locate Now.",
    );
  }

  return {
    uri,
    databaseName: settings.MONGODB_DB_NAME?.trim() || "locate_now",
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
        throw mongoConnectionDiagnostic(error);
      });
  }

  cache.connection = await cache.promise;
  return cache.connection;
}

export function databaseReady(): boolean {
  return mongoose.connection.readyState === 1;
}
