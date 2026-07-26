import type { Metadata } from "next";
import { TrackingClient } from "./tracking-client";

export const metadata: Metadata = {
  title: "Secure live tracking",
  description: "Share your live location with a verified Locate Now request.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function TrackPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <TrackingClient token={token} />;
}
