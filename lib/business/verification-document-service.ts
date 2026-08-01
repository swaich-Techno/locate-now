import { Types } from "mongoose";
import {
  AuditLog,
} from "../../models/core";
import {
  BusinessVerification,
  type VerificationDocumentRecord,
} from "../../models/business-verification";
import { HttpError } from "../http";
import {
  createOpaqueVerificationObjectKey,
  HttpVerificationDocumentMalwareScanner,
  readPrivateStorageConfig,
  S3PrivateVerificationDocumentStorage,
  validateVerificationDocument,
  VERIFICATION_DOCUMENT_TYPES,
  type MalwareScanResult,
  type ValidatedVerificationDocument,
  type VerificationDocumentType,
  type VerificationUploadFile,
  verificationDocumentMaximumBytes,
  verificationDocumentMaximumFiles,
} from "./verification-documents";
import {
  getCompanyVerificationView,
  type CompanyVerificationView,
  type VerificationActor,
} from "./service";

interface PrivateDocumentStorage {
  put(input: {
    objectKey: string;
    bytes: Uint8Array;
    mimeType: string;
  }): Promise<void>;
  get(objectKey: string): Promise<Response>;
  delete(objectKey: string): Promise<void>;
}

interface PrivateDocumentScanner {
  scan(
    document: ValidatedVerificationDocument,
  ): Promise<MalwareScanResult>;
}

export interface VerificationDocumentDependencies {
  storage?: PrivateDocumentStorage;
  scanner?: PrivateDocumentScanner;
  objectPrefix?: string;
  maximumBytes?: number;
  maximumFiles?: number;
}

interface ResolvedVerificationDocumentDependencies {
  storage: PrivateDocumentStorage;
  scanner: PrivateDocumentScanner;
  objectPrefix: string;
  maximumBytes: number;
  maximumFiles: number;
}

function assertDocumentType(
  value: string,
): asserts value is VerificationDocumentType {
  if (
    !(VERIFICATION_DOCUMENT_TYPES as readonly string[]).includes(value)
  ) {
    throw new HttpError(
      422,
      "VERIFICATION_DOCUMENT_CATEGORY_INVALID",
      "Choose a supported verification document category.",
    );
  }
}

