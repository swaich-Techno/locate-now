import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";
import { AdminVerificationClient } from "./verification-admin-client";
import "../billing/admin.css";
import "./verification-admin.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Business verification queue",
  description:
    "Review and decide Locate Now business verification applications.",
  robots: { index: false, follow: false },
};

export default async function AdminVerificationsPage() {
  const session = await getActiveSession();
  if (!session) {
    redirect("/login?next=%2Fadmin%2Fverifications");
  }
  if (session.role !== "SUPER_ADMIN") {
    redirect("/dashboard");
  }
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fadmin%2Fverifications");
  }

  return (
    <AdminVerificationClient
      admin={{
        fullName: session.fullName,
        email: session.email,
      }}
    />
  );
}
