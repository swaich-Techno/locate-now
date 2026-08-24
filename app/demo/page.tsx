import type { Metadata } from "next";
import { DemoClient } from "./demo-client";

export const metadata: Metadata = {
  title: "Safe location-request demo",
  description:
    "Try the Locate Now driver consent flow without creating an account or storing a location.",
  robots: { index: false, follow: false },
};

export default function DemoPage() {
  const appOrigin = (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  ).replace(/\/+$/, "");
  return <DemoClient demoUrl={`${appOrigin}/demo`} />;
}
