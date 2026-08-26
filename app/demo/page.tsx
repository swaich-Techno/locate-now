import type { Metadata } from "next";
import { DemoClient } from "./demo-client";

export const metadata: Metadata = {
  title: "Live two-device location demo",
  description:
    "Send a temporary driver link and receive consented coordinates in a two-device Locate Now demo.",
  robots: { index: false, follow: false },
};

export default function DemoPage() {
  return <DemoClient />;
}
