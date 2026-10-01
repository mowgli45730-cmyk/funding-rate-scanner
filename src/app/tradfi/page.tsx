import type { Metadata } from "next";
import ScannerPage from "@/components/ScannerPage";

export const dynamic = "force-dynamic";

const TITLE = "TradFi Funding Rates — Gold, Silver, Oil, US100, US500 Perps";
const DESCRIPTION = "Compare live perpetual funding rates on gold, silver, WTI oil, US 100 and US 500 across TradeXYZ, Lighter, Variational, edgeX, GRVT and Arcus.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/tradfi" },
  openGraph: { type: "website", url: "/tradfi", siteName: "Funding Rate Scanner", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function TradFi() {
  return <ScannerPage market="tradfi" />;
}
