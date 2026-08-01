import {
  assertVerifiedEmail,
  requireCompanySession,
} from "@/lib/auth";
import { uploadBusinessVerificationDocument } from "@/lib/business/verification-document-service";
import {
  type VerificationUploadFile,
  verificationDocumentMaximumBytes,
} from "@/lib/business/verification-documents";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
  jsonSuccess,
} from "@/lib/http";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isUploadFile(value: FormDataEntryValue | null): value is File {
  return (
    value !== null &&
    typeof value !== "string" &&
    typeof value.name === "string" &&
    typeof value.type === "string" &&
    typeof value.size === "number" &&
    typeof value.arrayBuffer === "function"
  );
}

function assertMultipartEnvelope(request: Request): void {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("multipart/form-data;")
  ) {
    throw new HttpError(
      415,
      "VERIFICATION_DOCUMENT_MULTIPART_REQUIRED",
      "Send the verification document as multipart form data.",
    );
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
    throw new HttpError(
      411,
      "VERIFICATION_DOCUMENT_LENGTH_REQUIRED",
      "A bounded content length is required for verification document uploads.",
    );
  }
  if (
    contentLength >
    verificationDocumentMaximumBytes() + 256 * 1_024
  ) {
    throw new HttpError(
      413,
      "VERIFICATION_DOCUMENT_TOO_LARGE",
      "The verification document exceeds the configured size limit.",
    );
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    assertVerifiedEmail(session);
    assertRateLimit(`verification-document-upload:${session.id}`, {
      limit: 15,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "verification-document-upload",
      `${session.companyId}:${session.id}`,
      { limit: 15, windowMs: 60 * 60 * 1_000 },
    );
    assertMultipartEnvelope(request);

    const form = await request.formData();
    if (
      form.getAll("file").length !== 1 ||
      form.getAll("documentType").length !== 1 ||
      [...form.keys()].some(
        (key) => key !== "file" && key !== "documentType",
      )
    ) {
      throw new HttpError(
        422,
        "VERIFICATION_DOCUMENT_FORM_INVALID",
        "Provide one document and one supported document category.",
      );
    }
    const file = form.get("file");
    const documentType = form.get("documentType");
    if (!isUploadFile(file) || typeof documentType !== "string") {
      throw new HttpError(
        422,
        "VERIFICATION_DOCUMENT_FORM_INVALID",
        "Provide one document and one supported document category.",
      );
    }

    await dbConnect();
    return jsonSuccess(
      await uploadBusinessVerificationDocument({
        companyId: session.companyId,
        documentType,
        file: file as VerificationUploadFile,
        actor: {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        },
      }),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
