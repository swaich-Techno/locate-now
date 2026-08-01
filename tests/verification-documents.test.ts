import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../lib/http";
import {
  buildSignedS3Request,
  createOpaqueVerificationObjectKey,
  HttpVerificationDocumentMalwareScanner,
  readMalwareScannerConfig,
  readPrivateStorageConfig,
  S3PrivateVerificationDocumentStorage,
  validateVerificationDocument,
  type S3PrivateStorageConfig,
  type VerificationUploadFile,
} from "../lib/business/verification-documents";

function uploadFile(input: {
  name: string;
  type: string;
  bytes: number[];
}): VerificationUploadFile {
  const bytes = Uint8Array.from(input.bytes);
  return {
    name: input.name,
    type: input.type,
    size: bytes.byteLength,
    async arrayBuffer() {
      return bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      );
    },
  };
}

const storageConfiguration: S3PrivateStorageConfig = {
  endpoint: "https://private-storage.example",
  bucket: "locate-now-verification",
  region: "auto",
  accessKeyId: "test-access-key",
  secretAccessKey: "never-expose-this-secret",
  objectPrefix: "verification-documents",
  timeoutMs: 5_000,
};

function expectHttpError(
  action: () => unknown,
  code: string,
): void {
  try {
    action();
    throw new Error("Expected action to throw.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).code).toBe(code);
  }
}

describe("verification document validation", () => {
  it.each([
    {
      name: "registration.pdf",
      type: "application/pdf",
      bytes: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31],
    },
    {
      name: "license.jpeg",
      type: "image/jpeg",
      bytes: [0xff, 0xd8, 0xff, 0xe0, 0x00],
    },
    {
      name: "insurance.png",
      type: "image/png",
      bytes: [
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
      ],
    },
  ])("accepts a matching $type file", async (candidate) => {
    const result = await validateVerificationDocument(
      uploadFile(candidate),
      1_024,
    );
    expect(result.mimeType).toBe(candidate.type);
    expect(result.sizeBytes).toBe(candidate.bytes.length);
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects extension, declared MIME, and magic-byte mismatches", async () => {
    await expect(
      validateVerificationDocument(
        uploadFile({
          name: "license.pdf",
          type: "application/pdf",
          bytes: [0xff, 0xd8, 0xff, 0xe0],
        }),
        1_024,
      ),
    ).rejects.toMatchObject({
      code: "VERIFICATION_DOCUMENT_CONTENT_MISMATCH",
    });
    await expect(
      validateVerificationDocument(
        uploadFile({
          name: "registration.exe",
          type: "application/octet-stream",
          bytes: [0x4d, 0x5a],
        }),
        1_024,
      ),
    ).rejects.toMatchObject({
      code: "VERIFICATION_DOCUMENT_TYPE_NOT_ALLOWED",
    });
  });

  it("rejects empty and oversized payloads before storage", async () => {
    await expect(
      validateVerificationDocument(
        uploadFile({
          name: "registration.pdf",
          type: "application/pdf",
          bytes: [],
        }),
        1_024,
      ),
    ).rejects.toMatchObject({
      code: "VERIFICATION_DOCUMENT_EMPTY",
    });
    await expect(
      validateVerificationDocument(
        uploadFile({
          name: "registration.pdf",
          type: "application/pdf",
          bytes: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31],
        }),
        5,
      ),
    ).rejects.toMatchObject({
      code: "VERIFICATION_DOCUMENT_TOO_LARGE",
    });
  });
});

