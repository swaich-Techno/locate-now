"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CircleCheck,
  Clock3,
  FileLock2,
  LoaderCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  useMemo,
  useState,
  type FormEvent,
} from "react";
import type { CompanyVerificationView } from "@/lib/business/service";
import { BUSINESS_TYPE_LABELS } from "@/lib/business/types";
import {
  VERIFICATION_DOCUMENT_TYPE_LABELS,
  VERIFICATION_DOCUMENT_TYPES,
  type VerificationDocumentType,
} from "@/lib/business/verification-documents";

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { message?: string };
};

type DraftState = {
  website: string;
  publicBusinessProfile: string;
  stateBusinessRegistrationNumber: string;
  stateBusinessRegistrationState: string;
  repairFacilityLicenseNumber: string;
  towingLicenseNumber: string;
  taxRegistrationType: string;
  taxRegistrationLastFour: string;
  applicantResponse: string;
};

const INSTALLATION_RECOVERY_KEY =
  "locate-now-installation-recovery";

function statusLabel(status: string): string {
  return status.replaceAll("_", " ").toLowerCase().replace(
    /(^|\s)\S/g,
    (value) => value.toUpperCase(),
  );
}

function screenSizeBucket() {
  const longest = Math.max(window.screen.width, window.screen.height);
  if (!Number.isFinite(longest) || longest <= 0) return "UNKNOWN";
  if (longest < 700) return "SMALL";
  if (longest < 1_100) return "MEDIUM";
  if (longest < 1_700) return "LARGE";
  return "XLARGE";
}

function initialDraft(
  verification: CompanyVerificationView,
): DraftState {
  return {
    website: verification.website ?? "",
    publicBusinessProfile: verification.publicBusinessProfile ?? "",
    stateBusinessRegistrationNumber:
      verification.stateBusinessRegistrationNumber ?? "",
    stateBusinessRegistrationState:
      verification.stateBusinessRegistrationState ?? "",
    repairFacilityLicenseNumber:
      verification.repairFacilityLicenseNumber ?? "",
    towingLicenseNumber: verification.towingLicenseNumber ?? "",
    taxRegistrationType: verification.taxRegistrationType ?? "",
    taxRegistrationLastFour:
      verification.taxRegistrationLastFour ?? "",
    applicantResponse: verification.applicantResponse ?? "",
  };
}

function StatusIcon({ status }: { status: string }) {
  if (status === "VERIFIED") {
    return <BadgeCheck aria-hidden="true" size={25} />;
  }
  if (status === "REJECTED" || status === "SUSPENDED") {
    return <ShieldAlert aria-hidden="true" size={25} />;
  }
  if (status === "DRAFT") {
    return <AlertTriangle aria-hidden="true" size={25} />;
  }
  return <Clock3 aria-hidden="true" size={25} />;
}

