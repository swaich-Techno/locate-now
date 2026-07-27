import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceFrame } from "@/components/workspace-frame";
import { getActiveSession } from "@/lib/auth";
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

  return (
    <WorkspaceFrame active="team" user={session}>
      <TeamClient canManage={session.role === "COMPANY_ADMIN"} />
    </WorkspaceFrame>
  );
}
