"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  MailCheck,
} from "lucide-react";
import styles from "./password-reset.module.css";

type ApiPayload = {
  data?: { message?: string };
  error?: { message?: string };
};

function responseMessage(
  payload: ApiPayload | null,
  fallback: string,
): string {
  return payload?.data?.message ?? payload?.error?.message ?? fallback;
}

export function PasswordResetRequestForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const email = String(new FormData(form).get("email") ?? "")
      .trim()
      .toLowerCase();

    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const payload = (await response
        .json()
        .catch(() => null)) as ApiPayload | null;
      if (!response.ok) {
        throw new Error(
          responseMessage(
            payload,
            "We could not process this request. Wait a moment and try again.",
          ),
        );
      }
      setComplete(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "We could not process this request. Wait a moment and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (complete) {
    return (
      <div className={styles.success} role="status">
        <span className={styles.successIcon} aria-hidden="true">
          <MailCheck size={24} strokeWidth={1.9} />
        </span>
        <div>
          <h2>Check your inbox</h2>
          <p>
            If an active account matches that email, a secure reset link is
            on its way. It remains valid for 30 minutes.
          </p>
        </div>
        <Link className={styles.primaryLink} href="/login">
          Return to login
          <ArrowRight aria-hidden="true" size={18} />
        </Link>
      </div>
    );
  }

  return (
    <form
      aria-busy={isSubmitting}
      className={styles.form}
      onSubmit={handleSubmit}
    >
      <label className={styles.field}>
        <span>Work email</span>
        <input
          aria-describedby="reset-email-help"
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          name="email"
          placeholder="you@company.com"
          required
          type="email"
        />
        <small id="reset-email-help">
          Use the email connected to your Locate Now account.
        </small>
      </label>

      {error && (
        <div className={styles.error} role="alert">
          <LockKeyhole aria-hidden="true" size={18} />
          <span>{error}</span>
        </div>
      )}

      <button
        className={styles.primaryButton}
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle
              aria-hidden="true"
              className={styles.spinner}
              size={18}
            />
            Sending secure link…
          </>
        ) : (
          <>
            Send reset link
            <ArrowRight aria-hidden="true" size={18} />
          </>
        )}
      </button>

      <p className={styles.formFootnote}>
        Remembered your password? <Link href="/login">Return to login</Link>
      </p>
    </form>
  );
}

type PasswordResetConfirmState =
  | "reading"
  | "ready"
  | "invalid"
  | "complete";

function passwordResetTokenFromFragment(): string {
  if (typeof window === "undefined") return "";
  const fragment = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  return new URLSearchParams(fragment).get("token")?.trim() ?? "";
}

export function PasswordResetConfirmForm() {
  const tokenRef = useRef("");
  const [state, setState] =
    useState<PasswordResetConfirmState>("reading");
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = passwordResetTokenFromFragment();

      // Remove the bearer token before rendering the password form or making
      // any request. Dropping the full query string also scrubs legacy links
      // from the current history entry.
      window.history.replaceState({}, "", window.location.pathname);
      await Promise.resolve();
      if (cancelled) return;

      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
        tokenRef.current = "";
        setState("invalid");
        return;
      }
      tokenRef.current = token;
      setState("ready");
    })();
    return () => {
      cancelled = true;
      tokenRef.current = "";
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const token = tokenRef.current;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setState("invalid");
      return;
    }
    const data = new FormData(form);
    const password = String(data.get("password") ?? "");
    const confirmation = String(data.get("confirmation") ?? "");
    if (password !== confirmation) {
      setError("The passwords do not match. Enter the same password twice.");
      return;
    }
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
      setError(
        "Use 12 or more characters with uppercase, lowercase, and a number.",
      );
      return;
    }

    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const payload = (await response
        .json()
        .catch(() => null)) as ApiPayload | null;
      if (!response.ok) {
        throw new Error(
          responseMessage(
            payload,
            "This password reset link is invalid or has expired. Request a new link.",
          ),
        );
      }

      tokenRef.current = "";
      setState("complete");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "We could not update your password. Request a new link and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (state === "reading") {
    return (
      <div
        aria-busy="true"
        aria-live="polite"
        className={styles.success}
        role="status"
      >
        <span className={styles.successIcon} aria-hidden="true">
          <LoaderCircle className={styles.spinner} size={24} />
        </span>
        <div>
          <h2>Securing reset link</h2>
          <p>Preparing the password form without exposing your reset tokenâ€¦</p>
        </div>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className={styles.invalid} role="alert">
        <span className={styles.invalidIcon} aria-hidden="true">
          <LockKeyhole size={24} strokeWidth={1.9} />
        </span>
        <div>
          <h2>This reset link is unavailable</h2>
          <p>
            It may be incomplete or expired. Request a new secure link to
            continue.
          </p>
        </div>
        <Link className={styles.primaryLink} href="/forgot-password">
          Request a new link
          <ArrowRight aria-hidden="true" size={18} />
        </Link>
      </div>
    );
  }

  if (state === "complete") {
    return (
      <div className={styles.success} role="status">
        <span className={styles.successIcon} aria-hidden="true">
          <CheckCircle2 size={24} strokeWidth={1.9} />
        </span>
        <div>
          <h2>Password updated</h2>
          <p>
            Your old sessions have been revoked. Sign in with your new
            password on each device.
          </p>
        </div>
        <Link className={styles.primaryLink} href="/login">
          Continue to login
          <ArrowRight aria-hidden="true" size={18} />
        </Link>
      </div>
    );
  }

  return (
    <form
      aria-busy={isSubmitting}
      className={styles.form}
      onSubmit={handleSubmit}
    >
      <label className={styles.field}>
        <span>New password</span>
        <span className={styles.passwordControl}>
          <input
            aria-describedby="new-password-help"
            autoComplete="new-password"
            maxLength={128}
            minLength={12}
            name="password"
            placeholder="At least 12 characters"
            required
            type={showPasswords ? "text" : "password"}
          />
          <button
            aria-label={
              showPasswords ? "Hide both passwords" : "Show both passwords"
            }
            aria-pressed={showPasswords}
            className={styles.passwordToggle}
            onClick={() => setShowPasswords((visible) => !visible)}
            type="button"
          >
            {showPasswords ? (
              <EyeOff aria-hidden="true" size={19} />
            ) : (
              <Eye aria-hidden="true" size={19} />
            )}
          </button>
        </span>
        <small id="new-password-help">
          Use 12 or more characters with uppercase, lowercase, and a number.
        </small>
      </label>

      <label className={styles.field}>
        <span>Confirm new password</span>
        <input
          autoComplete="new-password"
          maxLength={128}
          minLength={12}
          name="confirmation"
          placeholder="Enter the same password again"
          required
          type={showPasswords ? "text" : "password"}
        />
      </label>

      {error && (
        <div className={styles.error} role="alert">
          <LockKeyhole aria-hidden="true" size={18} />
          <span>{error}</span>
        </div>
      )}

      <button
        className={styles.primaryButton}
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle
              aria-hidden="true"
              className={styles.spinner}
              size={18}
            />
            Updating password…
          </>
        ) : (
          <>
            Update password
            <ArrowRight aria-hidden="true" size={18} />
          </>
        )}
      </button>
    </form>
  );
}
