"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Building2,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MailCheck,
  Menu,
  Plus,
  Scale,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { BusinessVerificationStatus } from "@/models/business-verification";

export type WorkspaceSection =
  | "verification"
  | "trialReview"
  | "dashboard"
  | "team"
  | "branches"
  | "billing"
  | "settings";

const navigation: Array<{
  id: WorkspaceSection;
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  verifiedOnly?: boolean;
  companyAdminOnly?: boolean;
}> = [
  {
    id: "verification",
    href: "/dashboard/verification",
    label: "Business verification",
    icon: BadgeCheck,
  },
  {
    id: "trialReview",
    href: "/dashboard/trial-review",
    label: "Trial appeal",
    icon: Scale,
    verifiedOnly: true,
    companyAdminOnly: true,
  },
  {
    id: "dashboard",
    href: "/dashboard",
    label: "Live dispatch",
    icon: LayoutDashboard,
    verifiedOnly: true,
  },
  {
    id: "team",
    href: "/dashboard/team",
    label: "Team",
    icon: Users,
    verifiedOnly: true,
  },
  {
    id: "branches",
    href: "/dashboard/branches",
    label: "Branches",
    icon: Building2,
    verifiedOnly: true,
  },
  {
    id: "billing",
    href: "/dashboard/billing",
    label: "Billing",
    icon: CreditCard,
    verifiedOnly: true,
    companyAdminOnly: true,
  },
  {
    id: "settings",
    href: "/dashboard/settings",
    label: "Settings",
    icon: Settings,
  },
];

export function WorkspaceFrame({
  user,
  active,
  verificationStatus,
  children,
}: {
  user: SessionUser;
  active: WorkspaceSection;
  verificationStatus?: BusinessVerificationStatus | null;
  children: ReactNode;
}) {
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const activeLabel =
    navigation.find((item) => item.id === active)?.label ?? "Workspace";
  const isVerified =
    verificationStatus === undefined || verificationStatus === "VERIFIED";
  const isEmailVerified = Boolean(user.emailVerifiedAt);
  const hasOperationalAccess = isVerified && isEmailVerified;
  const visibleNavigation = navigation.filter(
    (item) =>
      (!item.verifiedOnly || hasOperationalAccess) &&
      (!item.companyAdminOnly || user.role === "COMPANY_ADMIN"),
  );

  async function logout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/";
    }
  }

  return (
    <div className="app-shell">
      <aside
        className={`app-sidebar ${showMobileNav ? "is-open" : ""}`}
        aria-label="Workspace navigation"
      >
        <Link
          className="app-brand"
          href={
            hasOperationalAccess
              ? "/dashboard"
              : "/dashboard/verification"
          }
        >
          <span className="app-brand-mark" aria-hidden="true">
            <LocateFixed size={22} />
          </span>
          <span>
            <strong>Locate Now</strong>
            <small>Dispatch workspace</small>
          </span>
        </Link>

        <nav className="app-nav" aria-label="Main navigation">
          {visibleNavigation.map(({ id, href, label, icon: Icon }) => (
            <Link
              className={active === id ? "is-active" : undefined}
              href={href}
              key={id}
              onClick={() => setShowMobileNav(false)}
            >
              <Icon aria-hidden="true" size={18} />
              {label}
            </Link>
          ))}
        </nav>

        <div className="sidebar-plan">
          <div>
            <ShieldCheck aria-hidden="true" size={18} />
            <span>
              {!isEmailVerified
                ? "Email confirmation required"
                : isVerified
                  ? "Verified workspace"
                  : "Approval required"}
            </span>
          </div>
          <strong>
            {!isEmailVerified
              ? "Verify your work email before business review"
              : isVerified
              ? "Consent-first location sharing"
              : "Operational tools unlock after business review"}
          </strong>
          <Link
            href={
              !isEmailVerified
                ? "/verify-email?next=%2Fdashboard%2Fverification"
                : isVerified
                ? "/dashboard/billing"
                : "/dashboard/verification"
            }
          >
            {!isEmailVerified
              ? "Verify work email"
              : isVerified
                ? "View plan and usage"
                : "Review verification"}
            <ChevronRight aria-hidden="true" size={15} />
          </Link>
        </div>

        <button
          className="sidebar-user"
          disabled={isLoggingOut}
          onClick={logout}
          type="button"
        >
          <span aria-hidden="true">{user.fullName.slice(0, 1).toUpperCase()}</span>
          <span>
            <strong>{user.fullName}</strong>
            <small>{user.email}</small>
          </span>
          {isLoggingOut ? (
            <LoaderCircle
              aria-label="Signing out"
              className="is-spinning"
              size={17}
            />
          ) : (
            <LogOut aria-label="Sign out" size={17} />
          )}
        </button>
      </aside>

      {showMobileNav && (
        <button
          aria-label="Close navigation"
          className="nav-scrim"
          onClick={() => setShowMobileNav(false)}
          type="button"
        />
      )}

      <main className="app-main">
        <header className="app-topbar">
          <div className="mobile-brand">
            <button
              aria-label="Open navigation"
              className="icon-button"
              onClick={() => setShowMobileNav(true)}
              type="button"
            >
              <Menu aria-hidden="true" size={21} />
            </button>
            <strong>Locate Now</strong>
          </div>
          <div className="topbar-context">
            <span className="live-indicator">
              <i aria-hidden="true" />
              Secure workspace
            </span>
            <span>{activeLabel}</span>
          </div>
          <div className="topbar-actions">
            <Link
              className="primary-action compact"
              href={
                !isEmailVerified
                  ? "/verify-email?next=%2Fdashboard%2Fverification"
                  : isVerified
                  ? "/dashboard"
                  : "/dashboard/verification"
              }
            >
              {hasOperationalAccess ? (
                <Plus aria-hidden="true" size={17} />
              ) : !isEmailVerified ? (
                <MailCheck aria-hidden="true" size={17} />
              ) : (
                <BadgeCheck aria-hidden="true" size={17} />
              )}
              {hasOperationalAccess
                ? "New tracking link"
                : !isEmailVerified
                  ? "Verify work email"
                  : "Complete verification"}
            </Link>
          </div>
        </header>
        {!isEmailVerified && (
          <aside className="workspace-email-verification" role="status">
            <MailCheck aria-hidden="true" size={19} />
            <div>
              <strong>Verify {user.email}</strong>
              <span>
                Business submission, trial activation, and live operations
                stay locked until your work email is confirmed.
              </span>
            </div>
            <Link href="/verify-email?next=%2Fdashboard%2Fverification">
              Verify email
              <ChevronRight aria-hidden="true" size={16} />
            </Link>
          </aside>
        )}
        {children}
      </main>
    </div>
  );
}
