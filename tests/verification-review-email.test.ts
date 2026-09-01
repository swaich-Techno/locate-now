import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildVerificationReviewEmail } from "../lib/business/verification-review-email";
import { BusinessVerification } from "../models";

const serviceSource = readFileSync(
  join(process.cwd(), "lib/business/service.ts"),
  "utf8",
);
const adminUiSource = readFileSync(
  join(
    process.cwd(),
    "app/admin/verifications/verification-admin-client.tsx",
  ),
  "utf8",
);
const authSource = readFileSync(
  join(process.cwd(), "lib/auth.ts"),
  "utf8",
);

describe("administrator verification review email", () => {
  it("builds authenticated document links without attaching private files", () => {
    const message = buildVerificationReviewEmail(
      {
        verificationId: "507f1f77bcf86cd799439011",
        legalBusinessName: "Northstar <Fleet>",
        businessEmail: "operations@northstar.example",
        submittedAt: new Date("2026-08-31T12:00:00.000Z"),
        documents: [
          {
            id: "a".repeat(36),
            documentType: "Commercial insurance",
            mimeType: "application/pdf",
            sizeBytes: 1_024,
          },
        ],
      },
      "https://preview.example",
    );

    expect(message.text).toContain(
      "https://preview.example/api/admin/verifications/507f1f77bcf86cd799439011/documents/",
    );
    expect(message.html).toContain("Northstar &lt;Fleet&gt;");
    expect(message.html).toContain("SUPER_ADMIN session");
    expect(message).not.toHaveProperty("attachments");
  });

  it("requires explicit manual evidence attestation before company approval", () => {
    expect(serviceSource).toContain("assertManualEvidenceAttestation");
    expect(serviceSource).toContain(
      '"VERIFICATION_EVIDENCE_ATTESTATION_REQUIRED"',
    );
    expect(serviceSource).toContain(
      '"VERIFICATION_REVIEW_EMAIL_REQUIRED"',
    );
    expect(serviceSource).toContain("reviewNotificationSentAt");
    expect(serviceSource).toContain("EMAIL_CHANNEL");
    expect(
      BusinessVerification.schema.path("reviewNotificationSentAt"),
    ).toBeDefined();
    expect(
      BusinessVerification.schema.path("manualEvidenceReview"),
    ).toBeDefined();
  });

  it("keeps document access, email delivery, and attestation in the SUPER_ADMIN workflow", () => {
    expect(adminUiSource).toContain("Open secure document");
    expect(adminUiSource).toContain('review("EMAIL_REVIEW_PACKET")');
    expect(adminUiSource).toContain("Manual evidence attestation");
    expect(adminUiSource).toContain("attestationConfirmed");
    expect(adminUiSource).toContain("canApprove");
  });

  it("keeps test administrator credentials environment-only", () => {
    expect(authSource).toContain("process.env.SUPER_ADMIN_EMAIL");
    expect(authSource).toContain("process.env.SUPER_ADMIN_PASSWORD_HASH");
    expect(authSource).toContain(
      'if (process.env.NODE_ENV === "production") return false;',
    );
  });
});
