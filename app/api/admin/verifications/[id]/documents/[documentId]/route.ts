import { requireSession } from "@/lib/auth";
import { streamBusinessVerificationDocument } from "@/lib/business/verification-document-service";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  getClientIp,
  getUserAgent,
  handleRouteError,
  HttpError,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function assertDocumentId(documentId: string): void {
  if (!/^[a-f0-9]{36}$/.test(documentId)) {
    throw new HttpError(
      404,
      "VERIFICATION_DOCUMENT_NOT_FOUND",
      "The verification document was not found.",
    );
  }
}

export async function GET(
  request: Request,
  context: {
    params: Promise<{ id: string; documentId: string }>;
  },
) {
  try {
    const session = await requireSession(request, ["SUPER_ADMIN"]);
    assertRateLimit(`admin-verification-document:${session.id}`, {
      limit: 120,
      windowMs: 60 * 60 * 1_000,
    });
    const { id, documentId } = await context.params;
    assertDocumentId(documentId);
    await dbConnect();
    const download = await streamBusinessVerificationDocument({
      verificationId: id,
      documentId,
      actor: {
        id: session.id,
        email: session.email,
        role: session.role,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      },
    });
    const headers = new Headers({
      "cache-control": "private, no-store, max-age=0",
      "content-disposition": `attachment; filename="${download.filename}"`,
      "content-security-policy": "default-src 'none'; sandbox",
      "content-type": download.contentType,
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
    });
    if (
      download.contentLength &&
      /^\d{1,8}$/.test(download.contentLength)
    ) {
      headers.set("content-length", download.contentLength);
    }
    return new Response(download.body, { status: 200, headers });
  } catch (error) {
    return handleRouteError(error);
  }
}