describe("private verification document providers", () => {
  it("fails closed when storage or scanner credentials are absent", () => {
    expectHttpError(
      () => readPrivateStorageConfig({}),
      "VERIFICATION_DOCUMENT_STORAGE_NOT_CONFIGURED",
    );
    expectHttpError(
      () => readMalwareScannerConfig({}),
      "VERIFICATION_DOCUMENT_SCANNER_NOT_CONFIGURED",
    );
    expectHttpError(
      () =>
        readPrivateStorageConfig({
          VERIFICATION_DOCUMENT_S3_ENDPOINT: "http://storage.example",
          VERIFICATION_DOCUMENT_S3_BUCKET: "private-bucket",
          VERIFICATION_DOCUMENT_S3_ACCESS_KEY_ID: "key",
          VERIFICATION_DOCUMENT_S3_SECRET_ACCESS_KEY: "secret",
        }),
      "VERIFICATION_DOCUMENT_STORAGE_CONFIGURATION_INVALID",
    );
  });

  it("creates random opaque keys with no filename or business identifier", () => {
    const first = createOpaqueVerificationObjectKey(
      "verification-documents",
    );
    const second = createOpaqueVerificationObjectKey(
      "verification-documents",
    );
    expect(first.documentId).toMatch(/^[a-f0-9]{36}$/);
    expect(first.objectKey).toMatch(
      /^verification-documents\/[a-f0-9]{64}$/,
    );
    expect(first.objectKey).not.toBe(second.objectKey);
    expect(first.objectKey).not.toContain(".");
  });

  it("signs private provider requests without exposing the secret", () => {
    const request = buildSignedS3Request({
      configuration: storageConfiguration,
      method: "GET",
      objectKey: "verification-documents/abc123",
      now: new Date("2026-07-29T12:34:56.000Z"),
    });
    expect(request.url.toString()).toBe(
      "https://private-storage.example/locate-now-verification/verification-documents/abc123",
    );
    expect(request.headers.get("authorization")).toContain(
      "AWS4-HMAC-SHA256 Credential=test-access-key/",
    );
    expect(request.headers.get("authorization")).not.toContain(
      storageConfiguration.secretAccessKey,
    );
    expect(request.url.toString()).not.toContain(
      storageConfiguration.secretAccessKey,
    );
  });

  it("uploads privately without a public ACL or filename metadata", async () => {
    const fetcher = vi.fn(
      async (
        _input: string | URL | Request,
        _init?: RequestInit,
      ) => {
        void _input;
        void _init;
        return new Response(null, { status: 200 });
      },
    );
    const storage = new S3PrivateVerificationDocumentStorage(
      storageConfiguration,
      fetcher,
    );
    await storage.put({
      objectKey: "verification-documents/abc123",
      bytes: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]),
      mimeType: "application/pdf",
    });
    const [, request] = fetcher.mock.calls[0];
    const headers = new Headers(request?.headers);
    expect(request?.method).toBe("PUT");
    expect(headers.has("x-amz-acl")).toBe(false);
    expect(headers.has("x-original-filename")).toBe(false);
  });

  it("accepts only an explicit clean or infected scanner verdict", async () => {
    const cleanScanner = new HttpVerificationDocumentMalwareScanner(
      {
        endpoint: "https://scanner.example/scan",
        bearerToken: "private-scanner-token",
        providerName: "TEST_SCANNER",
        timeoutMs: 5_000,
      },
      async () =>
        Response.json({ status: "CLEAN", reference: "provider-123" }),
    );
    const document = await validateVerificationDocument(
      uploadFile({
        name: "registration.pdf",
        type: "application/pdf",
        bytes: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31],
      }),
      1_024,
    );
    await expect(cleanScanner.scan(document)).resolves.toMatchObject({
      status: "CLEAN",
      providerName: "TEST_SCANNER",
      referenceHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });

    const ambiguousScanner =
      new HttpVerificationDocumentMalwareScanner(
        {
          endpoint: "https://scanner.example/scan",
          bearerToken: "private-scanner-token",
          providerName: "TEST_SCANNER",
          timeoutMs: 5_000,
        },
        async () => Response.json({ status: "UNKNOWN" }),
      );
    await expect(ambiguousScanner.scan(document)).rejects.toMatchObject({
      code: "VERIFICATION_DOCUMENT_SCAN_INVALID_RESPONSE",
    });
  });
});

describe("verification document integration contracts", () => {
  it("keeps mutations tenant-scoped and downloads superadmin-only", () => {
    const uploadRoute = readFileSync(
      join(
        process.cwd(),
        "app/api/verification/documents/route.ts",
      ),
      "utf8",
    );
    const deleteRoute = readFileSync(
      join(
        process.cwd(),
        "app/api/verification/documents/[documentId]/route.ts",
      ),
      "utf8",
    );
    const downloadRoute = readFileSync(
      join(
        process.cwd(),
        "app/api/admin/verifications/[id]/documents/[documentId]/route.ts",
      ),
      "utf8",
    );
    expect(uploadRoute).toContain("assertSameOrigin(request)");
    expect(uploadRoute).toContain('"COMPANY_ADMIN"');
    expect(uploadRoute).toContain("assertVerifiedEmail(session)");
    expect(deleteRoute).toContain("assertSameOrigin(request)");
    expect(deleteRoute).toContain('"COMPANY_ADMIN"');
    expect(downloadRoute).toContain('"SUPER_ADMIN"');
    expect(downloadRoute).not.toContain("signedUrl");
    expect(downloadRoute).toContain('"content-disposition"');
    expect(downloadRoute).toContain('"x-content-type-options"');
  });

  it("requires clean supporting evidence for repair-style submissions", () => {
    const service = readFileSync(
      join(process.cwd(), "lib/business/service.ts"),
      "utf8",
    );
    const model = readFileSync(
      join(process.cwd(), "models/business-verification.ts"),
      "utf8",
    );
    expect(service).toContain(
      'document.scanStatus === "CLEAN"',
    );
    expect(service).toContain("CLEAN_SUPPORTING_DOCUMENT_REQUIRED");
    expect(model).toContain("scanReferenceHash");
    expect(model).toMatch(
      /objectKey:[\s\S]*?select:\s*false/,
    );
    expect(model).toMatch(
      /scanReferenceHash:[\s\S]*?select:\s*false/,
    );
  });
});
