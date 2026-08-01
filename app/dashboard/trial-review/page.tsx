import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceFrame } from "@/components/workspace-frame";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { getCompanyTrialAppealView } from "@/lib/trial/appeal-service";
import { TrialAppealClient } from "./trial-appeal-client";
import "../../workspace-pages.css";
import "./trial-review.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trial appeal",
  description:
    "Review and appeal a Locate Now free-trial eligibility decision.",
  robots: { index: false, follow: false },
};

export default async function TrialAppealPage() {
  const session = await getActiveSession();
  if (!session) {
    redirect("/login?next=%2Fdashboard%2Ftrial-review");
  }
  if (session.role === "SUPER_ADMIN") {
    redirect("/admin/trial-reviews");
  }
  if (
    session.role !== "COMPANY_ADMIN" ||
    !session.companyId
  ) {
    redirect("/dashboard");
  }
  const verificationStatus =
    await getCompanyVerificationStatus(session.companyId);
  if (verificationStatus !== "VERIFIED") {
    redirect("/dashboard/verification");
  }
  const initialView = await getCompanyTrialAppealView(
    session.companyId,
  );
  return (
    <WorkspaceFrame
      active="trialReview"
      user={session}
      verificationStatus={verificationStatus}
    >
      <TrialAppealClient initialView={initialView} />
    </WorkspaceFrame>
  );
}