async function documentAudit(input: {
  companyId: Types.ObjectId;
  verificationId: string;
  actor: VerificationActor;
  action: string;
  documentId: string;
  documentType: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await AuditLog.create({
    companyId: input.companyId,
    actorId: input.actor.id,
    actorEmail: input.actor.email,
    actorRole: input.actor.role,
    action: input.action,
    entityType: "BusinessVerification",
    entityId: input.verificationId,
    ipAddress: input.actor.ipAddress ?? null,
    userAgent: input.actor.userAgent ?? null,
    metadata: {
      documentId: input.documentId,
      documentType: input.documentType,
      ...(input.metadata ?? {}),
    },
  });
}

function configuredDependencies(
  dependencies: VerificationDocumentDependencies,
): ResolvedVerificationDocumentDependencies {
  const storageConfiguration = dependencies.storage
    ? null
    : readPrivateStorageConfig();
  return {
    storage:
      dependencies.storage ??
      new S3PrivateVerificationDocumentStorage(
        storageConfiguration ?? undefined,
      ),
    scanner:
      dependencies.scanner ??
      new HttpVerificationDocumentMalwareScanner(),
    objectPrefix:
      dependencies.objectPrefix ??
      storageConfiguration?.objectPrefix ??
      "verification-documents",
    maximumBytes:
      dependencies.maximumBytes ?? verificationDocumentMaximumBytes(),
    maximumFiles:
      dependencies.maximumFiles ?? verificationDocumentMaximumFiles(),
  };
}

export async function uploadBusinessVerificationDocument(input: {
  companyId: string;
  documentType: string;
  file: VerificationUploadFile;
  actor: VerificationActor;
  dependencies?: VerificationDocumentDependencies;
}): Promise<CompanyVerificationView> {
  assertDocumentType(input.documentType);
  const dependencies = configuredDependencies(input.dependencies ?? {});
  const verification = await BusinessVerification.findOne({
    companyId: input.companyId,
  })
    .select("companyId verificationStatus verificationDocuments.documentId")
    .lean();
  if (!verification) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  if (verification.verificationStatus !== "DRAFT") {
    throw new HttpError(
      409,
      "VERIFICATION_DOCUMENTS_LOCKED",
      "Supporting documents can be replaced only before submission or while more information is requested.",
    );
  }
  if (
    verification.verificationDocuments.length >=
    dependencies.maximumFiles
  ) {
    throw new HttpError(
      409,
      "VERIFICATION_DOCUMENT_LIMIT_REACHED",
      `Remove an existing document before adding another. Up to ${dependencies.maximumFiles} documents are allowed.`,
    );
  }

  const document = await validateVerificationDocument(
    input.file,
    dependencies.maximumBytes,
  );
  const scan = await dependencies.scanner.scan(document);
  const { objectKey, documentId } =
    createOpaqueVerificationObjectKey(
      dependencies.objectPrefix,
    );
  if (scan.status !== "CLEAN") {
    await documentAudit({
      companyId: verification.companyId,
      verificationId: verification._id.toString(),
      actor: input.actor,
      action: "BUSINESS_VERIFICATION_DOCUMENT_REJECTED",
      documentId,
      documentType: input.documentType,
      metadata: { scanStatus: "INFECTED" },
    });
    throw new HttpError(
      422,
      "VERIFICATION_DOCUMENT_MALWARE_DETECTED",
      "The document did not pass the security scan. No file was stored.",
    );
  }

  await dependencies.storage.put({
    objectKey,
    bytes: document.bytes,
    mimeType: document.mimeType,
  });
  const uploadedAt = new Date();
  const record: VerificationDocumentRecord = {
    documentId,
    objectKey,
    encryptedMetadata: null,
    documentType: input.documentType,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    scanStatus: "CLEAN",
    scanProvider: scan.providerName,
    scanReferenceHash: scan.referenceHash,
    scannedAt: uploadedAt,
    uploadedAt,
  };

  const updated = await BusinessVerification.findOneAndUpdate(
    {
      _id: verification._id,
      companyId: input.companyId,
      verificationStatus: "DRAFT",
      $expr: {
        $lt: [
          { $size: { $ifNull: ["$verificationDocuments", []] } },
          dependencies.maximumFiles,
        ],
      },
    },
    { $push: { verificationDocuments: record } },
    { new: true },
  );
  if (!updated) {
    await dependencies.storage.delete(objectKey);
    throw new HttpError(
      409,
      "VERIFICATION_DOCUMENT_UPLOAD_CONFLICT",
      "Verification details changed while the document was uploading. Review the current status and try again.",
    );
  }

  try {
    await documentAudit({
      companyId: updated.companyId,
      verificationId: updated._id.toString(),
      actor: input.actor,
      action: "BUSINESS_VERIFICATION_DOCUMENT_UPLOADED",
      documentId,
      documentType: input.documentType,
      metadata: {
        mimeType: document.mimeType,
        sizeBytes: document.sizeBytes,
        scanStatus: "CLEAN",
        scanProvider: scan.providerName,
      },
    });
  } catch {
    await BusinessVerification.updateOne(
      { _id: updated._id },
      { $pull: { verificationDocuments: { documentId } } },
    );
    await dependencies.storage.delete(objectKey);
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_AUDIT_UNAVAILABLE",
      "The document could not be attached safely. No file was retained.",
    );
  }
  return getCompanyVerificationView(input.companyId);
}

