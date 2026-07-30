import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceFrame } from "@/components/workspace-frame";
import { getActiveSession } from "@/lib/auth";
import { getCompanyVerificationView } from "@/lib/business/service";
import { dbConnect } from "@/lib/db";
import { VerificationClient } from "./verification-client";
import "../../workspace-pages.css";
import "./verification.css";

export const metadata: Metadata = {
  title: "Business verification",
  description:
    "Submit and review the verification status for your Locate Now business workspace.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function BusinessVerificationPage() {
  const session = await getActiveSession();
  if (!session) {
    redirect("/login?next=%2Fdashboard%2Fverification");
  }
  if (session.role === "SUPER_ADMIN") {
    redirect("/admin/verifications");
  }
  if (!session.companyId) {
    redirect("/login");
  }

  await dbConnect();
  const verification = await getCompanyVerificationView(
    session.companyId,
  );

  return (
    <WorkspaceFrame
      active="verification"
      user={session}
      verificationStatus={verification.verificationStatus}
    >
      <VerificationClient
        canManage={session.role === "COMPANY_ADMIN"}
        initialVerification={verification}
      />
    </WorkspaceFrame>
  );
}
