import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { WorkspaceFrame } from "@/components/workspace-frame";
import { BillingClient } from "./billing-client";
import "./billing.css";

export const metadata: Metadata = {
  title: "Billing & usage",
  description: "Manage your Locate Now plan, usage, add-ons, and invoices.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");
  if (session.role !== "COMPANY_ADMIN") redirect("/dashboard");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard%2Fbilling");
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
      user={session}
      active="billing"
      verificationStatus="VERIFIED"
    >
      <BillingClient />
    </WorkspaceFrame>
  );
}
