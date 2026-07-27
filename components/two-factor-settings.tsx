"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Check,
  Clipboard,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

type StatusData = {
  enabled: boolean;
  available: boolean;
};

type SetupData = {
  secret: string;
  uri: string;
};

type RecoveryData = {
  recoveryCodes: string[];
};

type ApiEnvelope<T> =
  | T
  | { ok: true; data: T }
  | { ok: false; error: { message: string; code?: string } };

type Stage =
  | "overview"
  | "reauth"
  | "setup"
  | "recovery"
  | "disable";

function unwrap<T>(payload: ApiEnvelope<T>, response: Response): T {
  if (
    payload &&
    typeof payload === "object" &&
    "ok" in payload
  ) {
    if (!payload.ok) throw new Error(payload.error.message);
    return payload.data;
  }
  if (!response.ok) throw new Error("The security request could not be completed.");
  return payload as T;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/auth/2fa/${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | null;
  if (!payload) {
    throw new Error(
      response.ok
        ? "The security service returned an unexpected response."
        : "The security request could not be completed.",
    );
  }
  const hasEnvelopeShape =
    typeof payload === "object" && payload !== null && "ok" in payload;
  if (!response.ok && !hasEnvelopeShape) {
    const fallback = payload as { message?: string };
    throw new Error(fallback.message ?? "The security request could not be completed.");
  }
  return unwrap(payload, response);
}

function normalizedCode(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export function TwoFactorSettings() {
  const [status, setStatus] = useState<StatusData | null>(null);
  const [stage, setStage] = useState<Stage>("overview");
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [verificationCode, setVerificationCode] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);

  const loadStatus = useCallback(async () => {
    setBusy("status");
    setError("");
    try {
      const result = await request<StatusData>("status");
      setStatus(result);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Two-factor status could not be loaded.",
      );
    } finally {
      setBusy("");
    }
  }, []);

  useEffect(() => {
    // Initial synchronization with the authenticated security API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (stage !== "overview") panelRef.current?.focus();
  }, [stage]);

  function clearTransientSetup() {
    setSetup(null);
    setRecoveryCodes([]);
    setVerificationCode("");
    setSetupPassword("");
    setDisablePassword("");
    setDisableCode("");
    setShowSecret(false);
    setShowSetupPassword(false);
    setShowPassword(false);
    setCopied("");
  }

  function returnToOverview() {
    clearTransientSetup();
    setStage("overview");
    setError("");
  }

  async function beginSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setupPassword) return;
    setBusy("setup");
    setError("");
    setMessage("");
    clearTransientSetup();
    try {
      const result = await request<SetupData>("setup", {
        method: "POST",
        body: JSON.stringify({ password: setupPassword }),
      });
      setSetupPassword("");
      setShowSetupPassword(false);
      setSetup(result);
      setStage("setup");
    } catch (setupError) {
      setError(
        setupError instanceof Error
          ? setupError.message
          : "Two-factor setup could not be started.",
      );
    } finally {
      setBusy("");
    }
  }

  async function confirmSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = normalizedCode(verificationCode);
    if (!code) return;

    setBusy("confirm");
    setError("");
    try {
      const result = await request<RecoveryData>("confirm", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      setRecoveryCodes(result.recoveryCodes);
      setSetup(null);
      setVerificationCode("");
      setStatus((current) => ({
        available: current?.available ?? true,
        enabled: true,
      }));
      setStage("recovery");
    } catch (confirmError) {
      setError(
        confirmError instanceof Error
          ? confirmError.message
          : "That authentication code could not be verified.",
      );
    } finally {
      setBusy("");
    }
  }

  async function disableTwoFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = normalizedCode(disableCode);
    if (!disablePassword || !code) return;

    setBusy("disable");
    setError("");
    setMessage("");
    try {
      const result = await request<{ signedOut?: boolean }>("disable", {
        method: "POST",
        body: JSON.stringify({ password: disablePassword, code }),
      });
      if (result.signedOut) {
        clearTransientSetup();
        window.location.assign("/login?reason=security-updated");
        return;
      }
      setStatus((current) => ({
        available: current?.available ?? true,
        enabled: false,
      }));
      returnToOverview();
      setMessage("Two-factor authentication has been disabled.");
    } catch (disableError) {
      setError(
        disableError instanceof Error
          ? disableError.message
          : "Two-factor authentication could not be disabled.",
      );
    } finally {
      setBusy("");
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 2_000);
    } catch {
      setError("Clipboard access was blocked. Select and copy the value manually.");
    }
  }

  function downloadRecoveryCodes() {
    const contents = [
      "Locate Now recovery codes",
      "Store these in a secure password manager. Each code can be used only once.",
      "",
      ...recoveryCodes,
      "",
      `Downloaded: ${new Date().toISOString()}`,
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([contents], { type: "text/plain;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "locate-now-recovery-codes.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (busy === "status" && !status) {
    return (
      <section className="two-factor-card" aria-busy="true" aria-label="Loading two-factor settings">
        <div className="two-factor-loading">
          <LoaderCircle className="is-spinning" aria-hidden="true" size={22} />
          <div>
            <strong>Checking account protection</strong>
            <span>Loading your two-factor status…</span>
          </div>
        </div>
      </section>
    );
  }

  if (!status) {
    return (
      <section className="two-factor-card">
        <div className="two-factor-unavailable" role="alert">
          <AlertCircle aria-hidden="true" size={23} />
          <div>
            <h2>Security status is unavailable</h2>
            <p>{error || "Try again to check your account protection."}</p>
          </div>
          <button className="two-factor-secondary" onClick={loadStatus} type="button">
            <RefreshCw aria-hidden="true" size={17} />
            Try again
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="two-factor-card">
      <div className="two-factor-summary">
        <span
          className={`two-factor-status-icon ${
            status.enabled ? "is-enabled" : "is-disabled"
          }`}
          aria-hidden="true"
        >
          {status.enabled ? <ShieldCheck size={25} /> : <ShieldOff size={25} />}
        </span>
        <div>
          <span
            className={`two-factor-badge ${
              status.enabled ? "is-enabled" : "is-disabled"
            }`}
          >
            <i aria-hidden="true" />
            {status.enabled ? "Enabled" : "Not enabled"}
          </span>
          <h2>
            {status.enabled
              ? "Your account has an extra verification step."
              : "Protect your account beyond the password."}
          </h2>
          <p>
            {status.enabled
              ? "A valid authenticator or recovery code is required during protected sign-in."
              : "Use any standards-based authenticator app to generate a rotating verification code."}
          </p>
        </div>
        {stage === "overview" && (
          <div className="two-factor-summary-action">
            {status.enabled ? (
              <button
                className="two-factor-danger"
                onClick={() => {
                  setError("");
                  setMessage("");
                  setStage("disable");
                }}
                type="button"
              >
                <ShieldOff aria-hidden="true" size={17} />
                Disable
              </button>
            ) : (
              <button
                className="two-factor-primary"
                disabled={!status.available || busy === "setup"}
                onClick={() => {
                  setError("");
                  setMessage("");
                  setStage("reauth");
                }}
                type="button"
              >
                {busy === "setup" ? (
                  <LoaderCircle
                    className="is-spinning"
                    aria-hidden="true"
                    size={17}
                  />
                ) : (
                  <Smartphone aria-hidden="true" size={17} />
                )}
                {busy === "setup" ? "Preparing…" : "Set up authenticator"}
              </button>
            )}
          </div>
        )}
      </div>

      {!status.available && !status.enabled && (
        <div className="two-factor-notice" role="status">
          <LockKeyhole aria-hidden="true" size={18} />
          <div>
            <strong>Authenticator setup is not available</strong>
            <span>
              The security service is not configured for this deployment. Contact
              the system administrator before relying on two-factor protection.
            </span>
          </div>
        </div>
      )}

      {message && (
        <div className="two-factor-success" role="status">
          <Check aria-hidden="true" size={18} />
          <span>{message}</span>
          <button
            aria-label="Dismiss confirmation"
            onClick={() => setMessage("")}
            type="button"
          >
            <X aria-hidden="true" size={17} />
          </button>
        </div>
      )}

      {error && (
        <div className="two-factor-error" role="alert">
          <AlertCircle aria-hidden="true" size={18} />
          <span>{error}</span>
          <button
            aria-label="Dismiss error"
            onClick={() => setError("")}
            type="button"
          >
            <X aria-hidden="true" size={17} />
          </button>
        </div>
      )}

      {stage === "reauth" && !status.enabled && (
        <div
          className="two-factor-panel two-factor-disable"
          ref={panelRef}
          tabIndex={-1}
          aria-labelledby="two-factor-reauth-title"
        >
          <div className="two-factor-step-heading">
            <span>
              <LockKeyhole aria-hidden="true" size={18} />
            </span>
            <div>
              <h3 id="two-factor-reauth-title">
                Confirm it is really you
              </h3>
              <p>
                Enter your current password before Locate Now creates an
                authenticator secret for this account.
              </p>
            </div>
          </div>
          <form
            className="two-factor-disable-form"
            onSubmit={beginSetup}
          >
            <label htmlFor="setup-current-password">
              Current password
              <span className="two-factor-password">
                <input
                  autoComplete="current-password"
                  id="setup-current-password"
                  maxLength={128}
                  onChange={(event) =>
                    setSetupPassword(event.target.value)
                  }
                  required
                  type={showSetupPassword ? "text" : "password"}
                  value={setupPassword}
                />
                <button
                  aria-label={
                    showSetupPassword
                      ? "Hide password"
                      : "Show password"
                  }
                  aria-pressed={showSetupPassword}
                  onClick={() =>
                    setShowSetupPassword((visible) => !visible)
                  }
                  type="button"
                >
                  {showSetupPassword ? (
                    <EyeOff aria-hidden="true" size={17} />
                  ) : (
                    <Eye aria-hidden="true" size={17} />
                  )}
                </button>
              </span>
            </label>
            <div className="two-factor-disable-actions">
              <button
                className="two-factor-secondary"
                onClick={returnToOverview}
                type="button"
              >
                Cancel
              </button>
              <button
                className="two-factor-primary"
                disabled={busy === "setup"}
                type="submit"
              >
                {busy === "setup" ? (
                  <LoaderCircle
                    className="is-spinning"
                    aria-hidden="true"
                    size={17}
                  />
                ) : (
                  <Smartphone aria-hidden="true" size={17} />
                )}
                {busy === "setup" ? "Verifying…" : "Continue to setup"}
              </button>
            </div>
          </form>
        </div>
      )}

      {stage === "setup" && setup && (
        <div
          className="two-factor-panel"
          ref={panelRef}
          tabIndex={-1}
          aria-labelledby="two-factor-setup-title"
        >
          <div className="two-factor-step-heading">
            <span>1</span>
            <div>
              <h3 id="two-factor-setup-title">Connect your authenticator</h3>
              <p>
                Scan this QR code in your authenticator app, then enter the
                current six-digit code to confirm setup.
              </p>
            </div>
          </div>

          <div className="two-factor-setup-grid">
            <div className="two-factor-qr">
              <QRCodeSVG
                bgColor="#ffffff"
                fgColor="#062f2e"
                includeMargin
                level="M"
                size={192}
                title="Locate Now authenticator setup QR code"
                value={setup.uri}
              />
              <small>Authenticator app setup</small>
            </div>

            <div className="two-factor-manual">
              <div>
                <Smartphone aria-hidden="true" size={19} />
                <span>
                  <strong>Cannot scan the code?</strong>
                  <small>Enter the setup key manually in your app.</small>
                </span>
              </div>
              <button
                className="two-factor-text-action"
                onClick={() => setShowSecret((visible) => !visible)}
                type="button"
                aria-expanded={showSecret}
              >
                {showSecret ? (
                  <EyeOff aria-hidden="true" size={17} />
                ) : (
                  <Eye aria-hidden="true" size={17} />
                )}
                {showSecret ? "Hide setup key" : "Show setup key"}
              </button>
              {showSecret && (
                <div className="two-factor-secret">
                  <code>{setup.secret}</code>
                  <button
                    aria-label="Copy authenticator setup key"
                    onClick={() => copyText(setup.secret, "secret")}
                    type="button"
                  >
                    {copied === "secret" ? (
                      <Check aria-hidden="true" size={17} />
                    ) : (
                      <Clipboard aria-hidden="true" size={17} />
                    )}
                    {copied === "secret" ? "Copied" : "Copy"}
                  </button>
                </div>
              )}

              <form className="two-factor-code-form" onSubmit={confirmSetup}>
                <label htmlFor="two-factor-code">
                  Verification code
                  <input
                    autoComplete="one-time-code"
                    id="two-factor-code"
                    inputMode="numeric"
                    maxLength={8}
                    onChange={(event) => setVerificationCode(event.target.value)}
                    pattern="[0-9 ]{6,8}"
                    placeholder="000 000"
                    required
                    value={verificationCode}
                  />
                </label>
                <button
                  className="two-factor-primary"
                  disabled={busy === "confirm"}
                  type="submit"
                >
                  {busy === "confirm" ? (
                    <LoaderCircle
                      className="is-spinning"
                      aria-hidden="true"
                      size={17}
                    />
                  ) : (
                    <Check aria-hidden="true" size={17} />
                  )}
                  {busy === "confirm" ? "Verifying…" : "Verify and enable"}
                </button>
              </form>
            </div>
          </div>

          <button className="two-factor-cancel" onClick={returnToOverview} type="button">
            Cancel setup
          </button>
        </div>
      )}

      {stage === "recovery" && recoveryCodes.length > 0 && (
        <div
          className="two-factor-panel two-factor-recovery"
          ref={panelRef}
          tabIndex={-1}
          aria-labelledby="recovery-title"
        >
          <div className="two-factor-step-heading">
            <span>
              <Check aria-hidden="true" size={17} />
            </span>
            <div>
              <h3 id="recovery-title">Save your recovery codes now</h3>
              <p>
                Each code works once if you lose access to your authenticator.
                They will not be displayed again after you leave this step.
              </p>
            </div>
          </div>

          <ol className="two-factor-recovery-grid" aria-label="One-time recovery codes">
            {recoveryCodes.map((code) => (
              <li key={code}>
                <code>{code}</code>
              </li>
            ))}
          </ol>

          <div className="two-factor-recovery-actions">
            <button
              className="two-factor-secondary"
              onClick={() => copyText(recoveryCodes.join("\n"), "recovery")}
              type="button"
            >
              {copied === "recovery" ? (
                <Check aria-hidden="true" size={17} />
              ) : (
                <Clipboard aria-hidden="true" size={17} />
              )}
              {copied === "recovery" ? "Copied all" : "Copy all"}
            </button>
            <button
              className="two-factor-secondary"
              onClick={downloadRecoveryCodes}
              type="button"
            >
              <Download aria-hidden="true" size={17} />
              Download .txt
            </button>
            <button className="two-factor-primary" onClick={returnToOverview} type="button">
              <Check aria-hidden="true" size={17} />
              I saved my codes
            </button>
          </div>
        </div>
      )}

      {stage === "disable" && status.enabled && (
        <div
          className="two-factor-panel two-factor-disable"
          ref={panelRef}
          tabIndex={-1}
          aria-labelledby="disable-title"
        >
          <div className="two-factor-step-heading">
            <span>
              <ShieldOff aria-hidden="true" size={19} />
            </span>
            <div>
              <h3 id="disable-title">Disable two-factor authentication?</h3>
              <p>
                Your account will return to password-only protection. Confirm
                with your password and a current authenticator or recovery code.
              </p>
            </div>
          </div>

          <form className="two-factor-disable-form" onSubmit={disableTwoFactor}>
            <label htmlFor="disable-password">
              Current password
              <span className="two-factor-password">
                <input
                  autoComplete="current-password"
                  id="disable-password"
                  onChange={(event) => setDisablePassword(event.target.value)}
                  required
                  type={showPassword ? "text" : "password"}
                  value={disablePassword}
                />
                <button
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                  type="button"
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" size={17} />
                  ) : (
                    <Eye aria-hidden="true" size={17} />
                  )}
                </button>
              </span>
            </label>
            <label htmlFor="disable-code">
              Authenticator or recovery code
              <input
                autoCapitalize="characters"
                autoComplete="one-time-code"
                id="disable-code"
                maxLength={64}
                onChange={(event) => setDisableCode(event.target.value)}
                placeholder="Enter code"
                required
                spellCheck={false}
                value={disableCode}
              />
            </label>
            <div className="two-factor-disable-actions">
              <button
                className="two-factor-secondary"
                onClick={returnToOverview}
                type="button"
              >
                Keep enabled
              </button>
              <button
                className="two-factor-danger"
                disabled={busy === "disable"}
                type="submit"
              >
                {busy === "disable" ? (
                  <LoaderCircle
                    className="is-spinning"
                    aria-hidden="true"
                    size={17}
                  />
                ) : (
                  <ShieldOff aria-hidden="true" size={17} />
                )}
                {busy === "disable" ? "Disabling…" : "Disable protection"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="two-factor-footnote">
        <KeyRound aria-hidden="true" size={17} />
        <span>
          Authenticator codes are time-based. Locate Now never asks for a code
          by email, chat, or phone.
        </span>
      </div>
    </section>
  );
}