export function VerificationClient({
  initialVerification,
  canManage,
}: {
  initialVerification: CompanyVerificationView;
  canManage: boolean;
}) {
  const [verification, setVerification] = useState(
    initialVerification,
  );
  const [draft, setDraft] = useState(() =>
    initialDraft(initialVerification),
  );
  const [appealReason, setAppealReason] = useState("");
  const [documentType, setDocumentType] =
    useState<VerificationDocumentType>("BUSINESS_REGISTRATION");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const registrationNumber = useMemo(
    () =>
      verification.usdotNumber
        ? `USDOT ${verification.usdotNumber}`
        : verification.stateBusinessRegistrationNumber ||
          "Not provided",
    [verification],
  );

  async function request<T>(
    url: string,
    init: RequestInit,
  ): Promise<T> {
    const response = await fetch(url, init);
    const payload = (await response.json()) as ApiEnvelope<T>;
    if (!response.ok || !payload.ok || !payload.data) {
      throw new Error(
        payload.error?.message ??
          "The verification request could not be completed.",
      );
    }
    return payload.data;
  }

  async function saveDraft(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy("save");
    setMessage(null);
    try {
      const next = await request<CompanyVerificationView>(
        "/api/verification",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(draft),
        },
      );
      setVerification(next);
      setMessage({
        tone: "success",
        text: "Verification details saved.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Verification details could not be saved.",
      });
    } finally {
      setBusy("");
    }
  }

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !documentFile) return;
    const form = event.currentTarget;
    setBusy("document-upload");
    setMessage(null);
    try {
      const body = new FormData();
      body.set("documentType", documentType);
      body.set("file", documentFile);
      const response = await fetch("/api/verification/documents", {
        method: "POST",
        body,
      });
      const payload =
        (await response.json()) as ApiEnvelope<CompanyVerificationView>;
      if (!response.ok || !payload.ok || !payload.data) {
        throw new Error(
          payload.error?.message ??
            "The supporting document could not be uploaded.",
        );
      }
      setVerification(payload.data);
      setDocumentFile(null);
      form.reset();
      setDocumentType("BUSINESS_REGISTRATION");
      setMessage({
        tone: "success",
        text: "The document passed its security scan and was attached privately.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The supporting document could not be uploaded.",
      });
    } finally {
      setBusy("");
    }
  }

  async function deleteDocument(documentId: string) {
    if (
      busy ||
      !window.confirm(
        "Remove this private document? This cannot be undone.",
      )
    ) {
      return;
    }
    setBusy(`document-delete:${documentId}`);
    setMessage(null);
    try {
      const next = await request<CompanyVerificationView>(
        `/api/verification/documents/${encodeURIComponent(documentId)}`,
        { method: "DELETE" },
      );
      setVerification(next);
      setMessage({
        tone: "success",
        text: "The private document was removed.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The supporting document could not be removed.",
      });
    } finally {
      setBusy("");
    }
  }

  async function submitVerification() {
    if (
      busy ||
      !window.confirm(
        "Submit these business details for review? You cannot edit them while review is in progress.",
      )
    ) {
      return;
    }
    setBusy("submit");
    setMessage(null);
    try {
      const next = await request<CompanyVerificationView>(
        "/api/verification/submit",
        { method: "POST" },
      );
      setVerification(next);
      setMessage({
        tone: "success",
        text: "Business verification submitted for review.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Verification could not be submitted.",
      });
    } finally {
      setBusy("");
    }
  }

  async function submitAppeal(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy("appeal");
    setMessage(null);
    try {
      const next = await request<CompanyVerificationView>(
        "/api/verification/appeal",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: appealReason }),
        },
      );
      setVerification(next);
      setAppealReason("");
      setMessage({
        tone: "success",
        text: "Your appeal was submitted for manual review.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The appeal could not be submitted.",
      });
    } finally {
      setBusy("");
    }
  }

  async function activateTrial() {
    if (busy) return;
    setBusy("trial");
    setMessage(null);
    try {
      const recoveryId =
        window.localStorage.getItem(INSTALLATION_RECOVERY_KEY) ||
        undefined;
      await request<Record<string, unknown>>("/api/trial/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          recoveryId,
          signals: {
            timezone:
              Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            locale: navigator.language || "en",
            screenSizeBucket: screenSizeBucket(),
          },
        }),
      });
      window.location.href = "/dashboard";
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The free trial could not be activated.",
      });
      setBusy("");
    }
  }

  const tone =
    verification.verificationStatus === "VERIFIED"
      ? "is-success"
      : verification.verificationStatus === "REJECTED" ||
          verification.verificationStatus === "SUSPENDED"
        ? "is-danger"
        : verification.verificationStatus === "DRAFT"
          ? "is-warning"
          : "is-review";

  return (
    <section className="workspace workspace-page verification-page">
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">BUSINESS ACCESS</p>
          <h1>Business verification</h1>
          <p>
            Locate Now verifies trucking, fleet, repair, roadside, towing,
            and recovery companies before operational access is enabled.
          </p>
        </div>
      </div>

      <section
        className={`verification-status-card ${tone}`}
        aria-labelledby="verification-status-title"
      >
        <span className="verification-status-icon">
          <StatusIcon status={verification.verificationStatus} />
        </span>
        <div>
          <p className="eyebrow">CURRENT STATUS</p>
          <h2 id="verification-status-title">
            {statusLabel(verification.verificationStatus)}
          </h2>
          <p>
            {verification.reviewMessage ??
              (verification.verificationStatus === "DRAFT"
                ? "Review the business evidence below, then submit it for approval."
                : "Locate Now is reviewing the submitted business evidence.")}
          </p>
        </div>
        <span className="verification-state-pill">
          <i aria-hidden="true" />
          {statusLabel(verification.verificationStatus)}
        </span>
      </section>

      {message && (
        <div
          className={`verification-message is-${message.tone}`}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.tone === "success" ? (
            <CircleCheck aria-hidden="true" size={18} />
          ) : (
            <AlertTriangle aria-hidden="true" size={18} />
          )}
          {message.text}
        </div>
      )}

      <div className="verification-grid">
        <article className="verification-card">
          <div className="verification-card-heading">
            <span>
              <Building2 aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">APPLICATION</p>
              <h2>Business identity</h2>
            </div>
          </div>
          <dl className="verification-definition-list">
            <div>
              <dt>Legal business</dt>
              <dd>{verification.legalBusinessName}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>
                {BUSINESS_TYPE_LABELS[verification.businessType]}
              </dd>
            </div>
            <div>
              <dt>Registration</dt>
              <dd className="verification-mono">
                {registrationNumber}
              </dd>
            </div>
            <div>
              <dt>Business phone</dt>
              <dd>{verification.businessPhone}</dd>
            </div>
            <div>
              <dt>Representative</dt>
              <dd>
                {verification.authorizedRepresentativeName},{" "}
                {verification.authorizedRepresentativeJobTitle}
              </dd>
            </div>
            <div>
              <dt>Registered address</dt>
              <dd>
                {verification.registeredBusinessAddress},{" "}
                {verification.city}, {verification.stateOrProvince}{" "}
                {verification.postalCode}
              </dd>
            </div>
          </dl>
        </article>

        <article className="verification-card">
          <div className="verification-card-heading">
            <span>
              <FileLock2 aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">PRIVATE EVIDENCE</p>
              <h2>Supporting documents</h2>
            </div>
          </div>
          <strong className="verification-document-count">
            {verification.documents.length}
          </strong>
          <p>
            {verification.documents.length === 1
              ? "private document is attached"
              : "private documents are attached"}
          </p>
          {verification.documents.length > 0 && (
            <ul className="verification-document-list">
              {verification.documents.map((document, index) => (
                <li
                  key={
                    document.id ??
                    `${document.documentType}-${document.uploadedAt}-${index}`
                  }
                >
                  <FileLock2 aria-hidden="true" size={16} />
                  <span>
                    <strong>
                      {VERIFICATION_DOCUMENT_TYPE_LABELS[
                        document.documentType as VerificationDocumentType
                      ] ?? document.documentType}
                    </strong>
                    <small>
                      Added{" "}
                      {new Date(
                        document.uploadedAt,
                      ).toLocaleDateString()}
                      {document.scanStatus
                        ? ` · ${statusLabel(document.scanStatus)}`
                        : " · Legacy file requires replacement"}
                    </small>
                  </span>
                  {verification.canEdit &&
                    canManage &&
                    document.id && (
                      <button
                        aria-label="Remove supporting document"
                        className="verification-document-delete"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          if (document.id) {
                            void deleteDocument(document.id);
                          }
                        }}
                        type="button"
                      >
                        {busy ===
                        `document-delete:${document.id}` ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="is-spinning"
                            size={15}
                          />
                        ) : (
                          <Trash2 aria-hidden="true" size={15} />
                        )}
                      </button>
                    )}
                </li>
              ))}
            </ul>
          )}
          {verification.canEdit && canManage && (
            <form
              className="verification-document-upload"
              onSubmit={uploadDocument}
            >
              <label>
                <span>Document category</span>
                <select
                  disabled={Boolean(busy)}
                  onChange={(event) =>
                    setDocumentType(
                      event.target.value as VerificationDocumentType,
                    )
                  }
                  value={documentType}
                >
                  {VERIFICATION_DOCUMENT_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {VERIFICATION_DOCUMENT_TYPE_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>PDF, JPEG, or PNG</span>
                <input
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  disabled={Boolean(busy)}
                  onChange={(event) =>
                    setDocumentFile(event.target.files?.[0] ?? null)
                  }
                  required
                  type="file"
                />
              </label>
              <button
                className="secondary-action compact"
                disabled={Boolean(busy) || !documentFile}
                type="submit"
              >
                {busy === "document-upload" ? (
                  <LoaderCircle
                    aria-hidden="true"
                    className="is-spinning"
                    size={16}
                  />
                ) : (
                  <UploadCloud aria-hidden="true" size={16} />
                )}
                Scan and attach
              </button>
            </form>
          )}
          <p className="verification-helper">
            Files stay private and are malware-scanned before storage.
            Original filenames, object keys, storage credentials, and scan
            tokens are never returned to this page. The default file limit
            is 5 MB.
          </p>
        </article>
      </div>

      {verification.canEdit && canManage && (
        <form
          className="verification-form-card"
          onSubmit={saveDraft}
        >
          <div className="verification-card-heading">
            <span>
              <RefreshCw aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">REVIEW DETAILS</p>
              <h2>Supporting business information</h2>
              <p>
                Add relevant public and licensing evidence. Required fields
                remain validated on the server.
              </p>
            </div>
          </div>
          <div className="verification-form-grid">
            <label>
              <span>Business website</span>
              <input
                inputMode="url"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    website: event.target.value,
                  }))
                }
                placeholder="https://company.example"
                type="url"
                value={draft.website}
              />
            </label>
            <label>
              <span>Public business profile</span>
              <input
                inputMode="url"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    publicBusinessProfile: event.target.value,
                  }))
                }
                placeholder="https://..."
                type="url"
                value={draft.publicBusinessProfile}
              />
            </label>
            <label>
              <span>Business-registration number</span>
              <input
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    stateBusinessRegistrationNumber:
                      event.target.value,
                  }))
                }
                value={draft.stateBusinessRegistrationNumber}
              />
            </label>
            <label>
              <span>Registration state or province</span>
              <input
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    stateBusinessRegistrationState:
                      event.target.value,
                  }))
                }
                value={draft.stateBusinessRegistrationState}
              />
            </label>
            <label>
              <span>Repair-facility license (optional)</span>
              <input
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    repairFacilityLicenseNumber:
                      event.target.value,
                  }))
                }
                value={draft.repairFacilityLicenseNumber}
              />
            </label>
            <label>
              <span>Towing license (optional)</span>
              <input
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    towingLicenseNumber: event.target.value,
                  }))
                }
                value={draft.towingLicenseNumber}
              />
            </label>
            <label>
              <span>Tax-registration type (optional)</span>
              <input
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    taxRegistrationType: event.target.value,
                  }))
                }
                placeholder="GST, EIN match, or equivalent"
                value={draft.taxRegistrationType}
              />
            </label>
            <label>
              <span>Tax-registration final four (optional)</span>
              <input
                autoComplete="off"
                inputMode="numeric"
                maxLength={4}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    taxRegistrationLastFour:
                      event.target.value.replace(/\D/g, ""),
                  }))
                }
                pattern="[0-9]{4}"
                value={draft.taxRegistrationLastFour}
              />
              <small>Never enter a complete EIN or tax identifier.</small>
            </label>
            <label className="is-wide">
              <span>Response for the reviewer (optional)</span>
              <textarea
                maxLength={2_000}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    applicantResponse: event.target.value,
                  }))
                }
                placeholder="Explain any registration differences or answer the reviewer’s request."
                rows={4}
                value={draft.applicantResponse}
              />
            </label>
          </div>
          <div className="verification-form-actions">
            <button
              className="secondary-action compact"
              disabled={Boolean(busy)}
              type="submit"
            >
              {busy === "save" ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="is-spinning"
                  size={17}
                />
              ) : (
                <RefreshCw aria-hidden="true" size={17} />
              )}
              Save details
            </button>
            <button
              className="primary-action compact"
              disabled={Boolean(busy)}
              onClick={() => void submitVerification()}
              type="button"
            >
              {busy === "submit" ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="is-spinning"
                  size={17}
                />
              ) : (
                <Send aria-hidden="true" size={17} />
              )}
              Submit for review
            </button>
          </div>
        </form>
      )}

      {verification.canAppeal && canManage && (
        <form
          className="verification-appeal-card"
          onSubmit={submitAppeal}
        >
          <div>
            <p className="eyebrow">MANUAL APPEAL</p>
            <h2>Ask Locate Now to review this decision</h2>
            <p>
              Explain what is incorrect and include any context that helps
              an administrator assess the business.
            </p>
          </div>
          <label>
            <span>Appeal reason</span>
            <textarea
              minLength={20}
              maxLength={2_000}
              onChange={(event) =>
                setAppealReason(event.target.value)
              }
              required
              rows={5}
              value={appealReason}
            />
          </label>
          <button
            className="primary-action compact"
            disabled={Boolean(busy)}
            type="submit"
          >
            {busy === "appeal" ? (
              <LoaderCircle
                aria-hidden="true"
                className="is-spinning"
                size={17}
              />
            ) : (
              <Send aria-hidden="true" size={17} />
            )}
            Submit appeal
          </button>
        </form>
      )}

      {verification.verificationStatus === "VERIFIED" && canManage && (
        <section className="verification-unlock-card">
          <span>
            <BadgeCheck aria-hidden="true" size={24} />
          </span>
          <div>
            <p className="eyebrow">ACCESS UNLOCKED</p>
            <h2>Activate your eligible free trial</h2>
            <p>
              Trial eligibility is decided server-side using verified
              business and trusted-installation evidence. Each verified
              business or trusted installation may use it once.
            </p>
          </div>
          <button
            className="primary-action compact"
            disabled={Boolean(busy)}
            onClick={() => void activateTrial()}
            type="button"
          >
            {busy === "trial" ? (
              <LoaderCircle
                aria-hidden="true"
                className="is-spinning"
                size={17}
              />
            ) : (
              <CircleCheck aria-hidden="true" size={17} />
            )}
            Activate free trial
          </button>
        </section>
      )}

      {!canManage && (
        <aside className="verification-readonly-note">
          <FileLock2 aria-hidden="true" size={18} />
          A company administrator manages verification submissions and
          appeals. You can review the current status here.
        </aside>
      )}
    </section>
  );
}
