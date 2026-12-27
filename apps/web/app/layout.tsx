import type { Metadata, Viewport } from "next";
import { SITE_URL } from "@/lib/siteUrl";
import "./globals.css";

const description =
  "Seki stands between your AI agents and the tools they call. Safe actions go straight through. Suspicious ones wait until a person says yes.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Seki: a firewall for AI agent actions",
  description,
  openGraph: { title: "Seki", description, siteName: "Seki", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/fonts/geist-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/geist-mono-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <noscript>
          <style>{`.w>i{transform:none!important}`}</style>
        </noscript>
      </head>
      <body>{children}</body>
    </html>
  );
}
