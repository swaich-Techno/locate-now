import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Link2,
  RadioTower,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { Brand } from "@/components/brand";

export const metadata: Metadata = {
  title: "Start free | Locate Now",
  description:
    "Create your Locate Now workspace and start sharing live location securely.",
};

const includedFeatures = [
  {
    title: "Secure location links",
    body: "Request live location without requiring another app.",
    icon: Link2,
  },
  {
    title: "One shared operations view",
    body: "See people, units, freshness, and movement together.",
    icon: Users,
  },
  {
    title: "Location status that stays current",
    body: "Spot recent, delayed, and offline updates at a glance.",
    icon: RadioTower,
  },
];

export default function SignupPage() {
  return (
    <main className="auth-shell">
      <section
        className="auth-story auth-story-signup"
        aria-labelledby="signup-story-title"
      >
        <div className="auth-story-top">
          <Brand inverse />
          <Link className="auth-back-link" href="/">
            <ArrowLeft aria-hidden="true" size={17} />
            Back to home
          </Link>
        </div>

        <div className="auth-story-content">
          <p className="auth-kicker">Everything you need to start</p>
          <h1 id="signup-story-title">
            Live location without the usual friction.
          </h1>
          <p>
            Build your workspace in less than a minute. Your team can start
            sharing from any modern phone browser.
          </p>

          <div className="auth-feature-list">
            {includedFeatures.map(({ title, body, icon: Icon }) => (
              <div className="auth-feature" key={title}>
                <span>
                  <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{body}</p>
                </div>
              </div>
            ))}
          </div>

          <ul className="auth-trial-points" aria-label="Free trial details">
            <li>
              <Check aria-hidden="true" size={16} />
              14-day trial
            </li>
            <li>
              <Check aria-hidden="true" size={16} />
              No credit card
            </li>
            <li>
              <Check aria-hidden="true" size={16} />
              Setup in minutes
            </li>
          </ul>
        </div>

        <p className="auth-story-footer">
          Trusted location sharing starts with clear consent.
        </p>
      </section>

      <section
        className="auth-form-panel auth-form-panel-signup"
        aria-labelledby="signup-title"
      >
        <div className="auth-mobile-brand">
          <Brand />
        </div>
        <div className="auth-card">
          <p className="ln-section-label">Start your free trial</p>
          <h2 id="signup-title">Create your Locate Now workspace</h2>
          <p className="auth-intro">
            No credit card required. You can invite your team after setup.
          </p>
          <AuthForm mode="signup" />
        </div>
        <p className="auth-security-note">
          <ShieldCheck aria-hidden="true" size={15} />
          Account data is encrypted in transit and at rest.
        </p>
      </section>
    </main>
  );
}
