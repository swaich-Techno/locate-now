import { redirect } from "next/navigation";
import { getSession, requireSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=%2Fadmin%2Fbilling");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");

  await requireSession(undefined, ["SUPER_ADMIN"]);
  redirect("/admin/billing");
}

