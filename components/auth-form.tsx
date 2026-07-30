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
import {
  BUSINESS_TYPES,
  BUSINESS_TYPE_LABELS,
  isMotorCarrierBusiness,
  type BusinessType,
} from "@/lib/business/types";

type AuthMode = "login" | "signup";

type ApiErrorPayload = {
  data?: {
    installationRecoveryId?: string;
    recoveryId?: string;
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

const INSTALLATION_RECOVERY_KEY =
  "locate-now-installation-recovery";

function limitedDeviceSignals() {
  let screenSizeBucket:
    | "SMALL"
    | "MEDIUM"
    | "LARGE"
    | "XLARGE"
    | "UNKNOWN" = "UNKNOWN";
  if (typeof window !== "undefined") {
    if (window.screen.width < 640) screenSizeBucket = "SMALL";
    else if (window.screen.width < 1_024) screenSizeBucket = "MEDIUM";
    else if (window.screen.width < 1_440) screenSizeBucket = "LARGE";
    else screenSizeBucket = "XLARGE";
  }
  return {
    timezone:
      Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    locale:
      (typeof navigator !== "undefined" && navigator.language) ||
      "und",
    screenSizeBucket,
  };
}

function getErrorMessage(payload: ApiErrorPayload | null, fallback: string) {
  return payload?.error?.message ?? payload?.message ?? fallback;
}

async function ensureTrustedInstallation() {
  let recoveryId = "";
  try {
    recoveryId =
      window.localStorage.getItem(INSTALLATION_RECOVERY_KEY) ?? "";
  } catch {
    // The HTTP-only cookie remains the primary device binding.
  }
  const signals = limitedDeviceSignals();
  const response = await fetch("/api/device/installation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      recoveryId: recoveryId || undefined,
      signals,
    }),
  });
  const result = (await response
    .json()
    .catch(() => null)) as ApiErrorPayload | null;
  if (!response.ok || !result?.data?.recoveryId) {
    throw new Error(
      getErrorMessage(
        result,
        "This browser could not be secured for trial eligibility. Please try again.",
      ),
    );
  }
  recoveryId = result.data.recoveryId;
  try {
    window.localStorage.setItem(INSTALLATION_RECOVERY_KEY, recoveryId);
  } catch {
    // Registration can still submit the value returned by this request.
  }
  return { recoveryId, signals };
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
  const [acceptedAuthority, setAcceptedAuthority] = useState(false);
  const [countryCode, setCountryCode] = useState("");
  const [businessType, setBusinessType] =
    useState<BusinessType | "">("");
  const [twoFactorStage, setTwoFactorStage] =
    useState(!isSignup && initialTwoFactor);
  const selectedLaunchMarket = getLaunchMarket(countryCode);
  const selectedCountryName = getCountryName(countryCode);
  const isCarrier =
    businessType !== "" && isMotorCarrierBusiness(businessType);
  const requiresUsdot = countryCode === "US" && isCarrier;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    if (isSignup && !acceptedTerms) {
      setError("Please accept the Terms of Service and Privacy Policy.");
      return;
    }
    if (isSignup && !acceptedAuthority) {
      setError(
        "Confirm that you are authorized to act for this business.",
      );
      return;
    }

    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    const password = String(data.get("password") ?? "");

    setError("");
    setIsSubmitting(true);

    try {
      const installation = isSignup
        ? await ensureTrustedInstallation()
        : null;
      const payload = isSignup
        ? {
            companyName: String(data.get("companyName") ?? "").trim(),
            dbaName:
              String(data.get("dbaName") ?? "").trim() || undefined,
            businessType: String(data.get("businessType") ?? ""),
            fullName: String(data.get("fullName") ?? "").trim(),
            representativeJobTitle: String(
              data.get("representativeJobTitle") ?? "",
            ).trim(),
            representativePhone: String(
              data.get("representativePhone") ?? "",
            ).trim(),
            businessPhone: String(
              data.get("businessPhone") ?? "",
            ).trim(),
            email,
            password,
            countryCode: String(data.get("countryCode") ?? "")
              .trim()
              .toUpperCase(),
            registeredBusinessAddress: String(
              data.get("registeredBusinessAddress") ?? "",
            ).trim(),
            city: String(data.get("city") ?? "").trim(),
            stateOrProvince: String(
              data.get("stateOrProvince") ?? "",
            ).trim(),
            postalCode: String(data.get("postalCode") ?? "").trim(),
            website:
              String(data.get("website") ?? "").trim() || undefined,
            publicBusinessProfile:
              String(data.get("publicBusinessProfile") ?? "").trim() ||
              undefined,
            usdotNumber:
              String(data.get("usdotNumber") ?? "").trim() || undefined,
            mcNumber:
              String(data.get("mcNumber") ?? "").trim() || undefined,
            mxNumber:
              String(data.get("mxNumber") ?? "").trim() || undefined,
            ffNumber:
              String(data.get("ffNumber") ?? "").trim() || undefined,
            stateBusinessRegistrationNumber:
              String(
                data.get("stateBusinessRegistrationNumber") ?? "",
              ).trim() || undefined,
            timeZone:
              Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            installationRecoveryId: installation?.recoveryId,
            deviceSignals: installation?.signals,
            authorityConfirmed: true,
            acceptTerms: true,
            acceptPrivacy: true,
          }
        : { email, password, next: nextPath };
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
      if (
        isSignup &&
        result?.data?.installationRecoveryId
      ) {
        try {
          window.localStorage.setItem(
            INSTALLATION_RECOVERY_KEY,
            result.data.installationRecoveryId,
          );
        } catch {
          // The HTTP-only cookie remains the primary device binding.
        }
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
            <span>Legal business name</span>
            <input
              autoComplete="organization"
              name="companyName"
              placeholder="Northstar Fleet Services LLC"
              required
              type="text"
            />
          </label>
        </div>
      )}

      {isSignup && (
        <>
          <label className="auth-field">
            <span>Business category</span>
            <select
              name="businessType"
              onChange={(event) =>
                setBusinessType(event.target.value as BusinessType)
              }
              required
              value={businessType}
            >
              <option disabled value="">
                Select an approved trucking-industry category
              </option>
              {BUSINESS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {BUSINESS_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span>DBA name (optional)</span>
            <input
              autoComplete="organization"
              name="dbaName"
              placeholder="Northstar Mobile Repair"
              type="text"
            />
          </label>
        </>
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
                Paid plans are billed in {selectedLaunchMarket.currency} after
                business verification.
              </>
            ) : selectedCountryName ? (
              <>
                {selectedCountryName} can submit business verification. Paid
                plans are coming soon in this market.
              </>
            ) : (
              "Select your country to see your billing currency."
            )}
          </span>
        </label>
      )}

      {isSignup && (
        <>
          <div className="auth-field-row">
            <label className="auth-field">
              <span>Business phone</span>
              <input
                autoComplete="tel"
                inputMode="tel"
                name="businessPhone"
                pattern="\+[1-9][0-9]{7,14}"
                placeholder="+14155550123"
                required
                type="tel"
              />
            </label>
            <label className="auth-field">
              <span>Your direct phone</span>
              <input
                autoComplete="tel"
                inputMode="tel"
                name="representativePhone"
                pattern="\+[1-9][0-9]{7,14}"
                placeholder="+14155550124"
                required
                type="tel"
              />
            </label>
          </div>
          <label className="auth-field">
            <span>Your job title</span>
            <input
              autoComplete="organization-title"
              name="representativeJobTitle"
              placeholder="Fleet Operations Manager"
              required
              type="text"
            />
          </label>
          <label className="auth-field">
            <span>Registered business address</span>
            <input
              autoComplete="street-address"
              name="registeredBusinessAddress"
              placeholder="1250 Industrial Way"
              required
              type="text"
            />
          </label>
          <div className="auth-field-row">
            <label className="auth-field">
              <span>City</span>
              <input
                autoComplete="address-level2"
                name="city"
                required
                type="text"
              />
            </label>
            <label className="auth-field">
              <span>State or province</span>
              <input
                autoComplete="address-level1"
                name="stateOrProvince"
                required
                type="text"
              />
            </label>
          </div>
          <label className="auth-field">
            <span>Postal code</span>
            <input
              autoComplete="postal-code"
              name="postalCode"
              required
              type="text"
            />
          </label>
          {requiresUsdot ? (
            <>
              <label className="auth-field">
                <span>USDOT number</span>
                <input
                  inputMode="numeric"
                  name="usdotNumber"
                  pattern="[0-9]{1,12}"
                  placeholder="1234567"
                  required
                  type="text"
                />
              </label>
              <div className="auth-field-row">
                <label className="auth-field">
                  <span>MC number (optional)</span>
                  <input
                    name="mcNumber"
                    placeholder="MC123456"
                    type="text"
                  />
                </label>
                <label className="auth-field">
                  <span>MX number (optional)</span>
                  <input
                    name="mxNumber"
                    placeholder="MX123456"
                    type="text"
                  />
                </label>
              </div>
              <label className="auth-field">
                <span>FF number (optional)</span>
                <input
                  name="ffNumber"
                  placeholder="FF123456"
                  type="text"
                />
              </label>
            </>
          ) : (
            <label className="auth-field">
              <span>Business-registration number</span>
              <input
                name="stateBusinessRegistrationNumber"
                required
                type="text"
              />
            </label>
          )}
          <div className="auth-field-row">
            <label className="auth-field">
              <span>Business website (optional)</span>
              <input
                inputMode="url"
                name="website"
                placeholder="https://company.example"
                type="url"
              />
            </label>
            <label className="auth-field">
              <span>Public business profile (optional)</span>
              <input
                inputMode="url"
                name="publicBusinessProfile"
                placeholder="https://..."
                type="url"
              />
            </label>
          </div>
          {!isCarrier && (
            <small>
              Repair and roadside companies must provide a website or public
              business profile.
            </small>
          )}
        </>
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
        <>
          <label className="auth-checkbox">
            <input
              checked={acceptedAuthority}
              onChange={(event) =>
                setAcceptedAuthority(event.target.checked)
              }
              required
              type="checkbox"
            />
            <span className="auth-checkbox-mark" aria-hidden="true">
              <Check size={13} strokeWidth={3} />
            </span>
            <span>
              I confirm that I am authorized to act for this business and
              submit its information for verification.
            </span>
          </label>
          <label className="auth-checkbox">
            <input
              checked={acceptedTerms}
              onChange={(event) =>
                setAcceptedTerms(event.target.checked)
              }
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
        </>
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
            {isSignup
              ? "Create verification workspace"
              : "Log in to Locate Now"}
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
