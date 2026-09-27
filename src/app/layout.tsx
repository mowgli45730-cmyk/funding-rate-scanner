import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// SITE_URL (set it in production) -> Vercel's production domain -> localhost for dev.
const SITE_URL =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const TITLE = "Funding Rate Scanner — Compare Crypto Funding Rates";
const DESCRIPTION = "Compare real-time crypto perpetual funding rates across major exchanges.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: "Funding Rate Scanner", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: "#0b0e13", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Vercel Web Analytics (free plan: page views, visitors, referrers — no cookies). Enable it in the Vercel project; the script only exists on Vercel. */}
        {process.env.VERCEL ? <Analytics /> : null}
      </body>
    </html>
  );
}
