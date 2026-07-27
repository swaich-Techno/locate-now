"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
} from "lucide-react";
import {
  COUNTRY_OPTIONS_LAUNCH_FIRST,
  LAUNCH_MARKETS,
  getCountryName,
  getLaunchMarket,
} from "@/lib/countries";

type AuthMode = "login" | "signup";

type ApiErrorPayload = {
  data?: {
    redirectTo?: string;
    requiresTwoFactor?: boolean;
  };
  error?: {
    message?: string;
  };
  message?: string;
};

type AuthFormProps = {
  mode: AuthMode;
  initialError?: string;
  nextPath?: string;
  initialTwoFactor?: boolean;
  socialProviders?: {
    google: boolean;
    linkedin: boolean;
  };
};

const otherCountryOptions = COUNTRY_OPTIONS_LAUNCH_FIRST.filter(
  ({ code }) => !getLaunchMarket(code),
);

function getErrorMessage(payload: ApiErrorPayload | null, fallback: string) {
  return payload?.error?.message ?? payload?.message ?? fallback;
}

function ProviderMark({
  provider,
}: {
  provider: "google" | "linkedin";
}) {
  return (
    <span
      aria-hidden="true"
      className={`auth-provider-mark is-${provider}`}
    >
      {provider === "google" ? "G" : "in"}
    </span>
  );
}

export function AuthForm({
  mode,
  initialError = "",
  nextPath = "/dashboard",
  initialTwoFactor = false,
  socialProviders,
}: AuthFormProps) {
  const isSignup = mode === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(initialError);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [countryCode, setCountryCode] = useState("");
  const [twoFactorStage, setTwoFactorStage] =
    useState(!isSignup && initialTwoFactor);
  const selectedLaunchMarket = getLaunchMarket(countryCode);
  const selectedCountryName = getCountryName(countryCode);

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
          countryCode: String(data.get("countryCode") ?? "")
            .trim()
            .toUpperCase(),
          timeZone:
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            "America/Los_Angeles",
          acceptTerms: true,
          acceptPrivacy: true,
        }
      : { email, password, next: nextPath };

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

      if (!isSignup && result?.data?.requiresTwoFactor) {
        setTwoFactorStage(true);
        setIsSubmitting(false);
        return;
      }
      window.location.href =
        result?.data?.redirectTo ?? "/dashboard";
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Something went wrong. Please try again.",
      );
      setIsSubmitting(false);
    }
  }

  async function handleTwoFactorSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (isSubmitting) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const code = String(
      new FormData(form).get("twoFactorCode") ?? "",
    ).trim();

    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = (await response
        .json()
        .catch(() => null)) as ApiErrorPayload | null;
      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            result,
            "That authenticator or recovery code is not valid.",
          ),
        );
      }
      window.location.href =
        result?.data?.redirectTo ?? nextPath;
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "We could not verify that code. Please try again.",
      );
      setIsSubmitting(false);
    }
  }

  if (twoFactorStage) {
    return (
      <form
        className="auth-form auth-two-factor-form"
        onSubmit={handleTwoFactorSubmit}
      >
        <div className="auth-two-factor-heading">
          <span className="auth-two-factor-icon" aria-hidden="true">
            <LockKeyhole size={20} />
          </span>
          <div>
            <strong>Two-factor check</strong>
            <p>
              Enter the six-digit code from your authenticator app, or use
              one of your saved recovery codes.
            </p>
          </div>
        </div>

        <label className="auth-field">
          <span>Authenticator or recovery code</span>
          <input
            autoCapitalize="characters"
            autoComplete="one-time-code"
            autoFocus
            inputMode="text"
            maxLength={64}
            minLength={6}
            name="twoFactorCode"
            placeholder="123 456"
            required
            spellCheck={false}
            type="text"
          />
          <small>Recovery codes may include letters and hyphens.</small>
        </label>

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
              Verifying…
            </>
          ) : (
            <>
              Verify and continue
              <ArrowRight aria-hidden="true" size={18} />
            </>
          )}
        </button>
        <button
          className="auth-two-factor-back"
          disabled={isSubmitting}
          onClick={() => {
            setError("");
            setTwoFactorStage(false);
          }}
          type="button"
        >
          Use a different account
        </button>
      </form>
    );
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      {!isSignup && socialProviders && (
        <div className="auth-social">
          <div className="auth-social-grid">
            {(["google", "linkedin"] as const).map((provider) => {
              const label =
                provider === "google" ? "Google" : "LinkedIn";
              const content = (
                <>
                  <ProviderMark provider={provider} />
                  <span>Continue with {label}</span>
                  {!socialProviders[provider] && (
                    <small>Needs setup</small>
                  )}
                </>
              );
              return socialProviders[provider] ? (
                <a
                  className="auth-provider-button"
                  href={`/api/auth/oauth/${provider}/start?next=${encodeURIComponent(
                    nextPath,
                  )}`}
                  key={provider}
                >
                  {content}
                </a>
              ) : (
                <span
                  aria-disabled="true"
                  className="auth-provider-button is-disabled"
                  key={provider}
                  title={`${label} OAuth credentials are not configured yet.`}
                >
                  {content}
                </span>
              );
            })}
          </div>
          {!socialProviders.google &&
            !socialProviders.linkedin && (
              <p className="auth-social-setup">
                Social sign-in is ready and activates when provider
                credentials are added.
              </p>
            )}
          <div className="auth-divider">
            <span>or use your password</span>
          </div>
        </div>
      )}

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

      {isSignup && (
        <label className="auth-field">
          <span>Country</span>
          <select
            aria-describedby="country-help"
            autoComplete="country"
            name="countryCode"
            onChange={(event) => setCountryCode(event.target.value)}
            required
            value={countryCode}
          >
            <option disabled value="">
              Select your country
            </option>
            <optgroup label="Available now">
              {LAUNCH_MARKETS.map((market) => (
                <option key={market.code} value={market.code}>
                  {market.name} · {market.currency}
                </option>
              ))}
            </optgroup>
            <optgroup label="All other countries">
              {otherCountryOptions.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </optgroup>
          </select>
          <span
            aria-live="polite"
            className={`auth-country-helper${
              selectedLaunchMarket ? " is-supported" : ""
            }`}
            id="country-help"
          >
            {selectedLaunchMarket ? (
              <>
                <CircleCheck aria-hidden="true" size={15} />
                Prices are localized and billed in{" "}
                {selectedLaunchMarket.currency}.
              </>
            ) : selectedCountryName ? (
              <>
                {selectedCountryName} is available for the free trial. Paid
                plans are coming soon in this market.
              </>
            ) : (
              "Select your country to see your billing currency."
            )}
          </span>
        </label>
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
          <Link className="auth-forgot-link" href="/forgot-password">
            Forgot password?
          </Link>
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
