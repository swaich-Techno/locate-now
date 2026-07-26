"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Clipboard,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserRoundCheck,
  Users,
  X,
} from "lucide-react";

type TeamMember = {
  id: string;
  fullName: string;
  email: string;
  role: "COMPANY_ADMIN" | "DISPATCH";
  status: "ACTIVE" | "SUSPENDED";
  mustChangePassword: boolean;
  invitedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
};

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: { message: string; code?: string; details?: unknown };
    };

type OneTimeCredential = {
  email: string;
  password: string;
  notice: string;
};

function formatDate(value: string | null) {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function TeamClient({ canManage }: { canManage: boolean }) {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(canManage);
  const [refreshing, setRefreshing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [credential, setCredential] = useState<OneTimeCredential | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadTeam = useCallback(async (quiet = false) => {
    if (!canManage) return;
    if (!quiet) setRefreshing(true);
    try {
      const response = await fetch("/api/team", { cache: "no-store" });
      const payload = (await response.json()) as ApiEnvelope<{
        team: TeamMember[];
      }>;
      if (!payload.ok) {
        setErrorCode(payload.error.code ?? "");
        throw new Error(payload.error.message);
      }
      setTeam(payload.data.team);
      setError("");
      setErrorCode("");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Team members could not be loaded.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canManage]);

  useEffect(() => {
    // This effect starts the initial synchronization with the team API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTeam(true);
  }, [loadTeam]);

  const counts = useMemo(
    () => ({
      total: team.length,
      administrators: team.filter((member) => member.role === "COMPANY_ADMIN")
        .length,
      dispatchers: team.filter((member) => member.role === "DISPATCH").length,
      firstLogin: team.filter((member) => member.mustChangePassword).length,
    }),
    [team],
  );

  async function createDispatcher(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setCredential(null);
    setPasswordVisible(false);
    setCopied(false);
    setError("");
    setErrorCode("");

    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName, email }),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        user: TeamMember;
        temporaryPassword: string;
        passwordNotice: string;
      }>;
      if (!payload.ok) {
        setErrorCode(payload.error.code ?? "");
        throw new Error(payload.error.message);
      }

      setCredential({
        email: payload.data.user.email,
        password: payload.data.temporaryPassword,
        notice: payload.data.passwordNotice,
      });
      setFullName("");
      setEmail("");
      setShowForm(false);
      await loadTeam(true);
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "The dispatcher account could not be created.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyPassword() {
    if (!credential) return;
    try {
      await navigator.clipboard.writeText(credential.password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setError("Your browser blocked clipboard access. Reveal and copy the password manually.");
    }
  }

  function clearCredential() {
    setCredential(null);
    setPasswordVisible(false);
    setCopied(false);
  }

  if (!canManage) {
    return (
      <section className="workspace workspace-page">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">ACCESS &amp; ROLES</p>
            <h1>Your dispatch team.</h1>
            <p>Company administrators control membership and account access.</p>
          </div>
        </div>
        <div className="wp-restricted-card">
          <span>
            <LockKeyhole aria-hidden="true" size={24} />
          </span>
          <div>
            <p className="eyebrow">ADMINISTRATOR CONTROL</p>
            <h2>Team management is restricted.</h2>
            <p>
              Your dispatch account can operate live tracking, but only a company
              administrator can view or add workspace members.
            </p>
            <Link className="secondary-action compact" href="/dashboard">
              Return to live dispatch
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="workspace workspace-page">
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">ACCESS &amp; ROLES</p>
          <h1>Keep the right people in the loop.</h1>
          <p>
            Review workspace access and add dispatchers without sharing an
            administrator account.
          </p>
        </div>
        <button
          className="primary-action workspace-page-action"
          onClick={() => setShowForm((visible) => !visible)}
          type="button"
        >
          {showForm ? <X aria-hidden="true" size={18} /> : <Plus aria-hidden="true" size={18} />}
          {showForm ? "Close form" : "Add dispatcher"}
        </button>
      </div>

      <div className="wp-metric-grid" aria-label="Team summary">
        <article className="wp-metric-card">
          <span className="wp-metric-icon">
            <Users aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Workspace members</small>
            <strong>{counts.total}</strong>
          </div>
        </article>
        <article className="wp-metric-card">
          <span className="wp-metric-icon">
            <ShieldCheck aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Administrators</small>
            <strong>{counts.administrators}</strong>
          </div>
        </article>
        <article className="wp-metric-card">
          <span className="wp-metric-icon">
            <UserRoundCheck aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Dispatchers</small>
            <strong>{counts.dispatchers}</strong>
          </div>
        </article>
        <article className="wp-metric-card">
          <span className="wp-metric-icon is-warning">
            <KeyRound aria-hidden="true" size={19} />
          </span>
          <div>
            <small>First login due</small>
            <strong>{counts.firstLogin}</strong>
          </div>
        </article>
      </div>

      {credential && (
        <section
          aria-labelledby="credential-title"
          aria-live="polite"
          className="wp-credential-card"
        >
          <span className="wp-credential-icon">
            <KeyRound aria-hidden="true" size={22} />
          </span>
          <div className="wp-credential-content">
            <p className="eyebrow">ONE-TIME CREDENTIAL</p>
            <h2 id="credential-title">Dispatcher account created</h2>
            <p>
              Share this temporary password with <strong>{credential.email}</strong>{" "}
              through a secure channel. It is kept only in this browser memory and
              will be cleared when you close this notice.
            </p>
            <div className="wp-password-row">
              <label>
                <span className="sr-only">Temporary password</span>
                <input
                  autoComplete="off"
                  readOnly
                  type={passwordVisible ? "text" : "password"}
                  value={credential.password}
                />
              </label>
              <button
                aria-label={
                  passwordVisible
                    ? "Hide temporary password"
                    : "Reveal temporary password"
                }
                className="icon-button"
                onClick={() => setPasswordVisible((visible) => !visible)}
                type="button"
              >
                {passwordVisible ? (
                  <EyeOff aria-hidden="true" size={18} />
                ) : (
                  <Eye aria-hidden="true" size={18} />
                )}
              </button>
              <button
                className="secondary-action compact"
                onClick={copyPassword}
                type="button"
              >
                {copied ? (
                  <Check aria-hidden="true" size={17} />
                ) : (
                  <Clipboard aria-hidden="true" size={17} />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <small>{credential.notice}</small>
          </div>
          <button
            aria-label="Clear temporary password"
            className="icon-button"
            onClick={clearCredential}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </section>
      )}

      {showForm && (
        <section className="wp-form-card" aria-labelledby="add-dispatcher-title">
          <div className="wp-card-heading">
            <span>
              <UserRoundCheck aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">NEW WORKSPACE MEMBER</p>
              <h2 id="add-dispatcher-title">Add a dispatcher</h2>
              <p>
                A one-time temporary password will be created after submission.
                Locate Now does not send it by email.
              </p>
            </div>
          </div>
          <form className="wp-inline-form" onSubmit={createDispatcher}>
            <label>
              <span>Full name</span>
              <input
                autoComplete="name"
                minLength={2}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Jordan Lee"
                required
                type="text"
                value={fullName}
              />
            </label>
            <label>
              <span>Work email</span>
              <input
                autoCapitalize="none"
                autoComplete="email"
                inputMode="email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="jordan@company.com"
                required
                type="email"
                value={email}
              />
            </label>
            <button className="primary-action" disabled={submitting} type="submit">
              {submitting ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="is-spinning"
                  size={18}
                />
              ) : (
                <Plus aria-hidden="true" size={18} />
              )}
              {submitting ? "Creating account…" : "Create dispatcher"}
            </button>
          </form>
        </section>
      )}

      {error && (
        <div className="wp-alert" role="alert">
          <AlertCircle aria-hidden="true" size={20} />
          <div>
            <strong>Team action needs attention</strong>
            <span>{error}</span>
          </div>
          {errorCode === "DISPATCH_USER_LIMIT_REACHED" ? (
            <Link className="secondary-action compact" href="/dashboard/billing">
              Review plan
            </Link>
          ) : (
            <button
              className="secondary-action compact"
              onClick={() => void loadTeam()}
              type="button"
            >
              Try again
            </button>
          )}
        </div>
      )}

      <section className="wp-data-card" aria-labelledby="team-list-title">
        <div className="wp-data-heading">
          <div>
            <h2 id="team-list-title">Workspace access</h2>
            <p>Administrators and dispatch users with access to this company.</p>
          </div>
          <button
            aria-label="Refresh team members"
            className="icon-button"
            disabled={refreshing}
            onClick={() => void loadTeam()}
            type="button"
          >
            <RefreshCw
              aria-hidden="true"
              className={refreshing ? "is-spinning" : undefined}
              size={18}
            />
          </button>
        </div>

        {loading ? (
          <div className="wp-loading-list" aria-label="Loading team members">
            <span />
            <span />
            <span />
          </div>
        ) : team.length ? (
          <div className="wp-table-scroll">
            <table className="wp-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last sign-in</th>
                  <th scope="col">Added</th>
                </tr>
              </thead>
              <tbody>
                {team.map((member) => (
                  <tr key={member.id}>
                    <td data-label="Member">
                      <span className="wp-person-cell">
                        <span aria-hidden="true">
                          {member.fullName.slice(0, 1).toUpperCase()}
                        </span>
                        <span>
                          <strong>{member.fullName}</strong>
                          <small>{member.email}</small>
                        </span>
                      </span>
                    </td>
                    <td data-label="Role">
                      <span className="wp-role-badge">
                        {member.role === "COMPANY_ADMIN"
                          ? "Administrator"
                          : "Dispatcher"}
                      </span>
                    </td>
                    <td data-label="Status">
                      <span
                        className={`wp-status-badge ${
                          member.status === "ACTIVE" ? "is-active" : "is-suspended"
                        }`}
                      >
                        <i aria-hidden="true" />
                        {member.mustChangePassword
                          ? "First login due"
                          : member.status.toLowerCase()}
                      </span>
                    </td>
                    <td data-label="Last sign-in">{formatDate(member.lastLoginAt)}</td>
                    <td data-label="Added">
                      {formatDate(member.invitedAt ?? member.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="wp-empty-state">
            <Users aria-hidden="true" size={26} />
            <h3>No team members returned</h3>
            <p>Add a dispatcher to separate day-to-day access from administration.</p>
          </div>
        )}
      </section>
    </section>
  );
}
