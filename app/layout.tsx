import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Locate Now — Consent-based location for trucking operations",
    template: "%s | Locate Now",
  },
  description:
    "Secure consent-based location requests for verified trucking, fleet repair, roadside, towing, and recovery operations.",
  applicationName: "Locate Now",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "Locate Now — Consent-based trucking location requests",
    description:
      "Secure location requests for verified trucking, fleet repair, and roadside operations.",
    type: "website",
    images: [{ url: "/og.png", width: 1536, height: 1024, alt: "Locate Now live dispatch workspace" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Locate Now — Consent-based trucking location requests",
    description:
      "Secure location requests for verified trucking, fleet repair, and roadside operations.",
    images: ["/og.png"],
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
