import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import { resolveAppOrigin } from "@/lib/app-origin";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(resolveAppOrigin()),
  title: {
    default: "Locate Now — Exact driver location from one secure link",
    template: "%s | Locate Now",
  },
  description:
    "Request a driver’s exact, permission-based location for roadside assistance, mobile truck repair, towing, and fleet dispatch—without a driver app.",
  keywords: [
    "driver location request",
    "roadside assistance location sharing",
    "truck breakdown location",
    "fleet dispatch location",
    "mobile truck repair location",
    "no-app driver tracking",
    "temporary live location",
  ],
  applicationName: "Locate Now",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "Exact driver location. One link.",
    description:
      "Send a secure, temporary location request. No driver app, account, or GPS hardware.",
    type: "website",
    images: [{ url: "/og-b2b.png", width: 1536, height: 1024, alt: "Locate Now exact driver location request preview" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Exact driver location. One link.",
    description:
      "Send a secure, temporary location request. No driver app, account, or GPS hardware.",
    images: ["/og-b2b.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
