import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { HttpError } from "../http";

export const VERIFICATION_DOCUMENT_TYPES = [
  "BUSINESS_REGISTRATION",
  "REPAIR_FACILITY_LICENSE",
  "TOWING_LICENSE",
  "COMMERCIAL_INSURANCE",
  "OTHER_BUSINESS_LICENSE",
] as const;

export type VerificationDocumentType =
  (typeof VERIFICATION_DOCUMENT_TYPES)[number];

export const VERIFICATION_DOCUMENT_TYPE_LABELS: Record<
  VerificationDocumentType,
  string
> = {
  BUSINESS_REGISTRATION: "Business registration",
  REPAIR_FACILITY_LICENSE: "Repair facility license",
  TOWING_LICENSE: "Towing license",
  COMMERCIAL_INSURANCE: "Commercial insurance",
  OTHER_BUSINESS_LICENSE: "Other business license",
};

const MAXIMUM_HARD_FILE_BYTES = 10 * 1_024 * 1_024;
const DEFAULT_MAXIMUM_FILE_BYTES = 5 * 1_024 * 1_024;
const DEFAULT_MAXIMUM_FILES = 5;
const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");

type Environment = Record<string, string | undefined>;
type FetchImplementation = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface VerificationUploadFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface ValidatedVerificationDocument {
  bytes: Uint8Array;
  mimeType: "application/pdf" | "image/jpeg" | "image/png";
  sizeBytes: number;
  sha256: string;
}

export interface S3PrivateStorageConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  objectPrefix: string;
  timeoutMs: number;
}

export interface MalwareScannerConfig {
  endpoint: string;
  bearerToken: string;
  providerName: string;
  timeoutMs: number;
}

export interface MalwareScanResult {
  status: "CLEAN" | "INFECTED";
  providerName: string;
  referenceHash: string | null;
}

export interface SignedS3Request {
  url: URL;
  headers: Headers;
}

function integerSetting(input: {
  env: Environment;
  name: string;
  fallback: number;
  minimum: number;
  maximum: number;
}): number {
  const raw = input.env[input.name]?.trim();
  if (!raw) return input.fallback;
  const value = Number(raw);
  if (
    !Number.isSafeInteger(value) ||
    value < input.minimum ||
    value > input.maximum
  ) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_CONFIGURATION_INVALID",
      "Verification document storage is not configured correctly.",
    );
  }
  return value;
}

export function verificationDocumentMaximumBytes(
  env: Environment = process.env,
): number {
  return integerSetting({
    env,
    name: "VERIFICATION_DOCUMENT_MAX_BYTES",
    fallback: DEFAULT_MAXIMUM_FILE_BYTES,
    minimum: 64 * 1_024,
    maximum: MAXIMUM_HARD_FILE_BYTES,
  });
}

export function verificationDocumentMaximumFiles(
  env: Environment = process.env,
): number {
  return integerSetting({
    env,
    name: "VERIFICATION_DOCUMENT_MAX_FILES",
    fallback: DEFAULT_MAXIMUM_FILES,
    minimum: 1,
    maximum: 10,
  });
}

function requiredSetting(
  env: Environment,
  name: string,
  code: string,
  message: string,
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new HttpError(503, code, message);
  }
  return value;
}

function secureEndpoint(
  raw: string,
  code: string,
  message: string,
): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(raw);
  } catch {
    throw new HttpError(503, code, message);
  }
  if (
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new HttpError(503, code, message);
  }
  return endpoint;
}

