import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, LockKeyhole, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { WorkspaceFrame } from "@/components/workspace-frame";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import "./security.css";

export const metadata: Metadata = {
  title: "Account security",
  description: "Manage two-factor authentication for your Locate Now account.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AccountSecurityPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login?next=%2Faccount%2Fsecurity");
  const verificationStatus = session.companyId
    ? await getCompanyVerificationStatus(session.companyId)
    : null;

  const content = (
    <section className="security-page" aria-labelledby="security-page-title">
      <div className="security-heading">
        <div>
          <p className="eyebrow">ACCOUNT PROTECTION</p>
          <h1 id="security-page-title">Two-factor authentication</h1>
          <p>
            Add an authenticator check after your password to protect access to
            live locations, billing, and workspace administration.
          </p>
        </div>
        <span className="security-heading-icon" aria-hidden="true">
          <ShieldCheck size={26} strokeWidth={1.8} />
        </span>
      </div>

      <TwoFactorSettings />

      <aside className="security-privacy-note">
        <LockKeyhole aria-hidden="true" size={18} />
        <div>
          <strong>Your setup secret stays private</strong>
          <p>
            Locate Now shows the authenticator secret only during setup. Recovery
            codes are displayed once after confirmation and are never stored in
            this browser.
          </p>
        </div>
      </aside>
    </section>
  );

  if (session.role === "SUPER_ADMIN") {
    return (
      <div className="security-admin-shell">
        <header className="security-admin-header">
          <Brand />
          <Link className="security-back-link" href="/admin/billing">
            <ArrowLeft aria-hidden="true" size={17} />
            Billing control center
          </Link>
        </header>
        <main className="security-admin-main">{content}</main>
      </div>
    );
  }

  return (
    <WorkspaceFrame
      active="settings"
      user={session}
      verificationStatus={verificationStatus}
    >
      {content}
    </WorkspaceFrame>
  );
}