export async function deleteBusinessVerificationDocument(input: {
  companyId: string;
  documentId: string;
  actor: VerificationActor;
  dependencies?: Pick<VerificationDocumentDependencies, "storage">;
}): Promise<CompanyVerificationView> {
  const storage =
    input.dependencies?.storage ??
    new S3PrivateVerificationDocumentStorage();
  let verification = await BusinessVerification.findOne({
    companyId: input.companyId,
  }).select(
    "+verificationDocuments.objectKey companyId verificationStatus verificationDocuments",
  );
  if (!verification) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  let document = verification.verificationDocuments.find(
    (candidate) => candidate.documentId === input.documentId,
  );
  if (!document?.objectKey) {
    throw new HttpError(
      404,
      "VERIFICATION_DOCUMENT_NOT_FOUND",
      "The verification document was not found.",
    );
  }
  const deletionAlreadyReserved = document.scanStatus === "DELETING";
  if (
    verification.verificationStatus !== "DRAFT" &&
    !deletionAlreadyReserved
  ) {
    throw new HttpError(
      409,
      "VERIFICATION_DOCUMENTS_LOCKED",
      "Supporting documents can be removed only before submission or while more information is requested.",
    );
  }
  const previousScanStatus = document.scanStatus ?? "CLEAN";
  if (!deletionAlreadyReserved) {
    const reserved = await BusinessVerification.findOneAndUpdate(
      {
        _id: verification._id,
        companyId: input.companyId,
        verificationStatus: "DRAFT",
        verificationDocuments: {
          $elemMatch: {
            documentId: input.documentId,
            scanStatus: { $ne: "DELETING" },
          },
        },
      },
      {
        $set: {
          "verificationDocuments.$.scanStatus": "DELETING",
        },
      },
      { new: true },
    ).select(
      "+verificationDocuments.objectKey companyId verificationStatus verificationDocuments",
    );
    if (!reserved) {
      const current = await BusinessVerification.findById(
        verification._id,
      ).select(
        "+verificationDocuments.objectKey companyId verificationStatus verificationDocuments",
      );
      const currentDocument = current?.verificationDocuments.find(
        (candidate) => candidate.documentId === input.documentId,
      );
      if (!currentDocument) {
        throw new HttpError(
          404,
          "VERIFICATION_DOCUMENT_NOT_FOUND",
          "The verification document was already removed.",
        );
      }
      if (currentDocument.scanStatus !== "DELETING") {
        throw new HttpError(
          409,
          "VERIFICATION_DOCUMENT_DELETE_CONFLICT",
          "Verification details changed while the document was being removed. Refresh the page before continuing.",
        );
      }
      verification = current!;
      document = currentDocument;
    } else {
      verification = reserved;
      document = reserved.verificationDocuments.find(
        (candidate) => candidate.documentId === input.documentId,
      )!;
    }
  }

  try {
    await storage.delete(document.objectKey);
  } catch (error) {
    if (!deletionAlreadyReserved) {
      await BusinessVerification.updateOne(
        {
          _id: verification._id,
          companyId: input.companyId,
          verificationStatus: "DRAFT",
          verificationDocuments: {
            $elemMatch: {
              documentId: input.documentId,
              scanStatus: "DELETING",
            },
          },
        },
        {
          $set: {
            "verificationDocuments.$.scanStatus": previousScanStatus,
          },
        },
      );
    }
    throw error;
  }
  const result = await BusinessVerification.updateOne(
    {
      _id: verification._id,
      companyId: input.companyId,
      verificationDocuments: {
        $elemMatch: {
          documentId: input.documentId,
          scanStatus: "DELETING",
        },
      },
    },
    {
      $pull: {
        verificationDocuments: { documentId: input.documentId },
      },
    },
  );
  if (result.modifiedCount !== 1) {
    throw new HttpError(
      409,
      "VERIFICATION_DOCUMENT_DELETE_CONFLICT",
      "Verification details changed while the document was being removed. Refresh the page before continuing.",
    );
  }
  await documentAudit({
    companyId: verification.companyId,
    verificationId: verification._id.toString(),
    actor: input.actor,
    action: "BUSINESS_VERIFICATION_DOCUMENT_DELETED",
    documentId: input.documentId,
    documentType: document.documentType,
    metadata: { deletedBeforeSubmission: true },
  });
  return getCompanyVerificationView(input.companyId);
}

function downloadExtension(mimeType: string | null | undefined): string {
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/png") return "png";
  return "bin";
}

export async function streamBusinessVerificationDocument(input: {
  verificationId: string;
  documentId: string;
  actor: VerificationActor;
  dependencies?: Pick<VerificationDocumentDependencies, "storage">;
}): Promise<{
  body: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength: string | null;
  filename: string;
}> {
  if (!Types.ObjectId.isValid(input.verificationId)) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  const verification = await BusinessVerification.findById(
    input.verificationId,
  ).select(
    "+verificationDocuments.objectKey companyId verificationDocuments",
  );
  if (!verification) {
    throw new HttpError(
      404,
      "BUSINESS_VERIFICATION_NOT_FOUND",
      "Business verification was not found.",
    );
  }
  const document = verification.verificationDocuments.find(
    (candidate) => candidate.documentId === input.documentId,
  );
  if (
    !document?.objectKey ||
    document.scanStatus !== "CLEAN" ||
    !document.mimeType
  ) {
    throw new HttpError(
      404,
      "VERIFICATION_DOCUMENT_NOT_FOUND",
      "A clean verification document was not found.",
    );
  }
  const storage =
    input.dependencies?.storage ??
    new S3PrivateVerificationDocumentStorage();
  const response = await storage.get(document.objectKey);
  if (!response.body) {
    throw new HttpError(
      503,
      "VERIFICATION_DOCUMENT_STORAGE_UNAVAILABLE",
      "The private verification document could not be retrieved.",
    );
  }
  await documentAudit({
    companyId: verification.companyId,
    verificationId: verification._id.toString(),
    actor: input.actor,
    action: "BUSINESS_VERIFICATION_DOCUMENT_DOWNLOADED",
    documentId: input.documentId,
    documentType: document.documentType,
    metadata: { administratorAccess: true },
  });
  return {
    body: response.body,
    contentType: document.mimeType,
    contentLength: response.headers.get("content-length"),
    filename: `verification-document-${input.documentId}.${downloadExtension(
      document.mimeType,
    )}`,
  };
}
