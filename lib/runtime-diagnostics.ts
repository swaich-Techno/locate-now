export const RUNTIME_DIAGNOSTIC_CODES = [
  "MONGODB_URI_MISSING",
  "MONGODB_CONNECTION_FAILED",
  "MONGODB_AUTH_FAILED",
  "TRIAL_IDENTITY_HMAC_SECRET_MISSING",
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

export function classifyRuntimeFailure(
  error: unknown,
): RuntimeDiagnosticCode {
  if (error instanceof RuntimeDiagnosticError) {
    return error.diagnosticCode;
  }
  if (
    error instanceof Error &&
    /TRIAL_IDENTITY_HMAC_SECRET must contain at least 32 characters/i.test(
      error.message,
    )
  ) {
    return "TRIAL_IDENTITY_HMAC_SECRET_MISSING";
  }
  return "INTERNAL_ERROR";
}
