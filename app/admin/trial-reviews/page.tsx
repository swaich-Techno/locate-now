import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";
import { TrialReviewAdminClient } from "./trial-review-admin-client";
import "../billing/admin.css";
import "./trial-review-admin.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trial appeal queue",
  description:
    "Review Locate Now free-trial eligibility appeals.",
  robots: { index: false, follow: false },
};

export default async function AdminTrialReviewsPage() {
  const session = await getActiveSession(["SUPER_ADMIN"]);
  if (!session) {
    redirect("/login?next=%2Fadmin%2Ftrial-reviews");
  }
  return (
    <TrialReviewAdminClient
      admin={{
        fullName: session.fullName,
        email: session.email,
      }}
    />
  );
}
