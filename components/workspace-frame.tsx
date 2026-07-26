"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Building2,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LoaderCircle,
  LocateFixed,
  LogOut,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";

export type WorkspaceSection =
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
}> = [
  {
    id: "dashboard",
    href: "/dashboard",
    label: "Live dispatch",
    icon: LayoutDashboard,
  },
  { id: "team", href: "/dashboard/team", label: "Team", icon: Users },
  {
    id: "branches",
    href: "/dashboard/branches",
    label: "Branches",
    icon: Building2,
  },
  {
    id: "billing",
    href: "/dashboard/billing",
    label: "Billing",
    icon: CreditCard,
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
  children,
}: {
  user: SessionUser;
  active: WorkspaceSection;
  children: ReactNode;
}) {
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const activeLabel =
    navigation.find((item) => item.id === active)?.label ?? "Workspace";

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
        <Link className="app-brand" href="/dashboard">
          <span className="app-brand-mark" aria-hidden="true">
            <LocateFixed size={22} />
          </span>
          <span>
            <strong>Locate Now</strong>
            <small>Dispatch workspace</small>
          </span>
        </Link>

        <nav className="app-nav" aria-label="Main navigation">
          {navigation.map(({ id, href, label, icon: Icon }) => (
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
            <span>Protected workspace</span>
          </div>
          <strong>Consent-first location sharing</strong>
          <Link href="/dashboard/billing">
            View plan and usage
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
            <Link className="primary-action compact" href="/dashboard">
              <Plus aria-hidden="true" size={17} />
              New tracking link
            </Link>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
