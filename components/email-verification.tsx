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
  LoaderCircle,
  LockKeyhole,
  MailCheck,
  RotateCw,
} from "lucide-react";
import styles from "./password-reset.module.css";

type ApiPayload = {
  data?: {
    message?: string;
    redirectTo?: string;
    signedInAsVerifiedUser?: boolean;
    developmentVerifyUrl?: string;
  };
  error?: { message?: string };
};

type VerificationState =
  | "waiting"
  | "verifying"
  | "verified"
  | "invalid";

function responseMessage(
  payload: ApiPayload | null,
  fallback: string,
): string {
  return payload?.data?.message ?? payload?.error?.message ?? fallback;
}

function verificationTokenFromFragment(): string {
  if (typeof window === "undefined") return "";
  const fragment = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  return new URLSearchParams(fragment).get("token")?.trim() ?? "";
}

export function EmailVerificationClient({
  accountEmail,
  initialVerified,
  nextPath,
}: {
  accountEmail?: string;
  initialVerified: boolean;
  nextPath: string;
}) {
  const [state, setState] = useState<VerificationState>(
    initialVerified ? "verified" : "waiting",
  );
  const [message, setMessage] = useState(
    initialVerified
      ? "Your work email is already verified."
      : "Open the link in your verification email, or request a new one below.",
  );
  const [isResending, setIsResending] = useState(false);
  const [resendComplete, setResendComplete] = useState(false);
  const [resendError, setResendError] = useState("");
  const [signedInAsVerifiedUser, setSignedInAsVerifiedUser] =
    useState(initialVerified && Boolean(accountEmail));
  const statusHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = verificationTokenFromFragment();
      if (!token) return;

      // Remove the bearer token before any navigation, analytics, or error
      // reporting can observe the current URL.
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      await Promise.resolve();
      if (cancelled) return;
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
        setState("invalid");
        setMessage(
          "This verification link is incomplete. Request a new link and try again.",
        );
        return;
      }

      setState("verifying");
      setMessage("Securely verifying your work email…");
      try {
        const response = await fetch(
          "/api/auth/email-verification/consume",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token }),
          },
        );
        const payload = (await response
          .json()
          .catch(() => null)) as ApiPayload | null;
        if (!response.ok) {
          throw new Error(
            responseMessage(
              payload,
              "This verification link is invalid, expired, or already used.",
            ),
          );
        }
        if (cancelled) return;
        setSignedInAsVerifiedUser(
          Boolean(payload?.data?.signedInAsVerifiedUser),
        );
        setMessage(
          payload?.data?.message ?? "Your work email is verified.",
        );
        setState("verified");
      } catch (error) {
        if (cancelled) return;
        setMessage(
          error instanceof Error
            ? error.message
            : "This verification link is invalid, expired, or already used.",
        );
        setState("invalid");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state === "verified" || state === "invalid") {
      statusHeadingRef.current?.focus();
    }
  }, [state]);

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isResending) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const email = accountEmail
      ? undefined
      : String(new FormData(form).get("email") ?? "")
          .trim()
          .toLowerCase();

    setIsResending(true);
    setResendComplete(false);
    setResendError("");
    setMessage("");
    try {
      const response = await fetch(
        "/api/auth/email-verification/resend",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(email ? { email } : {}),
        },
      );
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
      const developmentVerifyUrl =
        payload?.data?.developmentVerifyUrl;
      if (developmentVerifyUrl) {
        window.location.assign(developmentVerifyUrl);
        return;
      }
      setResendComplete(true);
      setResendError("");
      setMessage(
        payload?.data?.message ??
          "If that account needs verification, a new link is on its way.",
      );
    } catch (error) {
      setResendError(
        error instanceof Error
          ? error.message
          : "We could not process this request. Wait a moment and try again.",
      );
    } finally {
      setIsResending(false);
    }
  }

  if (state === "verifying") {
    return (
      <div
        aria-live="polite"
        aria-busy="true"
        className={styles.success}
        role="status"
      >
        <span className={styles.successIcon} aria-hidden="true">
          <LoaderCircle className={styles.spinner} size={24} />
        </span>
        <div>
          <h2>Verifying securely</h2>
          <p>{message}</p>
        </div>
      </div>
    );
  }

  if (state === "verified") {
    return (
      <div className={styles.success} role="status">
        <span className={styles.successIcon} aria-hidden="true">
          <CheckCircle2 size={24} />
        </span>
        <div>
          <h2 ref={statusHeadingRef} tabIndex={-1}>
            Email verified
          </h2>
          <p>{message}</p>
        </div>
        <Link
          className={styles.primaryLink}
          href={
            signedInAsVerifiedUser
              ? nextPath
              : `/login?next=${encodeURIComponent(nextPath)}`
          }
        >
          {signedInAsVerifiedUser
            ? "Continue securely"
            : "Sign in to continue"}
          <ArrowRight aria-hidden="true" size={18} />
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.form}>
      {state === "invalid" && (
        <div className={styles.invalid} role="alert">
          <span className={styles.invalidIcon} aria-hidden="true">
            <LockKeyhole size={24} />
          </span>
          <div>
            <h2 ref={statusHeadingRef} tabIndex={-1}>
              Link unavailable
            </h2>
            <p>{message}</p>
          </div>
        </div>
      )}

      {state === "waiting" && !resendComplete && (
        <div className={styles.success}>
          <span className={styles.successIcon} aria-hidden="true">
            <MailCheck size={24} />
          </span>
          <div>
            <h2>Check your inbox</h2>
            <p>
              {accountEmail
                ? `We use ${accountEmail} for account verification.`
                : message}
            </p>
          </div>
        </div>
      )}

      {resendComplete && (
        <div className={styles.success} role="status">
          <span className={styles.successIcon} aria-hidden="true">
            <MailCheck size={24} />
          </span>
          <div>
            <h2>Check your inbox</h2>
            <p>{message}</p>
          </div>
        </div>
      )}

      {resendError && (
        <div className={styles.error} role="alert">
          <LockKeyhole aria-hidden="true" size={18} />
          <span>{resendError}</span>
        </div>
      )}

      <form
        aria-busy={isResending}
        className={styles.form}
        onSubmit={resend}
      >
        {!accountEmail && (
          <label className={styles.field}>
            <span>Work email</span>
            <input
              autoCapitalize="none"
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              name="email"
              placeholder="you@company.com"
              required
              type="email"
            />
            <small>
              For privacy, the response is identical whether an account
              matches or not.
            </small>
          </label>
        )}
        <button
          className={styles.primaryButton}
          disabled={isResending}
          type="submit"
        >
          {isResending ? (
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
              <RotateCw aria-hidden="true" size={18} />
              Send a new verification link
            </>
          )}
        </button>
      </form>

      <p className={styles.formFootnote}>
        Need account protection help?{" "}
        <Link href="/account/security">Open security settings</Link>
      </p>
    </div>
  );
}
