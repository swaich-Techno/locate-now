"use client";

import Link from "next/link";
import {
  AlertTriangle,
  BadgeCheck,
  CircleX,
  Clock3,
  FileLock2,
  LoaderCircle,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import type { CompanyTrialAppealView } from "@/lib/trial/appeal-service";

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { message?: string };
};

function label(value: string) {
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

function AppealStatusIcon({ status }: { status: string }) {
  if (status === "APPROVED") {
    return <BadgeCheck aria-hidden="true" size={24} />;
  }
  if (status === "DENIED") {
    return <CircleX aria-hidden="true" size={24} />;
  }
  if (status === "APPROVING") {
    return <RefreshCw aria-hidden="true" size={24} />;
  }
  return <Clock3 aria-hidden="true" size={24} />;
}

export function TrialAppealClient({
  initialView,
}: {
  initialView: CompanyTrialAppealView;
}) {
  const [view, setView] = useState(initialView);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/trial/appeal", {
        cache: "no-store",
      });
      const payload =
        (await response.json()) as ApiEnvelope<CompanyTrialAppealView>;
      if (!response.ok || !payload.ok || !payload.data) {
        throw new Error(
          payload.error?.message ??
            "The trial decision could not be refreshed.",
        );
      }
      setView(payload.data);
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The trial decision could not be refreshed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !view.decision) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/trial/appeal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decisionId: view.decision.id,
          reason,
        }),
      });
      const payload =
        (await response.json()) as ApiEnvelope<CompanyTrialAppealView>;
      if (!response.ok || !payload.ok || !payload.data) {
        throw new Error(
          payload.error?.message ??
            "The trial appeal could not be submitted.",
        );
      }
      setView(payload.data);
      setReason("");
      setMessage({
        tone: "success",
        text: "Your trial appeal is in the manual review queue.",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "The trial appeal could not be submitted.",
      });
    } finally {
      setBusy(false);
    }
  }

  const decision = view.decision;
  const appeal = view.appeal;
  const blocked =
    decision?.decision === "BLOCKED_PREVIOUS_TRIAL";

  return (
    <section className="trial-appeal-page">
      <header className="trial-appeal-hero">
        <div>
          <p className="eyebrow">FREE-TRIAL FAIR-USE REVIEW</p>
          <h1>Trial appeal</h1>
          <p>
            Review the recorded eligibility outcome and submit one
            reasoned appeal when a trial was blocked or routed to manual
            review.
          </p>
        </div>
        <button
          className="secondary-action compact"
          disabled={busy}
          onClick={() => void refresh()}
          type="button"
        >
          <RefreshCw
            aria-hidden="true"
            className={busy ? "is-spinning" : undefined}
            size={17}
          />
          Refresh status
        </button>
      </header>

      {message && (
        <div
          className={`trial-appeal-message is-${message.tone}`}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.tone === "error" ? (
            <AlertTriangle aria-hidden="true" size={18} />
          ) : (
            <ShieldCheck aria-hidden="true" size={18} />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {!decision ? (
        <section className="trial-appeal-empty">
          <Scale aria-hidden="true" size={28} />
          <div>
            <h2>No appealable decision yet</h2>
            <p>
              Start the free-trial eligibility check first. If it is
              blocked or needs manual review, the recorded decision will
              appear here.
            </p>
          </div>
          <Link
            className="primary-action compact"
            href="/dashboard/verification"
          >
            Check trial eligibility
          </Link>
        </section>
      ) : (
        <>
          <section className="trial-decision-card">
            <div className="trial-card-heading">
              <span>
                <FileLock2 aria-hidden="true" size={21} />
              </span>
              <div>
                <p className="eyebrow">IMMUTABLE ORIGINAL DECISION</p>
                <h2>{label(decision.decision)}</h2>
              </div>
            </div>
            <p>{decision.decisionReason}</p>
            <dl>
              <div>
                <dt>Risk level</dt>
                <dd>{decision.riskLevel}</dd>
              </div>
              <div>
                <dt>Matched evidence</dt>
                <dd>{decision.matchedSignalCount} protected signal(s)</dd>
              </div>
              <div>
                <dt>Manual review</dt>
                <dd>{decision.requiresManualReview ? "Required" : "No"}</dd>
              </div>
              <div>
                <dt>Recorded</dt>
                <dd>{dateTime(decision.createdAt)}</dd>
              </div>
            </dl>
            <small>
              Identity hashes, device identifiers, IP evidence, and
              matching account details are intentionally not shown.
            </small>
          </section>

          {blocked && !appeal && (
            <aside className="trial-appeal-warning">
              <AlertTriangle aria-hidden="true" size={20} />
              <div>
                <strong>A confirmed reuse match cannot be overridden.</strong>
                <p>
                  Submit an appeal only if you believe the business or
                  device attribution is incorrect. The review remains
                  fail-closed when protected evidence confirms a previous
                  trial.
                </p>
              </div>
            </aside>
          )}

          {view.canAppeal && (
            <form className="trial-appeal-form" onSubmit={submit}>
              <div>
                <p className="eyebrow">ONE MANUAL APPEAL</p>
                <h2>Explain why this decision needs review</h2>
                <p>
                  Provide verifiable business context. Do not include
                  passwords, payment details, or government identification
                  images.
                </p>
              </div>
              <label>
                <span>Appeal reason</span>
                <textarea
                  maxLength={2_000}
                  minLength={40}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Describe what may have caused the match and why this verified business has not previously used a Locate Now trial."
                  required
                  rows={6}
                  value={reason}
                />
                <small>{reason.length}/2,000 characters · minimum 40</small>
              </label>
              <button
                className="primary-action compact"
                disabled={busy}
                type="submit"
              >
                {busy ? (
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

          {appeal && (
            <section
              className={`trial-appeal-status is-${appeal.status.toLowerCase()}`}
            >
              <div className="trial-card-heading">
                <span>
                  <AppealStatusIcon status={appeal.status} />
                </span>
                <div>
                  <p className="eyebrow">APPEAL STATUS</p>
                  <h2>{label(appeal.status)}</h2>
                </div>
              </div>
              <dl>
                <div>
                  <dt>Submitted</dt>
                  <dd>{dateTime(appeal.submittedAt)}</dd>
                </div>
                <div>
                  <dt>Reviewed</dt>
                  <dd>{dateTime(appeal.reviewedAt)}</dd>
                </div>
              </dl>
              <div>
                <strong>Your appeal</strong>
                <p>{appeal.appealReason}</p>
              </div>
              {appeal.reviewReason && (
                <div>
                  <strong>Reviewer decision</strong>
                  <p>{appeal.reviewReason}</p>
                </div>
              )}
              {appeal.status === "APPROVING" && (
                <p className="trial-processing-note">
                  Trial activation is being finalized. Refresh this page
                  before taking another action.
                </p>
              )}
            </section>
          )}

          {view.trial && (
            <section className="trial-approved-card">
              <BadgeCheck aria-hidden="true" size={26} />
              <div>
                <p className="eyebrow">TRIAL ACTIVATED</p>
                <h2>Your free trial is active</h2>
                <p>
                  Started {dateTime(view.trial.trialStart)} · Ends{" "}
                  {dateTime(view.trial.trialEnd)}
                </p>
              </div>
              <Link
                className="primary-action compact"
                href="/dashboard"
              >
                Open dispatch workspace
              </Link>
            </section>
          )}
        </>
      )}
    </section>
  );
}
