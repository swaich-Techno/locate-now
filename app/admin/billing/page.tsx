import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession, requireSession } from "@/lib/auth";
import { AdminBillingClient } from "./admin-client";
import "./admin.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Billing control center",
  description:
    "Super-admin subscription operations and billing reporting for Locate Now.",
  robots: { index: false, follow: false },
};

export default async function AdminBillingPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=%2Fadmin%2Fbilling");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");

  const admin = await requireSession(undefined, ["SUPER_ADMIN"]);

  return (
    <AdminBillingClient
      admin={{ fullName: admin.fullName, email: admin.email }}
      testMode={process.env.BILLING_TEST_MODE !== "false"}
    />
  );
}

