import { describe, expect, it, vi } from "vitest";
import { resolveAppOrigin } from "../lib/app-origin";
import { mongoSettings } from "../lib/db";
import { handleRouteError } from "../lib/http";
import {
  classifyRuntimeFailure,
  mongoConnectionDiagnostic,
  RuntimeDiagnosticError,
} from "../lib/runtime-diagnostics";

describe("hosted runtime configuration", () => {
  it("prefers the explicit public app origin", () => {
    expect(
      resolveAppOrigin({
        NEXT_PUBLIC_APP_URL: "https://locate-now.example/path",
        VERCEL_URL: "preview.vercel.app",
        NODE_ENV: "production",
      }),
    ).toBe("https://locate-now.example");
  });

  it("uses the Vercel deployment host when no explicit origin is set", () => {
    expect(
      resolveAppOrigin({
        VERCEL_URL: "locate-preview.vercel.app",
        NODE_ENV: "production",
      }),
    ).toBe("https://locate-preview.vercel.app");
  });

  it("uses localhost only for local execution", () => {
    expect(resolveAppOrigin({ NODE_ENV: "development" })).toBe(
      "http://localhost:3000",
    );
    expect(() => resolveAppOrigin({ NODE_ENV: "production" })).toThrow(
      /hosted application origin/i,
    );
  });

  it("classifies a missing MongoDB URI without exposing a value", () => {
    expect(() => mongoSettings({})).toThrowError(
      expect.objectContaining({
        diagnosticCode: "MONGODB_URI_MISSING",
      }),
    );
  });

  it("blocks preview deployments from using the production database name", () => {
    expect(() =>
      mongoSettings({
        MONGODB_URI: "mongodb+srv://preview-user:secret@host/locate_now_preview",
        MONGODB_DB_NAME: "locate_now",
        VERCEL_ENV: "preview",
      }),
    ).toThrowError(
      expect.objectContaining({
        diagnosticCode: "PREVIEW_DATABASE_ISOLATION_NOT_VERIFIED",
      }),
    );
  });

  it("allows preview deployments with an isolated database name", () => {
    expect(
      mongoSettings({
        MONGODB_URI: "mongodb+srv://preview-user:secret@host/locate_now_preview",
        MONGODB_DB_NAME: "locate_now_preview",
        VERCEL_ENV: "preview",
      }),
    ).toEqual({
      uri: "mongodb+srv://preview-user:secret@host/locate_now_preview",
      databaseName: "locate_now_preview",
    });
  });

  it("can enforce preview database isolation locally with PREVIEW_DATABASE_GUARD", () => {
    expect(() =>
      mongoSettings({
        MONGODB_URI: "mongodb+srv://preview-user:secret@host/locate_now",
        MONGODB_DB_NAME: "locate_now",
        NODE_ENV: "development",
        PREVIEW_DATABASE_GUARD: "true",
      }),
    ).toThrowError(
      expect.objectContaining({
        diagnosticCode: "PREVIEW_DATABASE_ISOLATION_NOT_VERIFIED",
      }),
    );
  });

  it("classifies safely detectable MongoDB authentication failures", () => {
    const diagnostic = mongoConnectionDiagnostic({
      name: "MongoServerError",
      code: 18,
      codeName: "AuthenticationFailed",
    });
    expect(diagnostic.diagnosticCode).toBe("MONGODB_AUTH_FAILED");
  });

  it("classifies other initial MongoDB failures as connection failures", () => {
    expect(
      mongoConnectionDiagnostic({ name: "MongoServerSelectionError" })
        .diagnosticCode,
    ).toBe("MONGODB_CONNECTION_FAILED");
  });

  it("classifies database operations and required secrets separately", () => {
    expect(
      classifyRuntimeFailure({ name: "MongoServerError", code: 50 }),
    ).toBe("DATABASE_OPERATION_FAILED");
    expect(
      classifyRuntimeFailure(
        new RuntimeDiagnosticError(
          "REQUIRED_SECRET_MISSING",
          "A required secret is missing.",
        ),
      ),
    ).toBe("REQUIRED_SECRET_MISSING");
  });

  it("keeps runtime diagnostics in server logs and customer responses generic", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = handleRouteError(
      new RuntimeDiagnosticError(
        "MONGODB_URI_MISSING",
        "sensitive configuration detail",
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong. Please try again.",
      },
    });
    expect(String(consoleError.mock.calls[0]?.[0])).toContain(
      '"code":"MONGODB_URI_MISSING"',
    );
    expect(String(consoleError.mock.calls[0]?.[0])).not.toContain(
      "sensitive configuration detail",
    );
    consoleError.mockRestore();
  });
});
