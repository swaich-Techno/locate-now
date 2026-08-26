import type { Metadata } from "next";
import { DemoRecipientClient } from "./recipient-client";

export const metadata: Metadata = {
  title: "Temporary location request demo",
  description: "Review and respond to a temporary Locate Now demo request.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function DemoRecipientPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <DemoRecipientClient token={token} />;
}
