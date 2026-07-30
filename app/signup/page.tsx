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
  title: "Business verification | Locate Now",
  description:
    "Create a Locate Now workspace for a verified trucking, fleet, repair, roadside, or towing business.",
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
          <p className="auth-kicker">Verified commercial operations</p>
          <h1 id="signup-story-title">
            Live location without the usual friction.
          </h1>
          <p>
            Create your business workspace, submit verification, and then
            activate eligible location-request access.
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

          <ul className="auth-trial-points" aria-label="Verification details">
            <li>
              <Check aria-hidden="true" size={16} />
              Business review required
            </li>
            <li>
              <Check aria-hidden="true" size={16} />
              Consent-based location requests
            </li>
            <li>
              <Check aria-hidden="true" size={16} />
              Trucking-industry businesses only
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
          <p className="ln-section-label">Business verification</p>
          <h2 id="signup-title">Create your company workspace</h2>
          <p className="auth-intro">
            Verification is required before trial activation, tracking links,
            team invitations, or billing.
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
