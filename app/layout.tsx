import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Locate Now — Live location, without the guesswork",
    template: "%s | Locate Now",
  },
  description:
    "Create secure, expiring location links and follow live field activity from one clear dispatch workspace.",
  applicationName: "Locate Now",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "Locate Now — Live location, without the guesswork",
    description:
      "Consent-first live location tracking for dispatch teams and field operations.",
    type: "website",
    images: [{ url: "/og.png", width: 1536, height: 1024, alt: "Locate Now live dispatch workspace" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Locate Now — Live location, without the guesswork",
    description:
      "Consent-first live location tracking for dispatch teams and field operations.",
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
