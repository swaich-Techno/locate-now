import { resolveAppOrigin } from "../app-origin";

export type VerificationReviewEmailDelivery = "SENT" | "NOT_CONFIGURED";

export interface VerificationReviewEmailDocument {
  id?: string;
  documentType: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface VerificationReviewEmailInput {
  verificationId: string;
  legalBusinessName: string;
  businessEmail: string;
  submittedAt: Date;
  documents: VerificationReviewEmailDocument[];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function secureDocumentUrl(
  appOrigin: string,
  verificationId: string,
  documentId: string,
): string {
  return new URL(
    `/api/admin/verifications/${encodeURIComponent(verificationId)}/documents/${encodeURIComponent(documentId)}`,
    appOrigin,
  ).toString();
}

export function buildVerificationReviewEmail(
  input: VerificationReviewEmailInput,
  appOrigin: string,
) {
  const reviewUrl = new URL("/admin/verifications", appOrigin).toString();
  const linkedDocuments = input.documents.filter(
    (document): document is VerificationReviewEmailDocument & { id: string } =>
      Boolean(document.id),
  );
  const documentLines = linkedDocuments.map(
    (document, index) =>
      `${index + 1}. ${singleLine(document.documentType)}: ${secureDocumentUrl(appOrigin, input.verificationId, document.id)}`,
  );
  const documentItems = linkedDocuments
    .map((document) => {
      const href = secureDocumentUrl(
        appOrigin,
        input.verificationId,
        document.id,
      );
      return `<li style="margin:0 0 10px"><strong>${escapeHtml(document.documentType)}</strong><br><a href="${escapeHtml(href)}">Open secure document</a></li>`;
    })
    .join("");

  const companyName = singleLine(input.legalBusinessName);
  return {
    subject: `Company verification ready: ${companyName}`,
    text: [
      "A company verification is ready for administrator review.",
      "",
      `Company: ${companyName}`,
      `Business email: ${singleLine(input.businessEmail)}`,
      `Submitted: ${input.submittedAt.toISOString()}`,
      "",
      documentLines.length
        ? "Secure documents (SUPER_ADMIN login required):"
        : "No secure document links are available.",
      ...documentLines,
      "",
      `Open verification queue: ${reviewUrl}`,
      "Approve the company only after reviewing its submitted evidence.",
    ].join("\n"),
    html: [
      '<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#102a2a;line-height:1.6">',
      '<p style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e">Locate Now verification review</p>',
      `<h1 style="font-size:25px;line-height:1.25">${escapeHtml(companyName)}</h1>`,
      `<p><strong>Business email:</strong> ${escapeHtml(input.businessEmail)}<br><strong>Submitted:</strong> ${escapeHtml(input.submittedAt.toISOString())}</p>`,
      documentItems
        ? `<p>These links require an authenticated SUPER_ADMIN session:</p><ol>${documentItems}</ol>`
        : "<p>No secure document links are available.</p>",
      `<p><a href="${escapeHtml(reviewUrl)}" style="display:inline-block;padding:12px 18px;background:#0f766e;color:#fff;text-decoration:none;border-radius:8px;font-weight:700">Open verification queue</a></p>`,
      '<p style="color:#58706f">Approve the company only after reviewing its submitted evidence. Documents are not attached to email and remain protected by administrator authentication.</p>',
      "</div>",
    ].join(""),
  };
}

export async function sendVerificationReviewEmail(
  input: VerificationReviewEmailInput,
): Promise<VerificationReviewEmailDelivery> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const rawRecipients =
    process.env.VERIFICATION_REVIEW_EMAIL_TO?.trim() ||
    process.env.SUPER_ADMIN_EMAIL?.trim();
  const from =
    process.env.VERIFICATION_REVIEW_EMAIL_FROM?.trim() ||
    process.env.EMAIL_VERIFICATION_EMAIL_FROM?.trim() ||
    process.env.PASSWORD_RESET_EMAIL_FROM?.trim() ||
    process.env.BILLING_EMAIL_FROM?.trim();
  if (!apiKey || !rawRecipients || !from) return "NOT_CONFIGURED";
  if (/[\r\n]/.test(rawRecipients) || /[\r\n]/.test(from)) {
    return "NOT_CONFIGURED";
  }
  const recipients = rawRecipients
    .split(",")
    .map((recipient) => recipient.trim().toLowerCase())
    .filter(Boolean);
  if (recipients.length === 0 || recipients.length > 5) {
    return "NOT_CONFIGURED";
  }

  const message = buildVerificationReviewEmail(input, resolveAppOrigin());
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `verification-review-${input.verificationId}-${input.submittedAt.getTime()}`,
    },
    body: JSON.stringify({
      from,
      to: recipients,
      ...message,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(
      `Verification review email delivery failed (${response.status}).`,
    );
  }
  return "SENT";
}
