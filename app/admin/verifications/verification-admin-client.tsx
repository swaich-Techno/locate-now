"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileLock2,
  History,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MailCheck,
  Menu,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import type {
  AdminVerificationAction,
  AdminVerificationView,
} from "@/lib/business/service";
import { MANUAL_EVIDENCE_ATTESTATION_TEXT } from "@/lib/business/service";
import type { ManualEvidenceReviewSource } from "@/models/business-verification";
import {
  BUSINESS_TYPE_LABELS,
  type BusinessType,
} from "@/lib/business/types";

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { message?: string };
};

type QueueItem = {
  id: string;
  companyId: string;
  companyName: string;
  companyStatus: string;
  legalBusinessName: string;
  dbaName: string | null;
  country: string;
  businessType: BusinessType;
  businessEmail: string;
  businessPhone: string;
  usdotNumber: string | null;
  stateBusinessRegistrationNumber: string | null;
  documentCount: number;
  verificationMethod: "MANUAL" | "FMCSA";
  verificationStatus: string;
  verificationRiskScore: number;
  submittedAt: string | null;
  appealedAt: string | null;
  updatedAt: string;
};

type QueuePayload = {
  items: QueueItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  counts: Record<string, number>;
};

type AuditItem = {
  id: string;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

type DetailPayload = {
  verification: AdminVerificationView;
  company: {
    id: string;
    name: string;
    status: string;
    countryCode: string;
    createdAt: string;
  } | null;
  auditHistory: AuditItem[];
};

const STATUSES = [
  "",
  "DRAFT",
  "SUBMITTED",
  "MANUAL_REVIEW",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
  "EXPIRED",
] as const;

const REVIEW_SOURCES: Array<{
  value: ManualEvidenceReviewSource;
  label: string;
}> = [
  {
    value: "EMAIL_CHANNEL",
    label: "Approved verification email channel",
  },
  {
    value: "UPLOADED_DOCUMENTS",
    label: "Uploaded verification documents",
  },
  {
    value: "BOTH",
    label: "Email channel and uploaded documents",
  },
];

function readable(value: string) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function dateTime(value: string | null) {
  if (!value) return "Not recorded";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function registrationLabel(item: QueueItem) {
  if (item.usdotNumber) return `USDOT ${item.usdotNumber}`;
  return item.stateBusinessRegistrationNumber || "No registration";
}

export function AdminVerificationClient({
  admin,
}: {
  admin: { fullName: string; email: string };
}) {
  const [queue, setQueue] = useState<QueuePayload | null>(null);
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [status, setStatus] = useState("MANUAL_REVIEW");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [reviewSource, setReviewSource] =
    useState<ManualEvidenceReviewSource>("EMAIL_CHANNEL");
  const [documentCategoriesReviewed, setDocumentCategoriesReviewed] =
    useState<string[]>([]);
  const [emailThreadReference, setEmailThreadReference] = useState("");
  const [attestationConfirmed, setAttestationConfirmed] = useState(false);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const api = useCallback(
    async <T,>(url: string, init?: RequestInit): Promise<T> => {
      const response = await fetch(url, init);
      const payload = (await response.json()) as ApiEnvelope<T>;
      if (!response.ok || !payload.ok || !payload.data) {
        throw new Error(
          payload.error?.message ?? "The request could not be completed.",
        );
      }
      return payload.data;
    },
    [],
  );

  const loadQueue = useCallback(
    async (nextPage = page) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          limit: "25",
        });
        if (status) params.set("status", status);
        if (search.trim()) params.set("search", search.trim());
        const next = await api<QueuePayload>(
          `/api/admin/verifications?${params}`,
        );
        setQueue(next);
        if (next.items.length > 0) {
          setSelectedId((current) =>
            next.items.some((item) => item.id === current)
              ? current
              : next.items[0]!.id,
          );
        }
        if (next.items.length === 0) {
          setSelectedId("");
          setDetail(null);
        }
      } catch (error) {
        setMessage({
          tone: "error",
          text:
            error instanceof Error
              ? error.message
              : "The verification queue could not be loaded.",
        });
      } finally {
        setLoading(false);
      }
    },
    [api, page, search, status],
  );

  const loadDetail = useCallback(
    async (id: string) => {
      if (!id) return;
      setBusy("detail");
      try {
        const next = await api<DetailPayload>(
          `/api/admin/verifications/${id}`,
        );
        setDetail(next);
        setInternalNotes(next.verification.internalNotes ?? "");
        setReason("");
        const categories = [
          ...new Set(
            next.verification.documents.map(
              (document) => document.documentType,
            ),
          ),
        ];
        setDocumentCategoriesReviewed(categories);
        setReviewSource(
          categories.length > 0 ? "BOTH" : "EMAIL_CHANNEL",
        );
        setEmailThreadReference("");
        setAttestationConfirmed(false);
      } catch (error) {
        setMessage({
          tone: "error",
          text:
            error instanceof Error
              ? error.message
              : "Verification details could not be loaded.",
        });
      } finally {
        setBusy("");
      }
    },
    [api],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadQueue(1);
    }, 0);
    return () => window.clearTimeout(timer);
    // Queue status intentionally submits immediately; text search submits
    // through the filter form to avoid a request for every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (!selectedId) return;
    const timer = window.setTimeout(() => {
      void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDetail, selectedId]);

  async function applyFilters(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    await loadQueue(1);
  }

  async function review(action: AdminVerificationAction) {
    if (!detail || busy) return;
    const requiresReason = [
      "REJECT",
      "REQUEST_MORE_INFORMATION",
      "SUSPEND",
    ].includes(action);
    if (requiresReason && reason.trim().length < 10) {
      setMessage({
        tone: "error",
        text: "Enter a clear decision reason of at least 10 characters.",
      });
      return;
    }
    if (action === "APPROVE") {
      if (documentCategoriesReviewed.length === 0) {
        setMessage({
          tone: "error",
          text: "Select at least one document category you reviewed.",
        });
        return;
      }
      if (!attestationConfirmed) {
        setMessage({
          tone: "error",
          text: "Confirm the manual evidence attestation before approving.",
        });
        return;
      }
      if (
        (reviewSource === "EMAIL_CHANNEL" || reviewSource === "BOTH") &&
        !detail.verification.reviewNotificationSentAt
      ) {
        setMessage({
          tone: "error",
          text: "Email the administrator review packet before approving email-channel evidence.",
        });
        return;
      }
    }
    if (
      action !== "SAVE_NOTES" &&
      !window.confirm(
        `${readable(action)} for ${detail.verification.legalBusinessName}? This decision is written to the audit history.`,
      )
    ) {
      return;
    }

    setBusy(action);
    setMessage(null);
    try {
      await api<AdminVerificationView>(
        `/api/admin/verifications/${detail.verification.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            ...(requiresReason ? { reason: reason.trim() } : {}),
            internalNotes,
            ...(action === "APPROVE"
              ? {
                  attestation: {
                    reviewSource,
                    documentCategoriesReviewed,
                    ...(emailThreadReference.trim()
                      ? {
                          emailThreadReference:
                            emailThreadReference.trim(),
                        }
                      : {}),
                    attestationConfirmed: true as const,
                  },
                }
              : {}),
          }),
        },
      );
      setMessage({
        tone: "success",
        text:
          action === "SAVE_NOTES"
            ? "Internal notes saved."
            : action === "EMAIL_REVIEW_PACKET"
              ? "Secure administrator review packet emailed."
            : `${readable(action)} recorded.`,
      });
      await Promise.all([
        loadDetail(detail.verification.id),
        loadQueue(page),
      ]);
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The review action could not be completed.",
      });
    } finally {
      setBusy("");
    }
  }

  async function logout() {
    setBusy("logout");
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }

  const verification = detail?.verification;
  const availableDocumentCategories = [
    ...new Set(
      (verification?.documents ?? []).map(
        (document) => document.documentType,
      ),
    ),
  ];
  const requiresReviewEmail =
    reviewSource === "EMAIL_CHANNEL" || reviewSource === "BOTH";
  const canApprove =
    Boolean(verification) &&
    documentCategoriesReviewed.length > 0 &&
    attestationConfirmed &&
    (!requiresReviewEmail || Boolean(verification?.reviewNotificationSentAt));

  return (
    <div className="ln-admin verification-admin">
      <a className="ln-admin-skip" href="#verification-admin-main">
        Skip to verification queue
      </a>

      <aside
        className={`ln-admin-sidebar ${mobileNavOpen ? "is-open" : ""}`}
        aria-label="Super Admin navigation"
      >
        <div className="ln-admin-sidebar-head">
          <a className="ln-admin-brand" href="/admin/verifications">
            <span className="ln-admin-brand-mark">
              <LocateFixed aria-hidden="true" size={22} />
            </span>
            <span>
              <strong>Locate Now</strong>
              <small>Verification operations</small>
            </span>
          </a>
          <button
            aria-label="Close navigation"
            className="ln-admin-icon-button ln-admin-nav-close"
            onClick={() => setMobileNavOpen(false)}
            type="button"
          >
            <X aria-hidden="true" size={20} />
          </button>
        </div>

        <div className="ln-admin-mode is-live">
          <span aria-hidden="true" />
          <div>
            <strong>Restricted review queue</strong>
            <small>Every decision is recorded in audit history</small>
          </div>
        </div>

        <nav>
          <a href="/admin/verifications">
            <ClipboardCheck aria-hidden="true" size={18} />
            Business verification
          </a>
          <a href="/admin/trial-reviews">
            <ShieldAlert aria-hidden="true" size={18} />
            Trial appeals
          </a>
          <a href="/admin/billing">
            <CreditCard aria-hidden="true" size={18} />
            Billing control center
          </a>
          <a href="/account/security">
            <ShieldCheck aria-hidden="true" size={18} />
            Login security
          </a>
        </nav>

        <div className="ln-admin-sidebar-foot">
          <div className="ln-admin-identity">
            <span aria-hidden="true">
              {admin.fullName.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{admin.fullName}</strong>
              <small>{admin.email}</small>
            </div>
          </div>
          <button
            className="ln-admin-button is-sidebar"
            disabled={busy === "logout"}
            onClick={() => void logout()}
            type="button"
          >
            {busy === "logout" ? (
              <LoaderCircle
                aria-hidden="true"
                className="is-spinning"
                size={17}
              />
            ) : (
              <LogOut aria-hidden="true" size={17} />
            )}
            Sign out
          </button>
        </div>
      </aside>

      {mobileNavOpen && (
        <button
          aria-label="Close navigation"
          className="ln-admin-scrim"
          onClick={() => setMobileNavOpen(false)}
          type="button"
        />
      )}

      <main className="ln-admin-main" id="verification-admin-main">
        <header className="ln-admin-topbar">
          <button
            aria-expanded={mobileNavOpen}
            aria-label="Open navigation"
            className="ln-admin-icon-button ln-admin-menu"
            onClick={() => setMobileNavOpen(true)}
            type="button"
          >
            <Menu aria-hidden="true" size={21} />
          </button>
          <div>
            <p className="ln-admin-eyebrow">Super Admin</p>
            <h1>Business verification</h1>
          </div>
          <div className="ln-admin-top-actions">
            <button
              className="ln-admin-button is-secondary"
              disabled={loading || Boolean(busy)}
              onClick={() => void loadQueue(page)}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={17} />
              Refresh
            </button>
          </div>
        </header>

        <div className="verification-admin-content">
          <section className="verification-admin-summary">
            <div>
              <p className="ln-admin-eyebrow">REVIEW OPERATIONS</p>
              <h2>Verify legitimate trucking businesses</h2>
              <p>
                Review submitted registration details, risk indicators,
                provider results, private-document summaries, and the complete
                decision history before granting operational access.
              </p>
            </div>
            <dl>
              <div>
                <dt>Manual review</dt>
                <dd>{queue?.counts.MANUAL_REVIEW ?? 0}</dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{queue?.counts.SUBMITTED ?? 0}</dd>
              </div>
              <div>
                <dt>Appeals</dt>
                <dd>
                  {queue?.items.filter((item) => item.appealedAt).length ??
                    0}
                </dd>
              </div>
            </dl>
          </section>

          {message && (
            <div
              className={`verification-admin-message is-${message.tone}`}
              role={message.tone === "error" ? "alert" : "status"}
            >
              {message.tone === "success" ? (
                <BadgeCheck aria-hidden="true" size={18} />
              ) : (
                <AlertTriangle aria-hidden="true" size={18} />
              )}
              {message.text}
            </div>
          )}

          <form
            className="verification-admin-filters"
            onSubmit={applyFilters}
          >
            <label>
              <span>Queue status</span>
              <select
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                value={status}
              >
                {STATUSES.map((item) => (
                  <option key={item || "ALL"} value={item}>
                    {item ? readable(item) : "All statuses"}
                  </option>
                ))}
              </select>
            </label>
            <label className="verification-admin-search">
              <span>Search applications</span>
              <span>
                <Search aria-hidden="true" size={17} />
                <input
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Company, email, phone, or registration"
                  type="search"
                  value={search}
                />
              </span>
            </label>
            <button className="ln-admin-button is-primary" type="submit">
              Search queue
            </button>
          </form>

          <div className="verification-review-layout">
            <section
              aria-busy={loading}
              aria-label="Verification queue"
              className="verification-queue-panel"
            >
              <header>
                <div>
                  <p className="ln-admin-eyebrow">APPLICATIONS</p>
                  <h2>
                    {queue?.pagination.total ?? 0} matching businesses
                  </h2>
                </div>
                {loading && (
                  <LoaderCircle
                    aria-label="Loading queue"
                    className="is-spinning"
                    size={19}
                  />
                )}
              </header>

              <div className="verification-queue-list">
                {!loading && queue?.items.length === 0 && (
                  <div className="verification-admin-empty">
                    <ClipboardCheck aria-hidden="true" size={25} />
                    <strong>No matching applications</strong>
                    <span>Change the status or search filter.</span>
                  </div>
                )}
                {queue?.items.map((item) => (
                  <button
                    aria-pressed={selectedId === item.id}
                    className={
                      selectedId === item.id ? "is-selected" : undefined
                    }
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    type="button"
                  >
                    <span className="verification-queue-topline">
                      <strong>{item.legalBusinessName}</strong>
                      <span
                        className={`verification-status is-${item.verificationStatus.toLowerCase()}`}
                      >
                        {readable(item.verificationStatus)}
                      </span>
                    </span>
                    <span>{BUSINESS_TYPE_LABELS[item.businessType]}</span>
                    <span className="verification-queue-meta">
                      <i>{registrationLabel(item)}</i>
                      <i>Risk {item.verificationRiskScore}/100</i>
                      <i>{item.documentCount} files</i>
                    </span>
                    <small>
                      Updated {dateTime(item.updatedAt)}
                    </small>
                  </button>
                ))}
              </div>

              {queue && queue.pagination.totalPages > 1 && (
                <footer>
                  <button
                    aria-label="Previous page"
                    className="ln-admin-icon-button"
                    disabled={page <= 1}
                    onClick={() => {
                      const next = Math.max(1, page - 1);
                      setPage(next);
                      void loadQueue(next);
                    }}
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" size={18} />
                  </button>
                  <span>
                    Page {page} of {queue.pagination.totalPages}
                  </span>
                  <button
                    aria-label="Next page"
                    className="ln-admin-icon-button"
                    disabled={page >= queue.pagination.totalPages}
                    onClick={() => {
                      const next = Math.min(
                        queue.pagination.totalPages,
                        page + 1,
                      );
                      setPage(next);
                      void loadQueue(next);
                    }}
                    type="button"
                  >
                    <ChevronRight aria-hidden="true" size={18} />
                  </button>
                </footer>
              )}
            </section>

            <section
              aria-busy={busy === "detail"}
              aria-label="Verification review"
              className="verification-detail-panel"
            >
              {!verification ? (
                <div className="verification-admin-empty">
                  {busy === "detail" ? (
                    <LoaderCircle
                      aria-hidden="true"
                      className="is-spinning"
                      size={26}
                    />
                  ) : (
                    <Building2 aria-hidden="true" size={26} />
                  )}
                  <strong>Select an application</strong>
                  <span>
                    Company evidence and review actions appear here.
                  </span>
                </div>
              ) : (
                <>
                  <header className="verification-detail-heading">
                    <div>
                      <p className="ln-admin-eyebrow">REVIEW FILE</p>
                      <h2>{verification.legalBusinessName}</h2>
                      <p>
                        {BUSINESS_TYPE_LABELS[verification.businessType]}{" "}
                        · {verification.country}
                      </p>
                    </div>
                    <span
                      className={`verification-status is-${verification.verificationStatus.toLowerCase()}`}
                    >
                      {readable(verification.verificationStatus)}
                    </span>
                  </header>

                  <div className="verification-detail-columns">
                    <section>
                      <h3>Business evidence</h3>
                      <dl className="verification-admin-definitions">
                        <div>
                          <dt>Business email</dt>
                          <dd>{verification.businessEmail}</dd>
                        </div>
                        <div>
                          <dt>Business phone</dt>
                          <dd>{verification.businessPhone}</dd>
                        </div>
                        <div>
                          <dt>USDOT</dt>
                          <dd>{verification.usdotNumber ?? "Not provided"}</dd>
                        </div>
                        <div>
                          <dt>State registration</dt>
                          <dd>
                            {verification.stateBusinessRegistrationNumber ??
                              "Not provided"}
                          </dd>
                        </div>
                        <div>
                          <dt>Website</dt>
                          <dd>{verification.website ?? "Not provided"}</dd>
                        </div>
                        <div>
                          <dt>Public profile</dt>
                          <dd>
                            {verification.publicBusinessProfile ??
                              "Not provided"}
                          </dd>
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
                            {verification.city},{" "}
                            {verification.stateOrProvince}{" "}
                            {verification.postalCode}
                          </dd>
                        </div>
                      </dl>
                    </section>

                    <section>
                      <h3>Risk and provider result</h3>
                      <div className="verification-risk-score">
                        <strong>
                          {verification.verificationRiskScore}
                        </strong>
                        <span>of 100 risk score</span>
                      </div>
                      <dl className="verification-admin-definitions">
                        <div>
                          <dt>Method</dt>
                          <dd>{verification.verificationMethod}</dd>
                        </div>
                        <div>
                          <dt>Submitted</dt>
                          <dd>{dateTime(verification.submittedAt)}</dd>
                        </div>
                        <div>
                          <dt>Appealed</dt>
                          <dd>{dateTime(verification.appealedAt)}</dd>
                        </div>
                      </dl>
                      {verification.verificationResult && (
                        <div className="verification-provider-result">
                          <strong>Provider summary</strong>
                          <pre>
                            {JSON.stringify(
                              verification.verificationResult,
                              null,
                              2,
                            )}
                          </pre>
                        </div>
                      )}
                    </section>
                  </div>

                  {(verification.reviewMessage ||
                    verification.applicantResponse ||
                    verification.appealReason) && (
                    <section className="verification-correspondence">
                      <h3>Application correspondence</h3>
                      {verification.reviewMessage && (
                        <p>
                          <strong>Reviewer message</strong>
                          {verification.reviewMessage}
                        </p>
                      )}
                      {verification.applicantResponse && (
                        <p>
                          <strong>Applicant response</strong>
                          {verification.applicantResponse}
                        </p>
                      )}
                      {verification.appealReason && (
                        <p>
                          <strong>Appeal</strong>
                          {verification.appealReason}
                        </p>
                      )}
                    </section>
                  )}

                  <section className="verification-private-documents">
                    <h3>
                      <FileLock2 aria-hidden="true" size={17} />
                      Private document summary
                    </h3>
                    {verification.documents.length === 0 ? (
                      <p>No private documents are attached.</p>
                    ) : (
                      <ul>
                        {verification.documents.map((document, index) => (
                          <li
                            key={`${document.documentType}-${index}`}
                          >
                            <FileLock2 aria-hidden="true" size={15} />
                            <span>
                              <strong>{document.documentType}</strong>
                              <small>{dateTime(document.uploadedAt)}</small>
                              {document.id && (
                                <a
                                  href={`/api/admin/verifications/${verification.id}/documents/${document.id}`}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  Open secure document
                                </a>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p>
                      Storage object keys and encrypted document metadata are
                      intentionally redacted from this response.
                    </p>
                  </section>

                  <section className="verification-private-documents">
                    <h3>
                      <MailCheck aria-hidden="true" size={17} />
                      Administrator review email
                    </h3>
                    <p>
                      {verification.reviewNotificationSentAt
                        ? `Sent ${dateTime(verification.reviewNotificationSentAt)}. This confirms the secure review packet was delivered, not that evidence was reviewed.`
                        : "Not sent. Required before approving evidence received through the email channel."}
                    </p>
                    <button
                      className="ln-admin-button is-secondary"
                      disabled={Boolean(busy)}
                      onClick={() => void review("EMAIL_REVIEW_PACKET")}
                      type="button"
                    >
                      <MailCheck aria-hidden="true" size={17} />
                      Email review packet
                    </button>
                  </section>

                  <section className="verification-review-controls">
                    <div>
                      <h3>
                        <ClipboardCheck aria-hidden="true" size={17} />
                        Manual evidence attestation
                      </h3>
                      <label>
                        <span>Evidence review source</span>
                        <select
                          onChange={(event) =>
                            setReviewSource(
                              event.target.value as ManualEvidenceReviewSource,
                            )
                          }
                          value={reviewSource}
                        >
                          {REVIEW_SOURCES.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Optional email thread reference</span>
                        <input
                          maxLength={200}
                          onChange={(event) =>
                            setEmailThreadReference(event.target.value)
                          }
                          placeholder="Gmail message or thread ID, if available"
                          type="text"
                          value={emailThreadReference}
                        />
                      </label>
                      {availableDocumentCategories.length > 0 ? (
                        <fieldset>
                          <legend>Document categories reviewed</legend>
                          {availableDocumentCategories.map((category) => (
                            <label key={category}>
                              <input
                                checked={documentCategoriesReviewed.includes(
                                  category,
                                )}
                                onChange={(event) => {
                                  setDocumentCategoriesReviewed((current) =>
                                    event.target.checked
                                      ? [...current, category]
                                      : current.filter(
                                          (item) => item !== category,
                                        ),
                                  );
                                }}
                                type="checkbox"
                              />
                              {category}
                            </label>
                          ))}
                        </fieldset>
                      ) : (
                        <label>
                          <span>Document categories reviewed</span>
                          <input
                            onChange={(event) =>
                              setDocumentCategoriesReviewed(
                                event.target.value
                                  .split(",")
                                  .map((item) => item.trim())
                                  .filter(Boolean),
                              )
                            }
                            placeholder="Business registration, insurance, towing license"
                            type="text"
                            value={documentCategoriesReviewed.join(", ")}
                          />
                        </label>
                      )}
                      <label>
                        <input
                          checked={attestationConfirmed}
                          onChange={(event) =>
                            setAttestationConfirmed(event.target.checked)
                          }
                          type="checkbox"
                        />
                        {MANUAL_EVIDENCE_ATTESTATION_TEXT}
                      </label>
                      {verification.manualEvidenceReview ? (
                        <p>
                          Evidence attested{" "}
                          {dateTime(
                            verification.manualEvidenceReview
                              .attestationConfirmedAt,
                          )}
                          .
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <h3>
                        <StickyNote aria-hidden="true" size={17} />
                        Internal notes
                      </h3>
                      <textarea
                        maxLength={5_000}
                        onChange={(event) =>
                          setInternalNotes(event.target.value)
                        }
                        placeholder="Visible only to platform administrators"
                        rows={4}
                        value={internalNotes}
                      />
                      <button
                        className="ln-admin-button is-secondary"
                        disabled={Boolean(busy)}
                        onClick={() => void review("SAVE_NOTES")}
                        type="button"
                      >
                        Save internal notes
                      </button>
                    </div>
                    <div>
                      <h3>
                        <ShieldAlert aria-hidden="true" size={17} />
                        Decision reason
                      </h3>
                      <textarea
                        maxLength={2_000}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Required for rejection, suspension, or a request for more information"
                        rows={4}
                        value={reason}
                      />
                    </div>
                    <div className="verification-decision-actions">
                      <button
                        className="ln-admin-button is-primary"
                        disabled={Boolean(busy) || !canApprove}
                        onClick={() => void review("APPROVE")}
                        type="button"
                      >
                        <BadgeCheck aria-hidden="true" size={17} />
                        Approve
                      </button>
                      <button
                        className="ln-admin-button is-secondary"
                        disabled={Boolean(busy)}
                        onClick={() =>
                          void review("REQUEST_MORE_INFORMATION")
                        }
                        type="button"
                      >
                        Request more information
                      </button>
                      <button
                        className="ln-admin-button is-danger"
                        disabled={Boolean(busy)}
                        onClick={() => void review("REJECT")}
                        type="button"
                      >
                        Reject
                      </button>
                      <button
                        className="ln-admin-button is-danger"
                        disabled={
                          Boolean(busy) ||
                          verification.verificationStatus !== "VERIFIED"
                        }
                        onClick={() => void review("SUSPEND")}
                        type="button"
                      >
                        Suspend
                      </button>
                    </div>
                  </section>

                  <section className="verification-audit-history">
                    <h3>
                      <History aria-hidden="true" size={17} />
                      Audit history
                    </h3>
                    {detail.auditHistory.length === 0 ? (
                      <p>No verification audit events are recorded.</p>
                    ) : (
                      <ol>
                        {detail.auditHistory.map((audit) => (
                          <li key={audit.id}>
                            <i aria-hidden="true" />
                            <div>
                              <strong>{readable(audit.action)}</strong>
                              <span>
                                {audit.actorEmail ?? "System"} ·{" "}
                                {dateTime(audit.createdAt)}
                              </span>
                              {Object.keys(audit.metadata).length > 0 && (
                                <small>
                                  {Object.entries(audit.metadata)
                                    .map(
                                      ([key, value]) =>
                                        `${readable(key)}: ${String(value)}`,
                                    )
                                    .join(" · ")}
                                </small>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
