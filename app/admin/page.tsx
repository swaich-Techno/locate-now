import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login?next=%2Fadmin%2Fbilling");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fadmin%2Fbilling");
  }
  redirect("/admin/billing");
}
