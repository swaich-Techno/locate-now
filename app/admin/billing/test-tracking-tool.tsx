"use client";

import {
  Check,
  Clipboard,
  ExternalLink,
  Link2,
  LoaderCircle,
  MapPin,
  Radio,
  RotateCcw,
  ShieldCheck,
  Square,
} from "lucide-react";
import {
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { TrackingShareCard } from "@/components/tracking-share-card";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type TestRequest = {
  id: string;
  title: string;
  driverName: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "EXPIRED";
  expiresAt: string;
  consentedAt: string | null;
  lastLocationAt: string | null;
  pingCount: number;
};

type LatestLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
  receivedAt: string;
};

type CreatedTestLink = {
  request: TestRequest;
  trackingUrl: string;
  companyName: string;
  latestLocation?: LatestLocation | null;
};

type MonitorPayload = {
  request: TestRequest;
  latestLocation: LatestLocation | null;
};

type TestForm = {
  driverName: string;
  driverPhone: string;
  vehicleLabel: string;
  title: string;
  expiresInMinutes: string;
};

const INITIAL_FORM: TestForm = {
  driverName: "Test Driver",
  driverPhone: "",
  vehicleLabel: "QA-001",
  title: "Live location test",
  expiresInMinutes: "60",
};

async function testTrackingRequest<T>(
  path = "",
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/admin/test-tracking-links${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | null;
  if (!response.ok || !payload?.ok) {
    throw new Error(
      payload && !payload.ok
        ? payload.error.message
        : `The test link service returned ${response.status}.`,
    );
  }
  return payload.data;
}

function formatDateTime(value?: string | null) {
  if (!value) return "Not yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not yet";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function requestStatus(request: TestRequest) {
  if (request.status !== "ACTIVE") {
    return {
      label:
        request.status === "COMPLETED"
          ? "Test ended"
          : request.status.toLowerCase(),
      tone: "is-ended",
      detail: "This link no longer accepts location updates.",
    };
  }
  if (request.pingCount > 0) {
    return {
      label: "Location received",
      tone: "is-sharing",
      detail: `${request.pingCount} secure update${request.pingCount === 1 ? "" : "s"} received.`,
    };
  }
  if (request.consentedAt) {
    return {
      label: "Driver connected",
      tone: "is-connected",
      detail: "The driver has opened the session. Waiting for a GPS update.",
    };
  }
  return {
    label: "Awaiting driver",
    tone: "is-waiting",
    detail: "Send the link or QR code, then watch this status update.",
  };
}

export function AdminTestTrackingTool() {
  const [form, setForm] = useState<TestForm>(INITIAL_FORM);
  const [created, setCreated] = useState<CreatedTestLink | null>(null);
  const [busy, setBusy] = useState<"create" | "end" | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const driverNameRef = useRef<HTMLInputElement>(null);

  const status = useMemo(
    () => (created ? requestStatus(created.request) : null),
    [created],
  );
  const activeRequestId = created?.request.id;
  const activeRequestStatus = created?.request.status;
  const formLocked = Boolean(created) || Boolean(busy);

  useEffect(() => {
    if (!activeRequestId || activeRequestStatus !== "ACTIVE") return;

    let active = true;
    const refresh = async () => {
      try {
        const data = await testTrackingRequest<MonitorPayload>(
          `?id=${encodeURIComponent(activeRequestId)}`,
        );
        if (!active) return;
        setCreated((current) =>
          current
            ? {
                ...current,
                request: data.request,
                latestLocation: data.latestLocation,
              }
            : current,
        );
      } catch {
        // A temporary polling failure should not hide the one-time share link.
      }
    };

    const interval = window.setInterval(() => void refresh(), 5_000);
    void refresh();
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeRequestId, activeRequestStatus]);

  const updateField = (field: keyof TestForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const createLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (created || busy) return;
    setError("");
    setNotice("");

    if (form.driverName.trim().length < 2) {
      setError("Enter a driver name with at least two characters.");
      driverNameRef.current?.focus();
      return;
    }

    setBusy("create");
    try {
      const data = await testTrackingRequest<CreatedTestLink>("", {
        method: "POST",
        body: JSON.stringify({
          driverName: form.driverName.trim(),
          driverPhone: form.driverPhone.trim() || undefined,
          vehicleLabel: form.vehicleLabel.trim() || undefined,
          title: form.title.trim() || undefined,
          expiresInMinutes: Number(form.expiresInMinutes),
        }),
      });
      setCreated(data);
      setNotice("Secure test link created. It is ready to share.");
      window.setTimeout(() => resultHeadingRef.current?.focus(), 0);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The test link could not be created.",
      );
    } finally {
      setBusy("");
    }
  };

  const copyLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.trackingUrl);
      setNotice("Tracking link copied to the clipboard.");
    } catch {
      setNotice("Select the link and copy it manually.");
    }
  };

  const endTest = async () => {
    if (!created || created.request.status !== "ACTIVE") return;
    setBusy("end");
    setError("");
    try {
      const data = await testTrackingRequest<MonitorPayload>("", {
        method: "PATCH",
        body: JSON.stringify({
          id: created.request.id,
          action: "COMPLETE",
        }),
      });
      setCreated((current) =>
        current
          ? {
              ...current,
              request: data.request,
              latestLocation:
                data.latestLocation ?? current.latestLocation ?? null,
            }
          : current,
      );
      setNotice("Test ended. The driver link is now closed.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The test could not be ended.",
      );
    } finally {
      setBusy("");
    }
  };

  const reset = () => {
    setCreated(null);
    setForm(INITIAL_FORM);
    setError("");
    setNotice("");
    window.setTimeout(() => driverNameRef.current?.focus(), 0);
  };

  return (
    <section
      className="ln-admin-section ln-admin-test-tracking"
      id="test-tracking"
    >
      <div className="ln-admin-section-heading">
        <div>
          <p className="ln-admin-eyebrow">Driver testing</p>
          <h2>Create a live location test link</h2>
          <p>
            Exercise the real consent, GPS, and tracking flow in an isolated
            QA workspace without using a customer request allowance.
          </p>
        </div>
        <span className="ln-admin-test-badge">
          <Radio size={14} aria-hidden="true" />
          Sandbox
        </span>
      </div>

      <div className="ln-admin-test-grid">
        <article className="ln-admin-card ln-admin-test-form-card">
          <div className="ln-admin-card-title">
            <div>
              <h3>Driver assignment</h3>
              <p>Links expire automatically and cannot be recovered later.</p>
            </div>
            <span className="ln-admin-operation-icon">
              <Link2 size={19} aria-hidden="true" />
            </span>
          </div>

          <div className="ln-admin-callout">
            <ShieldCheck size={20} aria-hidden="true" />
            <p>
              This creates a real HTTPS location-sharing session. The driver
              chooses when sharing starts and can end it at any time.
            </p>
          </div>

          <form className="ln-admin-test-form" onSubmit={createLink}>
            <div className="ln-admin-test-fields">
              <label className="ln-admin-field">
                <span>Driver name</span>
                <input
                  autoComplete="name"
                  disabled={formLocked}
                  maxLength={100}
                  onChange={(event) =>
                    updateField("driverName", event.currentTarget.value)
                  }
                  ref={driverNameRef}
                  required
                  value={form.driverName}
                />
              </label>
              <label className="ln-admin-field">
                <span>Phone (optional)</span>
                <input
                  autoComplete="tel"
                  disabled={formLocked}
                  inputMode="tel"
                  maxLength={32}
                  onChange={(event) =>
                    updateField("driverPhone", event.currentTarget.value)
                  }
                  placeholder="+1 555 010 0200"
                  type="tel"
                  value={form.driverPhone}
                />
              </label>
              <label className="ln-admin-field">
                <span>Vehicle / unit</span>
                <input
                  disabled={formLocked}
                  maxLength={60}
                  onChange={(event) =>
                    updateField("vehicleLabel", event.currentTarget.value)
                  }
                  value={form.vehicleLabel}
                />
              </label>
              <label className="ln-admin-field">
                <span>Expires after</span>
                <select
                  disabled={formLocked}
                  onChange={(event) =>
                    updateField(
                      "expiresInMinutes",
                      event.currentTarget.value,
                    )
                  }
                  value={form.expiresInMinutes}
                >
                  <option value="15">15 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="240">4 hours</option>
                  <option value="1440">24 hours</option>
                </select>
              </label>
              <label className="ln-admin-field is-wide">
                <span>Assignment label</span>
                <input
                  disabled={formLocked}
                  maxLength={140}
                  onChange={(event) =>
                    updateField("title", event.currentTarget.value)
                  }
                  value={form.title}
                />
                <small>
                  The driver sees this label and “Locate Now Test Workspace.”
                </small>
              </label>
            </div>

            {error ? (
              <div className="ln-admin-test-error" role="alert">
                {error}
              </div>
            ) : null}

            <button
              className="ln-admin-button is-primary ln-admin-test-submit"
              disabled={formLocked}
              type="submit"
            >
              {busy === "create" ? (
                <>
                  <LoaderCircle
                    className="ln-admin-spinner"
                    size={17}
                    aria-hidden="true"
                  />
                  Creating secure link
                </>
              ) : (
                <>
                  <MapPin size={17} aria-hidden="true" />
                  Create test link
                </>
              )}
            </button>
          </form>
        </article>

        <article
          className={`ln-admin-card ln-admin-test-result ${
            created ? "has-link" : ""
          }`}
        >
          {created ? (
            <>
              <div className="ln-admin-test-result-head">
                <div>
                  <span className="ln-admin-test-ready">
                    <Check size={14} aria-hidden="true" />
                    Ready to send
                  </span>
                  <h3 ref={resultHeadingRef} tabIndex={-1}>
                    {created.request.title}
                  </h3>
                  <p>
                    {created.companyName} · Expires{" "}
                    {formatDateTime(created.request.expiresAt)}
                  </p>
                </div>
                <span
                  className={`ln-admin-test-status ${status?.tone ?? ""}`}
                >
                  <i aria-hidden="true" />
                  {status?.label}
                </span>
              </div>

              <p className="ln-admin-test-status-detail">{status?.detail}</p>

              <label className="ln-admin-test-copy">
                <span>One-time secure link</span>
                <div>
                  <input
                    onFocus={(event) => event.currentTarget.select()}
                    readOnly
                    value={created.trackingUrl}
                  />
                  <button
                    aria-label="Copy tracking link"
                    onClick={() => void copyLink()}
                    type="button"
                  >
                    <Clipboard size={17} aria-hidden="true" />
                    Copy
                  </button>
                </div>
              </label>

              <TrackingShareCard url={created.trackingUrl} />

              <div className="ln-admin-test-monitor">
                <div>
                  <span>Driver</span>
                  <strong>{created.request.driverName}</strong>
                </div>
                <div>
                  <span>Updates</span>
                  <strong>{created.request.pingCount}</strong>
                </div>
                <div>
                  <span>Last location</span>
                  <strong>
                    {formatDateTime(created.request.lastLocationAt)}
                  </strong>
                </div>
              </div>

              <div className="ln-admin-test-actions">
                <a
                  className="ln-admin-button is-primary"
                  href={created.trackingUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  <ExternalLink size={17} aria-hidden="true" />
                  Open driver view
                </a>
                {created.latestLocation ? (
                  <a
                    className="ln-admin-button is-secondary"
                    href={`https://www.google.com/maps?q=${created.latestLocation.latitude},${created.latestLocation.longitude}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <MapPin size={17} aria-hidden="true" />
                    Open map
                  </a>
                ) : null}
                {created.request.status === "ACTIVE" ? (
                  <button
                    className="ln-admin-button is-danger"
                    disabled={Boolean(busy)}
                    onClick={() => void endTest()}
                    type="button"
                  >
                    {busy === "end" ? (
                      <LoaderCircle
                        className="ln-admin-spinner"
                        size={17}
                        aria-hidden="true"
                      />
                    ) : (
                      <Square size={15} aria-hidden="true" />
                    )}
                    End test
                  </button>
                ) : null}
                <button
                  className="ln-admin-button is-ghost"
                  disabled={Boolean(busy)}
                  onClick={reset}
                  type="button"
                >
                  <RotateCcw size={17} aria-hidden="true" />
                  Create another
                </button>
              </div>
              <span className="ln-admin-test-notice" aria-live="polite">
                {notice}
              </span>
            </>
          ) : (
            <div className="ln-admin-test-empty">
              <span>
                <Radio size={28} aria-hidden="true" />
                <i aria-hidden="true" />
              </span>
              <p className="ln-admin-eyebrow">Live test monitor</p>
              <h3>Your secure link will appear here</h3>
              <p>
                Create a link, send it by text or QR code, and this panel will
                show when the driver connects and shares a GPS update.
              </p>
              <ol>
                <li>
                  <strong>1</strong>
                  Send the link to the driver.
                </li>
                <li>
                  <strong>2</strong>
                  The driver approves precise location.
                </li>
                <li>
                  <strong>3</strong>
                  Watch the live status update here.
                </li>
              </ol>
            </div>
          )}
        </article>
      </div>

    </section>
  );
}
