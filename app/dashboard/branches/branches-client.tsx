"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CircleOff,
  Hash,
  LoaderCircle,
  MapPinned,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";

type Branch = {
  id: string;
  name: string;
  code: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: { message: string; code?: string; details?: unknown };
    };

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function BranchesClient({ canCreate }: { canCreate: boolean }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [success, setSuccess] = useState("");

  const loadBranches = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try {
      const response = await fetch("/api/branches", { cache: "no-store" });
      const payload = (await response.json()) as ApiEnvelope<{
        branches: Branch[];
      }>;
      if (!payload.ok) {
        setErrorCode(payload.error.code ?? "");
        throw new Error(payload.error.message);
      }
      setBranches(payload.data.branches);
      setError("");
      setErrorCode("");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Branches could not be loaded.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // This effect starts the initial synchronization with the branch API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadBranches(true);
  }, [loadBranches]);

  const counts = useMemo(
    () => ({
      total: branches.length,
      active: branches.filter((branch) => branch.active).length,
      inactive: branches.filter((branch) => !branch.active).length,
    }),
    [branches],
  );

  function updateCode(value: string) {
    setCode(
      value
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 32),
    );
  }

  async function createBranch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError("");
    setErrorCode("");
    setSuccess("");
    try {
      const response = await fetch("/api/branches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, code }),
      });
      const payload = (await response.json()) as ApiEnvelope<{ branch: Branch }>;
      if (!payload.ok) {
        setErrorCode(payload.error.code ?? "");
        throw new Error(payload.error.message);
      }

      setName("");
      setCode("");
      setShowForm(false);
      setSuccess(`${payload.data.branch.name} is ready for workspace activity.`);
      await loadBranches(true);
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "The branch could not be created.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="workspace workspace-page">
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">OPERATIONAL STRUCTURE</p>
          <h1>Organize work by branch.</h1>
          <p>
            Keep location operations recognizable as your teams expand across
            offices, service areas, and regions.
          </p>
        </div>
        {canCreate && (
          <button
            className="primary-action workspace-page-action"
            onClick={() => setShowForm((visible) => !visible)}
            type="button"
          >
            {showForm ? (
              <X aria-hidden="true" size={18} />
            ) : (
              <Plus aria-hidden="true" size={18} />
            )}
            {showForm ? "Close form" : "Add branch"}
          </button>
        )}
      </div>

      <div className="wp-metric-grid wp-metric-grid-three" aria-label="Branch summary">
        <article className="wp-metric-card">
          <span className="wp-metric-icon">
            <Building2 aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Total branches</small>
            <strong>{counts.total}</strong>
          </div>
        </article>
        <article className="wp-metric-card">
          <span className="wp-metric-icon is-success">
            <CheckCircle2 aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Active</small>
            <strong>{counts.active}</strong>
          </div>
        </article>
        <article className="wp-metric-card">
          <span className="wp-metric-icon is-muted">
            <CircleOff aria-hidden="true" size={19} />
          </span>
          <div>
            <small>Inactive</small>
            <strong>{counts.inactive}</strong>
          </div>
        </article>
      </div>

      {!canCreate && (
        <div className="wp-info-strip">
          <ShieldCheck aria-hidden="true" size={19} />
          <div>
            <strong>Branch creation is administrator-controlled</strong>
            <span>
              You can view the workspace structure. Ask a company administrator
              to add another branch.
            </span>
          </div>
        </div>
      )}

      {showForm && canCreate && (
        <section className="wp-form-card" aria-labelledby="add-branch-title">
          <div className="wp-card-heading">
            <span>
              <MapPinned aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">NEW OPERATING UNIT</p>
              <h2 id="add-branch-title">Add a branch</h2>
              <p>
                Use a short, stable code that your dispatch team will recognize.
              </p>
            </div>
          </div>
          <form className="wp-inline-form" onSubmit={createBranch}>
            <label>
              <span>Branch name</span>
              <input
                autoComplete="organization"
                minLength={2}
                onChange={(event) => setName(event.target.value)}
                placeholder="Los Angeles Operations"
                required
                type="text"
                value={name}
              />
            </label>
            <label>
              <span>Branch code</span>
              <span className="wp-input-with-icon">
                <Hash aria-hidden="true" size={16} />
                <input
                  aria-describedby="branch-code-help"
                  minLength={2}
                  onChange={(event) => updateCode(event.target.value)}
                  pattern="[A-Z0-9][A-Z0-9_-]*"
                  placeholder="LAX"
                  required
                  type="text"
                  value={code}
                />
              </span>
              <small id="branch-code-help">
                Letters, numbers, hyphens, and underscores only.
              </small>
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
              {submitting ? "Creating branch…" : "Create branch"}
            </button>
          </form>
        </section>
      )}

      {success && (
        <div className="wp-success" role="status">
          <CheckCircle2 aria-hidden="true" size={20} />
          <div>
            <strong>Branch created</strong>
            <span>{success}</span>
          </div>
          <button
            aria-label="Dismiss confirmation"
            className="icon-button"
            onClick={() => setSuccess("")}
            type="button"
          >
            <X aria-hidden="true" size={17} />
          </button>
        </div>
      )}

      {error && (
        <div className="wp-alert" role="alert">
          <AlertCircle aria-hidden="true" size={20} />
          <div>
            <strong>Branch action needs attention</strong>
            <span>{error}</span>
          </div>
          {errorCode === "BRANCH_LIMIT_REACHED" ? (
            <Link className="secondary-action compact" href="/dashboard/billing">
              Review plan
            </Link>
          ) : (
            <button
              className="secondary-action compact"
              onClick={() => void loadBranches()}
              type="button"
            >
              Try again
            </button>
          )}
        </div>
      )}

      <section className="wp-data-card" aria-labelledby="branch-list-title">
        <div className="wp-data-heading">
          <div>
            <h2 id="branch-list-title">Company branches</h2>
            <p>Active and historical operating units in this workspace.</p>
          </div>
          <button
            aria-label="Refresh branches"
            className="icon-button"
            disabled={refreshing}
            onClick={() => void loadBranches()}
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
          <div className="wp-loading-list" aria-label="Loading branches">
            <span />
            <span />
            <span />
          </div>
        ) : branches.length ? (
          <div className="wp-table-scroll">
            <table className="wp-table">
              <thead>
                <tr>
                  <th scope="col">Branch</th>
                  <th scope="col">Code</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((branch) => (
                  <tr key={branch.id}>
                    <td data-label="Branch">
                      <span className="wp-branch-cell">
                        <span aria-hidden="true">
                          <Building2 size={17} />
                        </span>
                        <strong>{branch.name}</strong>
                      </span>
                    </td>
                    <td data-label="Code">
                      <code>{branch.code}</code>
                    </td>
                    <td data-label="Status">
                      <span
                        className={`wp-status-badge ${
                          branch.active ? "is-active" : "is-suspended"
                        }`}
                      >
                        <i aria-hidden="true" />
                        {branch.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td data-label="Created">{formatDate(branch.createdAt)}</td>
                    <td data-label="Last updated">{formatDate(branch.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="wp-empty-state">
            <Building2 aria-hidden="true" size={27} />
            <h3>No branches yet</h3>
            <p>
              {canCreate
                ? "Add the first branch when your workspace needs an operating structure."
                : "A company administrator can create the first branch."}
            </p>
          </div>
        )}
      </section>
    </section>
  );
}
