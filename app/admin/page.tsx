import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getActiveSession(["SUPER_ADMIN"]);
  if (!session) redirect("/login?next=%2Fadmin%2Fbilling");
  redirect("/admin/billing");
}
