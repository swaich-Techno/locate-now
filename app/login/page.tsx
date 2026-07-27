import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  CircleCheck,
  Clock3,
  LockKeyhole,
  MapPinned,
  ShieldCheck,
} from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { Brand } from "@/components/brand";
import {
  getOAuthProviderAvailability,
  oauthErrorMessage,
  sanitizeReturnTo,
} from "@/lib/oauth";

export const metadata: Metadata = {
  title: "Log in | Locate Now",
  description: "Log in to your Locate Now live location workspace.",
};

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<{
    next?: string | string[];
    oauth_error?: string | string[];
    two_factor?: string | string[];
  }>;
};

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({
  searchParams,
}: LoginPageProps) {
  const query = await searchParams;
  const nextPath = sanitizeReturnTo(firstQueryValue(query.next) ?? null);
  const initialError = oauthErrorMessage(
    firstQueryValue(query.oauth_error),
  );
  const socialProviders = getOAuthProviderAvailability();
  const initialTwoFactor =
    firstQueryValue(query.two_factor) === "required";

  return (
    <main className="auth-shell">
      <section className="auth-story" aria-labelledby="auth-story-title">
        <div className="auth-story-top">
          <Brand inverse />
          <Link className="auth-back-link" href="/">
            <ArrowLeft aria-hidden="true" size={17} />
            Back to home
          </Link>
        </div>

        <div className="auth-story-content">
          <p className="auth-kicker">
            <span className="ln-live-dot" aria-hidden="true" />
            Operations, in focus
          </p>
          <h1 id="auth-story-title">Your live team view is ready.</h1>
          <p>
            Pick up exactly where you left off with current locations, recent
            updates, and every secure link in one calm workspace.
          </p>

          <div className="auth-story-preview" aria-hidden="true">
            <div className="auth-preview-header">
              <span>
                <MapPinned size={17} />
                Live workspace
              </span>
              <span className="ln-live-pill">
                <span />
                Online
              </span>
            </div>
            <div className="auth-preview-map">
              <span className="auth-preview-path auth-preview-path-one" />
              <span className="auth-preview-path auth-preview-path-two" />
              <span className="auth-preview-pulse">
                <span />
              </span>
              <div className="auth-preview-update">
                <span className="ln-avatar">AM</span>
                <span>
                  <strong>Alex Morgan</strong>
                  <small>Updated now · 4 m accuracy</small>
                </span>
                <CircleCheck size={17} />
              </div>
            </div>
          </div>

          <ul className="auth-trust-list">
            <li>
              <ShieldCheck aria-hidden="true" size={18} />
              Permission-based sharing
            </li>
            <li>
              <LockKeyhole aria-hidden="true" size={18} />
              Private workspace access
            </li>
            <li>
              <Clock3 aria-hidden="true" size={18} />
              Fresh location status
            </li>
          </ul>
        </div>

        <p className="auth-story-footer">
          Locate Now · Consent-first live location
        </p>
      </section>

      <section className="auth-form-panel" aria-labelledby="auth-title">
        <div className="auth-mobile-brand">
          <Brand />
        </div>
        <div className="auth-card">
          <p className="ln-section-label">Welcome back</p>
          <h2 id="auth-title">Log in to your workspace</h2>
          <p className="auth-intro">
            Enter your account details to continue to your live dashboard.
          </p>
          <AuthForm
            initialError={initialError}
            initialTwoFactor={initialTwoFactor}
            mode="login"
            nextPath={nextPath}
            socialProviders={socialProviders}
          />
        </div>
        <p className="auth-security-note">
          <ShieldCheck aria-hidden="true" size={15} />
          Your session is protected with secure, HTTP-only cookies.
        </p>
      </section>
    </main>
  );
}