export function readPrivateStorageConfig(
  env: Environment = process.env,
): S3PrivateStorageConfig {
  const configurationMessage =
    "Private verification-document storage is unavailable. Configure the S3-compatible storage credentials before uploading evidence.";
  const endpoint = secureEndpoint(
    requiredSetting(
      env,
      "VERIFICATION_DOCUMENT_S3_ENDPOINT",
      "VERIFICATION_DOCUMENT_STORAGE_NOT_CONFIGURED",
      configurationMessage,
    ),
    "VERIFICATION_DOCUMENT_STORAGE_CONFIGURATION_INVALID",
    configurationMessage,
  );
  if (!/^[A-Za-z0-9._~/-]*$/.test(endpoint.pathname)) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_STORAGE_CONFIGURATION_INVALID",
      configurationMessage,
    );
  }
  const bucket = requiredSetting(
    env,
    "VERIFICATION_DOCUMENT_S3_BUCKET",
    "VERIFICATION_DOCUMENT_STORAGE_NOT_CONFIGURED",
    configurationMessage,
  );
  if (
    bucket.length < 3 ||
    bucket.length > 63 ||
    !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(bucket)
  ) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_STORAGE_CONFIGURATION_INVALID",
      configurationMessage,
    );
  }
  const objectPrefix =
    env.VERIFICATION_DOCUMENT_STORAGE_PREFIX?.trim() ||
    "verification-documents";
  if (
    objectPrefix.length > 100 ||
    !/^[a-z0-9][a-z0-9/-]*[a-z0-9]$/.test(objectPrefix)
  ) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_STORAGE_CONFIGURATION_INVALID",
      configurationMessage,
    );
  }
  return {
    endpoint: endpoint.toString(),
    bucket,
    region:
      env.VERIFICATION_DOCUMENT_S3_REGION?.trim() || "auto",
    accessKeyId: requiredSetting(
      env,
      "VERIFICATION_DOCUMENT_S3_ACCESS_KEY_ID",
      "VERIFICATION_DOCUMENT_STORAGE_NOT_CONFIGURED",
      configurationMessage,
    ),
    secretAccessKey: requiredSetting(
      env,
      "VERIFICATION_DOCUMENT_S3_SECRET_ACCESS_KEY",
      "VERIFICATION_DOCUMENT_STORAGE_NOT_CONFIGURED",
      configurationMessage,
    ),
    objectPrefix,
    timeoutMs: integerSetting({
      env,
      name: "VERIFICATION_DOCUMENT_STORAGE_TIMEOUT_MS",
      fallback: 10_000,
      minimum: 1_000,
      maximum: 30_000,
    }),
  };
}

export function readMalwareScannerConfig(
  env: Environment = process.env,
): MalwareScannerConfig {
  const configurationMessage =
    "Verification-document malware scanning is unavailable. Configure the private scanner before uploading evidence.";
  const endpoint = secureEndpoint(
    requiredSetting(
      env,
      "VERIFICATION_DOCUMENT_SCAN_URL",
      "VERIFICATION_DOCUMENT_SCANNER_NOT_CONFIGURED",
      configurationMessage,
    ),
    "VERIFICATION_DOCUMENT_SCANNER_CONFIGURATION_INVALID",
    configurationMessage,
  );
  return {
    endpoint: endpoint.toString(),
    bearerToken: requiredSetting(
      env,
      "VERIFICATION_DOCUMENT_SCAN_BEARER_TOKEN",
      "VERIFICATION_DOCUMENT_SCANNER_NOT_CONFIGURED",
      configurationMessage,
    ),
    providerName:
      env.VERIFICATION_DOCUMENT_SCAN_PROVIDER_NAME?.trim().slice(0, 80) ||
      "PRIVATE_HTTP_SCANNER",
    timeoutMs: integerSetting({
      env,
      name: "VERIFICATION_DOCUMENT_SCAN_TIMEOUT_MS",
      fallback: 15_000,
      minimum: 1_000,
      maximum: 30_000,
    }),
  };
}

function lowercaseExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

function hasPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  const candidate = bytes.subarray(0, prefix.length);
  return timingSafeEqual(candidate, Uint8Array.from(prefix));
}

function detectedMimeType(
  bytes: Uint8Array,
): ValidatedVerificationDocument["mimeType"] | null {
  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return "application/pdf";
  }
  if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }
  if (
    hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return "image/png";
  }
  return null;
}

const EXTENSIONS_BY_MIME: Record<
  ValidatedVerificationDocument["mimeType"],
  readonly string[]
> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
};

