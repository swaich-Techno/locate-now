import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Types } from "mongoose";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { dbConnect } from "@/lib/db";
import { canManageTrackingRequest } from "@/lib/tracking-lifecycle";
import { TrackingRequest } from "@/models";
import { WorkspaceFrame } from "@/components/workspace-frame";
import { RequestLocationDetail } from "./request-location-detail";

export const metadata: Metadata = {
  title: "Request location history",
  description: "Review a tracking request and its retained location history.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function RequestLocationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard");
  }
  const companyId = session.companyId;
  if (
    !companyId ||
    (await getCompanyVerificationStatus(companyId)) !== "VERIFIED"
  ) {
    redirect("/dashboard/verification");
  }

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) notFound();

  await dbConnect();
  const requestOwner = await TrackingRequest.findOne({
    _id: id,
    companyId,
  })
    .select("companyId createdById")
    .lean();
  if (
    !requestOwner ||
    !canManageTrackingRequest({ ...session, companyId }, requestOwner)
  ) {
    notFound();
  }

  return (
    <WorkspaceFrame
      active="dashboard"
      user={session}
      verificationStatus="VERIFIED"
    >
      <RequestLocationDetail
        canUpgrade={session.role === "COMPANY_ADMIN"}
        requestId={id}
      />
    </WorkspaceFrame>
  );
}
