"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
} from "lucide-react";

type AuthMode = "login" | "signup";

type ApiErrorPayload = {
  error?: {
    message?: string;
  };
  message?: string;
};

type AuthFormProps = {
  mode: AuthMode;
};

function getErrorMessage(payload: ApiErrorPayload | null, fallback: string) {
  return payload?.error?.message ?? payload?.message ?? fallback;
}

export function AuthForm({ mode }: AuthFormProps) {
  const isSignup = mode === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    if (isSignup && !acceptedTerms) {
      setError("Please accept the Terms of Service and Privacy Policy.");
      return;
    }

    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    const password = String(data.get("password") ?? "");
    const payload = isSignup
      ? {
          companyName: String(data.get("companyName") ?? "").trim(),
          fullName: String(data.get("fullName") ?? "").trim(),
          email,
          password,
          countryCode: "US",
          timeZone:
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            "America/Los_Angeles",
          acceptTerms: true,
          acceptPrivacy: true,
        }
      : { email, password };

    setError("");
    setIsSubmitting(true);

    try {
      const response = await fetch(
        isSignup ? "/api/auth/register" : "/api/auth/login",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const result = (await response
        .json()
        .catch(() => null)) as ApiErrorPayload | null;

      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            result,
            isSignup
              ? "We could not create your workspace. Please review your details and try again."
              : "We could not sign you in. Check your email and password, then try again.",
          ),
        );
      }

      window.location.href = "/dashboard";
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Something went wrong. Please try again.",
      );
      setIsSubmitting(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      {isSignup && (
        <div className="auth-field-row">
          <label className="auth-field">
            <span>Full name</span>
            <input
              autoComplete="name"
              name="fullName"
              placeholder="Alex Morgan"
              required
              type="text"
            />
          </label>
          <label className="auth-field">
            <span>Company name</span>
            <input
              autoComplete="organization"
              name="companyName"
              placeholder="Northstar Services"
              required
              type="text"
            />
          </label>
        </div>
      )}

      <label className="auth-field">
        <span>Work email</span>
        <input
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          name="email"
          placeholder="you@company.com"
          required
          type="email"
        />
      </label>

      <label className="auth-field">
        <span>Password</span>
        <span className="auth-password-control">
          <input
            aria-describedby={isSignup ? "password-help" : undefined}
            autoComplete={isSignup ? "new-password" : "current-password"}
            maxLength={128}
            minLength={isSignup ? 12 : undefined}
            name="password"
            placeholder={isSignup ? "At least 12 characters" : "Enter your password"}
            required
            type={showPassword ? "text" : "password"}
          />
          <button
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="auth-password-toggle"
            onClick={() => setShowPassword((visible) => !visible)}
            type="button"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" size={18} />
            ) : (
              <Eye aria-hidden="true" size={18} />
            )}
          </button>
        </span>
        {isSignup && (
          <small id="password-help">
            Use 12 or more characters with uppercase, lowercase, and a number.
          </small>
        )}
      </label>

      {isSignup ? (
        <label className="auth-checkbox">
          <input
            checked={acceptedTerms}
            onChange={(event) => setAcceptedTerms(event.target.checked)}
            required
            type="checkbox"
          />
          <span className="auth-checkbox-mark" aria-hidden="true">
            <Check size={13} strokeWidth={3} />
          </span>
          <span>
            I agree to the <a href="/terms">Terms of Service</a> and{" "}
            <a href="/privacy">Privacy Policy</a>.
          </span>
        </label>
      ) : (
        <div className="auth-form-options">
          <label className="auth-checkbox">
            <input name="remember" type="checkbox" />
            <span className="auth-checkbox-mark" aria-hidden="true">
              <Check size={13} strokeWidth={3} />
            </span>
            <span>Keep me signed in</span>
          </label>
          <span className="auth-helper">Secure session</span>
        </div>
      )}

      {error && (
        <div className="auth-error" role="alert">
          <LockKeyhole aria-hidden="true" size={17} />
          <span>{error}</span>
        </div>
      )}

      <button
        className="ln-button ln-button-primary auth-submit"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle
              aria-hidden="true"
              className="auth-spinner"
              size={18}
            />
            {isSignup ? "Creating workspace…" : "Signing in…"}
          </>
        ) : (
          <>
            {isSignup ? "Create free workspace" : "Log in to Locate Now"}
            <ArrowRight aria-hidden="true" size={18} />
          </>
        )}
      </button>

      <p className="auth-switch">
        {isSignup ? "Already have an account?" : "New to Locate Now?"}{" "}
        <Link href={isSignup ? "/login" : "/signup"}>
          {isSignup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