export async function validateVerificationDocument(
  file: VerificationUploadFile,
  maximumBytes = verificationDocumentMaximumBytes(),
): Promise<ValidatedVerificationDocument> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_CONFIGURATION_INVALID",
      "Verification document upload limits are not configured correctly.",
    );
  }
  if (!Number.isSafeInteger(file.size) || file.size <= 0) {
    throw new HttpError(
      422,
      "VERIFICATION_DOCUMENT_EMPTY",
      "Choose a non-empty PDF, JPEG, or PNG file.",
    );
  }
  if (file.size > maximumBytes) {
    throw new HttpError(
      413,
      "VERIFICATION_DOCUMENT_TOO_LARGE",
      `Verification documents must be ${Math.floor(maximumBytes / 1_024 / 1_024)} MB or smaller.`,
    );
  }

  const extension = lowercaseExtension(file.name);
  const declaredMime = file.type.trim().toLowerCase();
  if (
    !Object.hasOwn(EXTENSIONS_BY_MIME, declaredMime) ||
    !(EXTENSIONS_BY_MIME[
      declaredMime as ValidatedVerificationDocument["mimeType"]
    ] as readonly string[]).includes(extension)
  ) {
    throw new HttpError(
      415,
      "VERIFICATION_DOCUMENT_TYPE_NOT_ALLOWED",
      "Only PDF, JPEG, and PNG verification documents are accepted.",
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size || bytes.byteLength > maximumBytes) {
    throw new HttpError(
      413,
      "VERIFICATION_DOCUMENT_TOO_LARGE",
      "The verification document exceeds the configured size limit.",
    );
  }
  const detected = detectedMimeType(bytes);
  if (detected !== declaredMime) {
    throw new HttpError(
      415,
      "VERIFICATION_DOCUMENT_CONTENT_MISMATCH",
      "The file contents do not match the selected document format.",
    );
  }
  return {
    bytes,
    mimeType: detected,
    sizeBytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function createOpaqueVerificationObjectKey(
  objectPrefix: string,
): { documentId: string; objectKey: string } {
  const documentId = randomBytes(18).toString("hex");
  return {
    documentId,
    objectKey: `${objectPrefix}/${randomBytes(32).toString("hex")}`,
  };
}

function hmac(
  key: string | Uint8Array,
  value: string,
): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

function isoAmzDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[:-]|\.\d{3}/g, "");
}

function storageObjectUrl(
  configuration: S3PrivateStorageConfig,
  objectKey: string,
): URL {
  if (!/^[a-z0-9][a-z0-9/-]*$/.test(objectKey)) {
    throw new HttpError(
      500,
      "VERIFICATION_DOCUMENT_OBJECT_KEY_INVALID",
      "The private verification document reference is invalid.",
    );
  }
  const endpoint = new URL(configuration.endpoint);
  const basePath = endpoint.pathname.replace(/\/+$/, "");
  endpoint.pathname = `${basePath}/${configuration.bucket}/${objectKey}`;
  return endpoint;
}

export function buildSignedS3Request(input: {
  configuration: S3PrivateStorageConfig;
  method: "GET" | "PUT" | "DELETE";
  objectKey: string;
  payloadSha256?: string;
  now?: Date;
}): SignedS3Request {
  const url = storageObjectUrl(input.configuration, input.objectKey);
  const now = input.now ?? new Date();
  const amzDate = isoAmzDate(now);
  const dateStamp = amzDate.slice(0, 8);
  const payloadSha256 = input.payloadSha256 ?? EMPTY_SHA256;
  const canonicalHeaders =
    `host:${url.host}\n` +
    `x-amz-content-sha256:${payloadSha256}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    input.method,
    url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadSha256,
  ].join("\n");
  const credentialScope = [
    dateStamp,
    input.configuration.region,
    "s3",
    "aws4_request",
  ].join("/");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const dateKey = hmac(
    `AWS4${input.configuration.secretAccessKey}`,
    dateStamp,
  );
  const regionKey = hmac(dateKey, input.configuration.region);
  const serviceKey = hmac(regionKey, "s3");
  const signingKey = hmac(serviceKey, "aws4_request");
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");
  const headers = new Headers({
    authorization:
      `AWS4-HMAC-SHA256 Credential=${input.configuration.accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    "x-amz-content-sha256": payloadSha256,
    "x-amz-date": amzDate,
  });
  return { url, headers };
}

