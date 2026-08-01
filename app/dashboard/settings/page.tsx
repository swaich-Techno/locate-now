import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BadgeCheck,
  Building2,
  Clock3,
  CreditCard,
  Eye,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  Palette,
  RadioTower,
  Settings2,
  ShieldCheck,
  UserRoundCog,
} from "lucide-react";
import { NotificationPreferences } from "@/components/notification-preferences";
import { WorkspaceFrame } from "@/components/workspace-frame";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { getBillingSummary } from "@/lib/billing/service";
import { dbConnect } from "@/lib/db";
import {
  getOAuthProviderAvailability,
  oauthErrorMessage,
} from "@/lib/oauth";
import { OAuthIdentity } from "@/models";
import "../../workspace-pages.css";

export const metadata: Metadata = {
  title: "Settings",
  description: "Review Locate Now workspace configuration and security readiness.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function readableRole(role: string) {
  if (role === "COMPANY_ADMIN") return "Company administrator";
  if (role === "DISPATCH") return "Dispatcher";
  return role;
}

function readableVerificationStatus(status: string | null) {
  if (!status) return "Not started";
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (value) => value.toUpperCase());
}

type SettingsPageProps = {
  searchParams: Promise<{
    oauth?: string | string[];
    oauth_error?: string | string[];
    provider?: string | string[];
  }>;
};

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SettingsPage({
  searchParams,
}: SettingsPageProps) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");

  const verificationStatus = session.companyId
    ? await getCompanyVerificationStatus(session.companyId)
    : null;
  const isVerified = verificationStatus === "VERIFIED";

  let billing: Awaited<ReturnType<typeof getBillingSummary>> | null = null;
  if (session.companyId && isVerified) {
    try {
      billing = await getBillingSummary(session.companyId);
    } catch {
      // The page remains useful if billing configuration is temporarily unavailable.
    }
  }

  const planName = billing ? String(billing.plan.name) : "Plan unavailable";
  const retentionDays = billing ? Number(billing.limits.retentionDays) : null;
  const featureFlags = billing?.plan.featureFlags ?? {};
  const customBranding = featureFlags.custom_branding === true;
  const query = await searchParams;
  const oauthError = oauthErrorMessage(
    firstQueryValue(query.oauth_error),
  );
  const oauthLinked = firstQueryValue(query.oauth) === "linked";
  const linkedProvider = firstQueryValue(query.provider);
  const socialProviders = getOAuthProviderAvailability();
  const linkedProviders = new Set<string>();
  try {
    await dbConnect();
    const identities = await OAuthIdentity.find({
      userId: session.id,
    })
      .select("provider")
      .lean();
    for (const identity of identities) {
      linkedProviders.add(identity.provider);
    }
  } catch {
    // Settings still renders while the database is temporarily unavailable.
  }

  return (
    <WorkspaceFrame
      active="settings"
      user={session}
      verificationStatus={verificationStatus}
    >
      <section className="workspace workspace-page">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">WORKSPACE READINESS</p>
            <h1>Configuration you can trust.</h1>
            <p>
              Review the live defaults, access boundaries, and plan-controlled
              capabilities that shape this workspace.
            </p>
          </div>
        </div>

        <div
          className={`wp-readiness-strip ${
            isVerified ? "" : "is-verification-required"
          }`}
        >
          <span>
            <BadgeCheck aria-hidden="true" size={22} />
          </span>
          <div>
            <strong>
              {isVerified
                ? "Core security controls are active"
                : "Business approval is required"}
            </strong>
            <p>
              {isVerified
                ? "Authenticated sessions, same-origin write protection, consent checkpoints, and expiring tracking links are enforced by the application."
                : "Account and security settings remain available. Tracking, team, branch, billing, export, and add-on operations unlock only after verification."}
            </p>
          </div>
          <span className="wp-readiness-status">
            <i aria-hidden="true" />
            {isVerified
              ? "Ready"
              : readableVerificationStatus(verificationStatus)}
          </span>
        </div>

        {!isVerified && (
          <div className="wp-oauth-notice" role="status">
            <BadgeCheck aria-hidden="true" size={19} />
            <div>
              <strong>Complete business verification</strong>
              <p>
                Review the submitted company details, respond to any
                information request, or check the administrator decision.
              </p>
            </div>
            <Link
              className="primary-action compact"
              href="/dashboard/verification"
            >
              Review verification
            </Link>
          </div>
        )}

        {(oauthError || oauthLinked) && (
          <div
            className={`wp-oauth-notice ${
              oauthLinked ? "is-success" : "is-error"
            }`}
            role={oauthError ? "alert" : "status"}
          >
            <KeyRound aria-hidden="true" size={19} />
            <div>
              <strong>
                {oauthLinked
                  ? `${
                      linkedProvider === "linkedin"
                        ? "LinkedIn"
                        : "Google"
                    } connected`
                  : "Social account not connected"}
              </strong>
              <p>
                {oauthLinked
                  ? "You can use this provider the next time you log in."
                  : oauthError}
              </p>
            </div>
            {firstQueryValue(query.oauth_error) ===
              "reauth_required" && (
              <Link
                className="secondary-action compact"
                href="/login?next=%2Fdashboard%2Fsettings"
              >
                Log in again
              </Link>
            )}
          </div>
        )}

        <div className="wp-settings-grid">
          <article className="wp-settings-card">
            <div className="wp-settings-heading">
              <span>
                <Building2 aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">WORKSPACE</p>
                <h2>Company identity</h2>
              </div>
            </div>
            <dl className="wp-definition-list">
              <div>
                <dt>Company</dt>
                <dd>{billing ? String(billing.company.name) : "Unavailable"}</dd>
              </div>
              <div>
                <dt>Country</dt>
                <dd>
                  {billing
                    ? `${String(billing.company.countryName)} (${String(billing.company.country)})`
                    : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Billing region</dt>
                <dd>
                  {billing
                    ? String(billing.company.billingRegion).replaceAll("_", " ")
                    : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Billing currency</dt>
                <dd>
                  {billing
                    ? String(billing.company.billingCurrency)
                    : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Workspace ID</dt>
                <dd className="wp-monospace">
                  {session.companyId
                    ? `…${session.companyId.slice(-8)}`
                    : "Unavailable"}
                </dd>
              </div>
            </dl>
            <p className="wp-card-note">
              Company identity changes require verified administrator support and
              are not editable from this screen.
            </p>
          </article>

          <NotificationPreferences />

          <article className="wp-settings-card">
            <div className="wp-settings-heading">
              <span>
                <KeyRound aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">SIGN-IN METHODS</p>
                <h2>Social account connections</h2>
              </div>
            </div>
            <div className="wp-oauth-connections">
              {(["google", "linkedin"] as const).map((provider) => {
                const label =
                  provider === "google" ? "Google" : "LinkedIn";
                const linked = linkedProviders.has(provider);
                const available = socialProviders[provider];
                return (
                  <div className="wp-oauth-provider" key={provider}>
                    <span
                      aria-hidden="true"
                      className={`auth-provider-mark is-${provider}`}
                    >
                      {provider === "google" ? "G" : "in"}
                    </span>
                    <span>
                      <strong>{label}</strong>
                      <small>
                        {linked
                          ? "Connected"
                          : available
                            ? "Ready to connect"
                            : "Provider keys required"}
                      </small>
                    </span>
                    {linked ? (
                      <span className="wp-oauth-status">
                        <i aria-hidden="true" />
                        Active
                      </span>
                    ) : available ? (
                      <a
                        className="secondary-action compact"
                        href={`/api/auth/oauth/${provider}/start?intent=link&next=%2Fdashboard%2Fsettings`}
                      >
                        Connect
                      </a>
                    ) : (
                      <span
                        aria-disabled="true"
                        className="secondary-action compact is-disabled"
                      >
                        Needs setup
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="wp-card-note">
              For your protection, connect a provider with the same
              verified email as this account. A recent login is required.
            </p>
          </article>

          <article className="wp-settings-card">
            <div className="wp-settings-heading">
              <span>
                <UserRoundCog aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">YOUR ACCESS</p>
                <h2>Account permissions</h2>
              </div>
            </div>
            <dl className="wp-definition-list">
              <div>
                <dt>Signed in as</dt>
                <dd>{session.fullName}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{session.email}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{readableRole(session.role)}</dd>
              </div>
              <div>
                <dt>Session protection</dt>
                <dd>HTTP-only secure cookie</dd>
              </div>
            </dl>
            {session.role === "COMPANY_ADMIN" ? (
              <>
                <Link className="secondary-action compact" href="/dashboard/team">
                  Review team access
                </Link>
                <Link
                  className="secondary-action compact"
                  href="/account/security"
                >
                  <ShieldCheck aria-hidden="true" size={16} />
                  Manage two-factor security
                </Link>
              </>
            ) : (
              <>
                <p className="wp-card-note">
                  A company administrator manages your role and workspace access.
                </p>
                <Link
                  className="secondary-action compact"
                  href="/account/security"
                >
                  <ShieldCheck aria-hidden="true" size={16} />
                  Manage two-factor security
                </Link>
              </>
            )}
          </article>

          <article className="wp-settings-card">
            <div className="wp-settings-heading">
              <span>
                <Clock3 aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">DATA LIFECYCLE</p>
                <h2>Retention and link defaults</h2>
              </div>
            </div>
            <dl className="wp-definition-list">
              <div>
                <dt>Location retention</dt>
                <dd>
                  {retentionDays === null
                    ? "Plan managed"
                    : `${retentionDays} day${retentionDays === 1 ? "" : "s"}`}
                </dd>
              </div>
              <div>
                <dt>New link default</dt>
                <dd>24 hours</dd>
              </div>
              <div>
                <dt>Per-link control</dt>
                <dd>1 hour to 7 days</dd>
              </div>
              <div>
                <dt>Location collection</dt>
                <dd>While the sharing page is active</dd>
              </div>
            </dl>
            <p className="wp-card-note">
              Expiration is selected for every new request. A global default
              editor is not available in this release.
            </p>
          </article>

          <article className="wp-settings-card">
            <div className="wp-settings-heading">
              <span>
                <Palette aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">BRANDING</p>
                <h2>Shared-link identity</h2>
              </div>
            </div>
            <div
              className={`wp-feature-state ${
                customBranding ? "is-included" : "is-locked"
              }`}
            >
              {customBranding ? (
                <BadgeCheck aria-hidden="true" size={20} />
              ) : (
                <LockKeyhole aria-hidden="true" size={20} />
              )}
              <div>
                <strong>
                  {customBranding ? "Included in your plan" : "Not included"}
                </strong>
                <span>{planName}</span>
              </div>
            </div>
            <p>
              {customBranding
                ? "Your plan includes custom branding. The branding editor is not yet available in this release, so no settings can be changed here."
                : "Shared tracking pages use the Locate Now identity. Plans with custom branding can replace it when the branding editor becomes available."}
            </p>
            <Link className="secondary-action compact" href="/dashboard/billing">
              <CreditCard aria-hidden="true" size={16} />
              Review plan
            </Link>
          </article>
        </div>

        <section className="wp-security-card" aria-labelledby="security-title">
          <div className="wp-security-copy">
            <span className="wp-security-icon">
              <ShieldCheck aria-hidden="true" size={24} />
            </span>
            <div>
              <p className="eyebrow">SECURITY MODEL</p>
              <h2 id="security-title">Controls that match live-location risk.</h2>
              <p>
                Locate Now treats location as sensitive operational data. These
                protections are active and do not depend on a settings toggle.
              </p>
            </div>
          </div>
          <div className="wp-security-grid">
            <div>
              <Fingerprint aria-hidden="true" size={19} />
              <span>
                <strong>Authenticated access</strong>
                <small>Role and company membership checked server-side</small>
              </span>
            </div>
            <div>
              <Eye aria-hidden="true" size={19} />
              <span>
                <strong>Explicit consent</strong>
                <small>Sharing starts only after the recipient agrees</small>
              </span>
            </div>
            <div>
              <RadioTower aria-hidden="true" size={19} />
              <span>
                <strong>Expiring requests</strong>
                <small>Every live-location link has a defined end</small>
              </span>
            </div>
            <div>
              <Settings2 aria-hidden="true" size={19} />
              <span>
                <strong>Protected writes</strong>
                <small>Same-origin checks and rate limits guard mutations</small>
              </span>
            </div>
          </div>
        </section>
      </section>
    </WorkspaceFrame>
  );
}
