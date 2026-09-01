export const RUNTIME_DIAGNOSTIC_CODES = [
  "MONGODB_URI_MISSING",
  "MONGODB_CONNECTION_FAILED",
  "MONGODB_AUTH_FAILED",
  "PREVIEW_DATABASE_ISOLATION_NOT_VERIFIED",
  "REQUIRED_SECRET_MISSING",
  "DATABASE_OPERATION_FAILED",
  "INTERNAL_ERROR",
] as const;

export type RuntimeDiagnosticCode =
  (typeof RUNTIME_DIAGNOSTIC_CODES)[number];

export class RuntimeDiagnosticError extends Error {
  constructor(
    public readonly diagnosticCode: RuntimeDiagnosticCode,
    message: string,
  ) {
    super(message);
    this.name = "RuntimeDiagnosticError";
  }
}

function errorChain(error: unknown): Array<Record<string, unknown>> {
  const records: Array<Record<string, unknown>> = [];
  const seen = new Set<unknown>();
  let current = error;

  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== "object" || current === null || seen.has(current)) {
      break;
    }
    seen.add(current);
    const record = current as Record<string, unknown>;
    records.push(record);
    current = record.cause ?? record.reason ?? record.originalError;
  }

  return records;
}

function isMongoAuthenticationFailure(error: unknown): boolean {
  return errorChain(error).some((record) => {
    const code = record.code;
    const codeName = typeof record.codeName === "string" ? record.codeName : "";
    const message = typeof record.message === "string" ? record.message : "";
    return (
      code === 18 ||
      codeName === "AuthenticationFailed" ||
      /authentication failed|bad auth|auth error/i.test(message)
    );
  });
}

function isDatabaseFailure(error: unknown): boolean {
  const databaseErrorNames = new Set([
    "CastError",
    "DocumentNotFoundError",
    "MongoBulkWriteError",
    "MongoError",
    "MongoNetworkError",
    "MongoRuntimeError",
    "MongoServerError",
    "MongoServerSelectionError",
    "MongoTopologyClosedError",
    "MongooseError",
    "MongooseServerSelectionError",
    "ParallelSaveError",
    "StrictModeError",
    "ValidationError",
    "VersionError",
  ]);

  return errorChain(error).some((record) => {
    const name = typeof record.name === "string" ? record.name : "";
    return databaseErrorNames.has(name);
  });
}

export function mongoConnectionDiagnostic(
  error: unknown,
): RuntimeDiagnosticError {
  if (isMongoAuthenticationFailure(error)) {
    return new RuntimeDiagnosticError(
      "MONGODB_AUTH_FAILED",
      "The database rejected the configured credentials.",
    );
  }

  return new RuntimeDiagnosticError(
    "MONGODB_CONNECTION_FAILED",
    "The database connection could not be established.",
  );
}

export function classifyRuntimeFailure(
  error: unknown,
): RuntimeDiagnosticCode {
  if (error instanceof RuntimeDiagnosticError) {
    return error.diagnosticCode;
  }
  if (isMongoAuthenticationFailure(error)) return "MONGODB_AUTH_FAILED";
  if (isDatabaseFailure(error)) return "DATABASE_OPERATION_FAILED";
  return "INTERNAL_ERROR";
}
