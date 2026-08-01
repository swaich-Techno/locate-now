"use client";

import {
  AlertTriangle,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileLock2,
  History,
  LoaderCircle,
  LocateFixed,
  LogOut,
  Menu,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
} from "react";
import type {
  AdminTrialAppealAction,
} from "@/lib/trial/appeal-service";
import type {
  TrialAppealStatus,
} from "@/models";

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
};

type QueueItem = {
  id: string;
  companyId: string;
  companyName: string;
  legalBusinessName: string;
  countryCode: string;
  companyStatus: string;
  verificationStatus: string;
  businessType: string | null;
  status: TrialAppealStatus;
  originalDecision: string;
  riskLevel: string;
  matchedPreviousTrial: boolean;
  submittedAt: string;
  reviewedAt: string | null;
};

type QueuePayload = {
  items: QueueItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  counts: Record<TrialAppealStatus, number>;
};

type DetailPayload = {
  appeal: {
    id: string;
    status: TrialAppealStatus;
    appealReason: string;
    reviewReason: string | null;
    submittedAt: string;
    reviewedAt: string | null;
    internalNotes: string | null;
    approvalStartedAt: string | null;
    lastActivationErrorCode: string | null;
  };
  decision: {
    id: string;
    decision: string;
    decisionReason: string;
    riskLevel: string;
    matchedPreviousTrial: boolean;
    matchedSignalCount: number;
    requiresManualReview: boolean;
    createdAt: string;
  } | null;
  company: {
    id: string;
    name: string;
    legalBusinessName: string;
    status: string;
    countryCode: string;
    businessType: string | null;
    verificationStatus: string;
    createdAt: string;
  } | null;
  trial: {
    subscriptionId: string;
    status: string;
    trialStart: string;
    trialEnd: string | null;
  } | null;
  auditHistory: Array<{
    id: string;
    actorEmail: string | null;
    actorRole: string | null;
    action: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
};

const STATUSES: TrialAppealStatus[] = [
  "SUBMITTED",
  "APPROVING",
  "APPROVED",
  "DENIED",
];

function readable(value: string) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function dateTime(value: string | null) {
  if (!value) return "Not recorded";
  return new Date(value).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function TrialReviewAdminClient({
  admin,
}: {
  admin: { fullName: string; email: string };
}) {
  const [status, setStatus] = useState<string>("SUBMITTED");
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<QueuePayload | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [reason, setReason] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [busy, setBusy] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const request = useCallback(async <T,>(
    url: string,
    init?: RequestInit,
  ): Promise<T> => {
    const response = await fetch(url, {
      cache: "no-store",
      ...init,
    });
    const payload = (await response.json()) as ApiEnvelope<T>;
    if (!response.ok || !payload.ok || !payload.data) {
      throw new Error(
        payload.error?.message ??
          "The trial review request could not be completed.",
      );
    }
    return payload.data;
  }, []);

  const loadDetail = useCallback(
    async (id: string) => {
      if (!id) {
        setDetail(null);
        return;
      }
      setBusy("detail");
      try {
        const next = await request<DetailPayload>(
          `/api/admin/trial-reviews/${id}`,
        );
        setDetail(next);
        setInternalNotes(next.appeal.internalNotes ?? "");
        setReason(next.appeal.reviewReason ?? "");
      } catch (error) {
        setMessage({
          tone: "error",
          text:
            error instanceof Error
              ? error.message
              : "The appeal detail could not be loaded.",
        });
      } finally {
        setBusy("");
      }
    },
    [request],
  );

  const loadQueue = useCallback(async () => {
    setBusy("queue");
    setMessage(null);
    try {
      const query = new URLSearchParams({
        page: String(page),
        limit: "25",
      });
      if (status) query.set("status", status);
      const next = await request<QueuePayload>(
        `/api/admin/trial-reviews?${query.toString()}`,
      );
      setQueue(next);
      const nextSelected =
        next.items.find((item) => item.id === selectedId)?.id ??
        next.items[0]?.id ??
        "";
      setSelectedId(nextSelected);
      if (nextSelected) {
        await loadDetail(nextSelected);
      } else {
        setDetail(null);
      }
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The trial appeal queue could not be loaded.",
      });
    } finally {
      setBusy("");
    }
  }, [loadDetail, page, request, selectedId, status]);

  useEffect(() => {
    // The effect synchronizes the server-backed queue with its filter state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadQueue();
    // selectedId is deliberately resolved by the returned queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status]);

  async function review(action: AdminTrialAppealAction) {
    if (!detail || busy) return;
    if (
      action !== "SAVE_NOTES" &&
      reason.trim().length < 20
    ) {
      setMessage({
        tone: "error",
        text: "Enter a decision reason of at least 20 characters.",
      });
      return;
    }
    if (
      action === "APPROVE" &&
      !window.confirm(
        "Approve this manual-review appeal and activate one free trial? This action reserves protected identity claims.",
      )
    ) {
      return;
    }
    if (
      action === "DENY" &&
      !window.confirm(
        "Deny this appeal? The company will remain ineligible for a free trial.",
      )
    ) {
      return;
    }
    setBusy(action);
    setMessage(null);
    try {
      const next = await request<DetailPayload>(
        `/api/admin/trial-reviews/${detail.appeal.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            reason: action === "SAVE_NOTES" ? undefined : reason,
            internalNotes,
          }),
        },
      );
      setDetail(next);
      setInternalNotes(next.appeal.internalNotes ?? "");
      setReason(next.appeal.reviewReason ?? "");
      setMessage({
        tone: "success",
        text:
          action === "SAVE_NOTES"
            ? "Internal notes saved."
            : action === "APPROVE"
              ? "Appeal approved and the trial was activated."
              : "Appeal denied.",
      });
      await loadQueue();
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The appeal decision could not be completed.",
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

  const approvalUnsafe =
    detail?.decision?.matchedPreviousTrial === true ||
    detail?.decision?.decision === "BLOCKED_PREVIOUS_TRIAL";
  const decisionOpen = detail?.appeal.status === "SUBMITTED";
  const approvalOpen =
    decisionOpen || detail?.appeal.status === "APPROVING";

  return (
    <div className="ln-admin trial-review-admin">
      <a className="ln-admin-skip" href="#trial-review-main">
        Skip to trial appeal queue
      </a>
      <aside
        aria-label="Super Admin navigation"
        className={`ln-admin-sidebar ${mobileNavOpen ? "is-open" : ""}`}
      >
        <div className="ln-admin-sidebar-head">
          <a className="ln-admin-brand" href="/admin/trial-reviews">
            <span className="ln-admin-brand-mark">
              <LocateFixed aria-hidden="true" size={22} />
            </span>
            <span>
              <strong>Locate Now</strong>
              <small>Trial appeal operations</small>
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
            <strong>Fail-closed review</strong>
            <small>Original eligibility facts remain immutable</small>
          </div>
        </div>
        <nav>
          <a href="/admin/verifications">
            <ClipboardCheck aria-hidden="true" size={18} />
            Business verification
          </a>
          <a href="/admin/trial-reviews">
            <Scale aria-hidden="true" size={18} />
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
            <LogOut aria-hidden="true" size={17} />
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

      <main className="ln-admin-main" id="trial-review-main">
        <header className="ln-admin-topbar">
          <button
            aria-label="Open navigation"
            className="ln-admin-icon-button ln-admin-menu-button"
            onClick={() => setMobileNavOpen(true)}
            type="button"
          >
            <Menu aria-hidden="true" size={20} />
          </button>
          <div>
            <p className="ln-admin-eyebrow">RISK OPERATIONS</p>
            <h1>Trial appeal queue</h1>
          </div>
          <button
            className="ln-admin-button is-secondary"
            disabled={Boolean(busy)}
            onClick={() => void loadQueue()}
            type="button"
          >
            <RefreshCw
              aria-hidden="true"
              className={busy === "queue" ? "ln-admin-spinner" : undefined}
              size={17}
            />
            Refresh
          </button>
        </header>

        {message && (
          <div
            className={`ln-admin-message is-${message.tone}`}
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.tone === "error" ? (
              <AlertTriangle aria-hidden="true" size={18} />
            ) : (
              <BadgeCheck aria-hidden="true" size={18} />
            )}
            <span>{message.text}</span>
            <button
              aria-label="Dismiss message"
              onClick={() => setMessage(null)}
              type="button"
            >
              <X aria-hidden="true" size={17} />
            </button>
          </div>
        )}

        <div className="trial-review-content">
          <section className="trial-review-summary">
            <div>
              <p className="ln-admin-eyebrow">REDACTED REVIEW DATA</p>
              <h2>Eligibility appeals</h2>
              <p>
                Review reasoned appeals without exposing identity hashes,
                device identifiers, IP evidence, or matched account details.
              </p>
            </div>
            <dl>
              {STATUSES.map((entry) => (
                <div key={entry}>
                  <dt>{readable(entry)}</dt>
                  <dd>{queue?.counts[entry] ?? 0}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="trial-review-filters">
            <label>
              <span>Status</span>
              <select
                onChange={(event) => {
                  setPage(1);
                  setStatus(event.target.value);
                }}
                value={status}
              >
                <option value="">All statuses</option>
                {STATUSES.map((entry) => (
                  <option key={entry} value={entry}>
                    {readable(entry)}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {queue?.pagination.total ?? 0} appeal(s) in this view
            </span>
          </section>

          <div className="trial-review-layout">
            <section className="trial-review-queue">
              <header>
                <h2>Queue</h2>
                {busy === "queue" && (
                  <LoaderCircle
                    aria-label="Loading queue"
                    className="ln-admin-spinner"
                    size={18}
                  />
                )}
              </header>
              <div className="trial-review-list">
                {queue?.items.length ? (
                  queue.items.map((item) => (
                    <button
                      className={
                        item.id === selectedId ? "is-selected" : undefined
                      }
                      key={item.id}
                      onClick={() => {
                        setSelectedId(item.id);
                        void loadDetail(item.id);
                      }}
                      type="button"
                    >
                      <span>
                        <strong>{item.companyName}</strong>
                        <i className={`is-${item.status.toLowerCase()}`}>
                          {readable(item.status)}
                        </i>
                      </span>
                      <span>{item.legalBusinessName}</span>
                      <small>
                        {readable(item.originalDecision)} · {item.riskLevel}{" "}
                        risk · {dateTime(item.submittedAt)}
                      </small>
                    </button>
                  ))
                ) : (
                  <div className="trial-review-empty">
                    <Scale aria-hidden="true" size={25} />
                    <strong>No appeals in this view</strong>
                    <span>Change the status filter or refresh the queue.</span>
                  </div>
                )}
              </div>
              <footer>
                <button
                  aria-label="Previous page"
                  className="ln-admin-icon-button"
                  disabled={page <= 1 || Boolean(busy)}
                  onClick={() => setPage((current) => current - 1)}
                  type="button"
                >
                  <ChevronLeft aria-hidden="true" size={18} />
                </button>
                <span>
                  Page {queue?.pagination.page ?? page} of{" "}
                  {queue?.pagination.totalPages ?? 1}
                </span>
                <button
                  aria-label="Next page"
                  className="ln-admin-icon-button"
                  disabled={
                    page >= (queue?.pagination.totalPages ?? 1) ||
                    Boolean(busy)
                  }
                  onClick={() => setPage((current) => current + 1)}
                  type="button"
                >
                  <ChevronRight aria-hidden="true" size={18} />
                </button>
              </footer>
            </section>

            <section className="trial-review-detail">
              {busy === "detail" && !detail ? (
                <div className="trial-review-empty">
                  <LoaderCircle
                    aria-label="Loading appeal"
                    className="ln-admin-spinner"
                    size={26}
                  />
                  <strong>Loading appeal</strong>
                </div>
              ) : !detail ? (
                <div className="trial-review-empty">
                  <FileLock2 aria-hidden="true" size={26} />
                  <strong>Select an appeal</strong>
                  <span>The redacted decision detail will appear here.</span>
                </div>
              ) : (
                <>
                  <header className="trial-review-detail-heading">
                    <div>
                      <p className="ln-admin-eyebrow">APPEAL DETAIL</p>
                      <h2>
                        {detail.company?.name ?? "Unavailable company"}
                      </h2>
                      <p>
                        {detail.company?.legalBusinessName} ·{" "}
                        {detail.company?.countryCode}
                      </p>
                    </div>
                    <span
                      className={`trial-review-status is-${detail.appeal.status.toLowerCase()}`}
                    >
                      {readable(detail.appeal.status)}
                    </span>
                  </header>

                  <div className="trial-review-columns">
                    <section>
                      <h3>Immutable decision</h3>
                      <dl>
                        <div>
                          <dt>Outcome</dt>
                          <dd>
                            {readable(
                              detail.decision?.decision ?? "UNKNOWN",
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Risk level</dt>
                          <dd>{detail.decision?.riskLevel ?? "UNKNOWN"}</dd>
                        </div>
                        <div>
                          <dt>Protected matches</dt>
                          <dd>
                            {detail.decision?.matchedSignalCount ?? 0} signal(s)
                          </dd>
                        </div>
                        <div>
                          <dt>Recorded</dt>
                          <dd>
                            {dateTime(detail.decision?.createdAt ?? null)}
                          </dd>
                        </div>
                      </dl>
                      <p>{detail.decision?.decisionReason}</p>
                    </section>
                    <section>
                      <h3>Verified company state</h3>
                      <dl>
                        <div>
                          <dt>Company</dt>
                          <dd>{detail.company?.status ?? "UNKNOWN"}</dd>
                        </div>
                        <div>
                          <dt>Verification</dt>
                          <dd>
                            {detail.company?.verificationStatus ?? "UNKNOWN"}
                          </dd>
                        </div>
                        <div>
                          <dt>Business type</dt>
                          <dd>
                            {readable(
                              detail.company?.businessType ?? "UNKNOWN",
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Trial</dt>
                          <dd>{detail.trial?.status ?? "Not activated"}</dd>
                        </div>
                      </dl>
                    </section>
                  </div>

                  <section className="trial-review-appeal-copy">
                    <h3>Company appeal</h3>
                    <p>{detail.appeal.appealReason}</p>
                  </section>

                  {approvalUnsafe && (
                    <aside className="trial-review-unsafe">
                      <ShieldAlert aria-hidden="true" size={20} />
                      <div>
                        <strong>Approval is fail-closed</strong>
                        <p>
                          The immutable decision records a confirmed
                          previous-trial match. This appeal can be denied,
                          but it cannot be approved safely.
                        </p>
                      </div>
                    </aside>
                  )}

                  <section className="trial-review-controls">
                    <label>
                      <span>
                        <StickyNote aria-hidden="true" size={17} />
                        Internal notes
                      </span>
                      <textarea
                        maxLength={5_000}
                        onChange={(event) =>
                          setInternalNotes(event.target.value)
                        }
                        placeholder="Visible only to platform administrators"
                        rows={4}
                        value={internalNotes}
                      />
                    </label>
                    <button
                      className="ln-admin-button is-secondary"
                      disabled={Boolean(busy)}
                      onClick={() => void review("SAVE_NOTES")}
                      type="button"
                    >
                      Save internal notes
                    </button>
                    <label>
                      <span>
                        <Scale aria-hidden="true" size={17} />
                        Decision reason
                      </span>
                      <textarea
                        maxLength={2_000}
                        minLength={20}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Required for approval or denial"
                        rows={4}
                        value={reason}
                      />
                    </label>
                    <div className="trial-review-actions">
                      <button
                        className="ln-admin-button is-primary"
                        disabled={
                          Boolean(busy) ||
                          !approvalOpen ||
                          approvalUnsafe
                        }
                        onClick={() => void review("APPROVE")}
                        type="button"
                      >
                        <BadgeCheck aria-hidden="true" size={17} />
                        {detail.appeal.status === "APPROVING"
                          ? "Resume trial activation"
                          : "Approve and activate trial"}
                      </button>
                      <button
                        className="ln-admin-button is-danger"
                        disabled={Boolean(busy) || !decisionOpen}
                        onClick={() => void review("DENY")}
                        type="button"
                      >
                        <ShieldAlert aria-hidden="true" size={17} />
                        Deny appeal
                      </button>
                    </div>
                  </section>

                  <section className="trial-review-audit">
                    <h3>
                      <History aria-hidden="true" size={17} />
                      Audit history
                    </h3>
                    {detail.auditHistory.length ? (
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
                    ) : (
                      <p>No appeal audit events are recorded.</p>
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
