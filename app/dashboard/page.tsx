import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { DashboardClient } from "./dashboard-client";

export const metadata: Metadata = {
  title: "Live dispatch",
  description: "Create secure tracking links and follow live location activity.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard");
  }
  if (
    !session.companyId ||
    (await getCompanyVerificationStatus(session.companyId)) !==
      "VERIFIED"
  ) {
    redirect("/dashboard/verification");
  }
  return <DashboardClient user={session} />;
}