async function privateStorageFetch(input: {
  configuration: S3PrivateStorageConfig;
  fetcher: FetchImplementation;
  method: "GET" | "PUT" | "DELETE";
  objectKey: string;
  body?: Uint8Array;
  mimeType?: string;
}): Promise<Response> {
  const payloadSha256 = input.body
    ? createHash("sha256").update(input.body).digest("hex")
    : EMPTY_SHA256;
  const signed = buildSignedS3Request({
    configuration: input.configuration,
    method: input.method,
    objectKey: input.objectKey,
    payloadSha256,
  });
  if (input.mimeType) {
    signed.headers.set("content-type", input.mimeType);
  }
  const abort = new AbortController();
  const timeout = setTimeout(
    () => abort.abort(),
    input.configuration.timeoutMs,
  );
  try {
    return await input.fetcher(signed.url, {
      method: input.method,
      headers: signed.headers,
      body: input.body ? Buffer.from(input.body) : undefined,
      redirect: "error",
      signal: abort.signal,
    });
  } catch {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_STORAGE_UNAVAILABLE",
      "Private verification-document storage is temporarily unavailable.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

export class S3PrivateVerificationDocumentStorage {
  constructor(
    private readonly configuration = readPrivateStorageConfig(),
    private readonly fetcher: FetchImplementation = fetch,
  ) {}

  async put(input: {
    objectKey: string;
    bytes: Uint8Array;
    mimeType: string;
  }): Promise<void> {
    const response = await privateStorageFetch({
      configuration: this.configuration,
      fetcher: this.fetcher,
      method: "PUT",
      objectKey: input.objectKey,
      body: input.bytes,
      mimeType: input.mimeType,
    });
    if (!response.ok) {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_STORAGE_UNAVAILABLE",
        "The private verification document could not be stored.",
      );
    }
  }

  async get(objectKey: string): Promise<Response> {
    const response = await privateStorageFetch({
      configuration: this.configuration,
      fetcher: this.fetcher,
      method: "GET",
      objectKey,
    });
    if (response.status === 404) {
      throw new HttpError(
        404,
        "VERIFICATION_DOCUMENT_CONTENT_NOT_FOUND",
        "The private verification document is unavailable.",
      );
    }
    if (!response.ok || !response.body) {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_STORAGE_UNAVAILABLE",
        "The private verification document could not be retrieved.",
      );
    }
    return response;
  }

  async delete(objectKey: string): Promise<void> {
    const response = await privateStorageFetch({
      configuration: this.configuration,
      fetcher: this.fetcher,
      method: "DELETE",
      objectKey,
    });
    if (!response.ok && response.status !== 404) {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_STORAGE_UNAVAILABLE",
        "The private verification document could not be deleted.",
      );
    }
  }
}

export class HttpVerificationDocumentMalwareScanner {
  constructor(
    private readonly configuration = readMalwareScannerConfig(),
    private readonly fetcher: FetchImplementation = fetch,
  ) {}

  async scan(
    document: ValidatedVerificationDocument,
  ): Promise<MalwareScanResult> {
    const abort = new AbortController();
    const timeout = setTimeout(
      () => abort.abort(),
      this.configuration.timeoutMs,
    );
    let response: Response;
    try {
      response = await this.fetcher(this.configuration.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.configuration.bearerToken}`,
          "content-type": "application/octet-stream",
          "x-content-sha256": document.sha256,
          "x-document-content-type": document.mimeType,
        },
        body: Buffer.from(document.bytes),
        redirect: "error",
        signal: abort.signal,
      });
    } catch {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_SCAN_UNAVAILABLE",
        "The verification document could not be scanned. No file was stored; try again later.",
      );
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_SCAN_UNAVAILABLE",
        "The verification document could not be scanned. No file was stored; try again later.",
      );
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_SCAN_INVALID_RESPONSE",
        "The verification document scanner returned an invalid result. No file was stored.",
      );
    }
    if (!result || typeof result !== "object") {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_SCAN_INVALID_RESPONSE",
        "The verification document scanner returned an invalid result. No file was stored.",
      );
    }
    const status = (result as Record<string, unknown>).status;
    if (status !== "CLEAN" && status !== "INFECTED") {
      throw new HttpError(
        503,
        "VERIFICATION_DOCUMENT_SCAN_INVALID_RESPONSE",
        "The verification document scanner returned an invalid result. No file was stored.",
      );
    }
    const reference = (result as Record<string, unknown>).reference;
    return {
      status,
      providerName: this.configuration.providerName,
      referenceHash:
        typeof reference === "string" && reference
          ? createHash("sha256").update(reference).digest("hex")
          : null,
    };
  }
}
