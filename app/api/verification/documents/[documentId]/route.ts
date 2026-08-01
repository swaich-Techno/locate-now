import {
  assertVerifiedEmail,
  requireCompanySession,
} from "@/lib/auth";
import { deleteBusinessVerificationDocument } from "@/lib/business/verification-document-service";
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

export async function DELETE(
  request: Request,
  context: { params: Promise<{ documentId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireCompanySession(request, [
      "COMPANY_ADMIN",
    ]);
    assertVerifiedEmail(session);
    assertRateLimit(`verification-document-delete:${session.id}`, {
      limit: 30,
      windowMs: 60 * 60 * 1_000,
    });
    const { documentId } = await context.params;
    assertDocumentId(documentId);
    await dbConnect();
    return jsonSuccess(
      await deleteBusinessVerificationDocument({
        companyId: session.companyId,
        documentId,
        actor: {
          id: session.id,
          email: session.email,
          role: session.role,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        },
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
