import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceFrame } from "@/components/workspace-frame";
import { getActiveSession } from "@/lib/auth";
import { BranchesClient } from "./branches-client";
import "../../workspace-pages.css";

export const metadata: Metadata = {
  title: "Branches",
  description: "Organize Locate Now operations by company branch.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function BranchesPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");

  return (
    <WorkspaceFrame active="branches" user={session}>
      <BranchesClient canCreate={session.role === "COMPANY_ADMIN"} />
    </WorkspaceFrame>
  );
}
