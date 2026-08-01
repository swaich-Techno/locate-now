import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceFrame } from "@/components/workspace-frame";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { TeamClient } from "./team-client";
import "../../workspace-pages.css";

export const metadata: Metadata = {
  title: "Team",
  description: "Manage company administrators and dispatch users.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard%2Fteam");
  }
  if (
    !session.companyId ||
    (await getCompanyVerificationStatus(session.companyId)) !==
      "VERIFIED"
  ) {
    redirect("/dashboard/verification");
  }

  return (
    <WorkspaceFrame
      active="team"
      user={session}
      verificationStatus="VERIFIED"
    >
      <TeamClient canManage={session.role === "COMPANY_ADMIN"} />
    </WorkspaceFrame>
  );
}
