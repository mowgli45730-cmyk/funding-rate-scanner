import Link from "next/link";
import Scanner from "@/components/Scanner";
import { getSnapshot } from "@/lib/aggregator";
import { publicExchanges } from "@/config/exchanges";
import type { FundingSnapshot, Market } from "@/lib/types";

const COPY: Record<Market, { eyebrow: string; h1: string; subtitle: string; sources: string }> = {
  crypto: {
    eyebrow: "Top perp DEX · 8-hour basis",
    h1: "Where is your long or short cheapest to hold?",
    subtitle: "Compare perpetual funding rates across major crypto exchanges — the largest perp DEXs, converted to one 8-hour basis.",
    sources: "Top perp DEX by volume and open interest (DefiLlama). Data from each venue's official public API: Hyperliquid, Aster, Lighter, Variational, edgeX, GRVT and Arcus.",
  },
  tradfi: {
    eyebrow: "TradFi perps on-chain · 8-hour basis",
    h1: "Gold, oil or index perps: where is funding cheapest?",
    subtitle: "Compare perpetual funding rates on gold, silver, WTI oil and US indices across on-chain venues, converted to one 8-hour basis.",
    sources: "Data from each venue's official public API: TradeXYZ (HIP-3 on Hyperliquid), Lighter, Variational, edgeX, GRVT and Arcus.",
  },
};

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 30 30" aria-hidden="true">
      <rect x="1" y="1" width="28" height="28" rx="8" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M7 19 L12 13 L16 17 L23 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Shared page shell: brand bar with Crypto / TradFi tabs, hero, server-rendered first snapshot, disclosures. */
export default async function ScannerPage({ market }: { market: Market }) {
  // Server-render the first snapshot: fast first paint, and real numbers in the HTML for SEO.
  let initial: FundingSnapshot | null = null;
  try {
    initial = await getSnapshot(market);
  } catch {
    initial = null;
  }
  const copy = COPY[market];

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-mark"><Logo /></span>
            <span className="brand-name">Funding Rate Scanner</span>
          </Link>
          <nav className="tabs" aria-label="Markets">
            <Link href="/" className={market === "crypto" ? "tab active" : "tab"} aria-current={market === "crypto" ? "page" : undefined} data-testid="tab-crypto">
              Crypto
            </Link>
            <Link href="/tradfi" className={market === "tradfi" ? "tab active" : "tab"} aria-current={market === "tradfi" ? "page" : undefined} data-testid="tab-tradfi">
              TradFi
            </Link>
          </nav>
        </div>
      </header>

      <main className="page">
        <Scanner
          key={market}
          initial={initial}
          exchanges={publicExchanges(market)}
          market={market}
          hero={
            <div className="hero-text">
              <div className="eyebrow">{copy.eyebrow}</div>
              <h1>{copy.h1}</h1>
              <p className="subtitle">{copy.subtitle}</p>
            </div>
          }
        />

        <footer className="footer">
          <p>{copy.sources} Funding rates change continuously and the current value is an estimate until settlement. Not financial advice.</p>
          <p className="footer-aff">Some exchange links may be affiliate links. We may earn a commission if you trade through them. Rankings are based only on funding data, never on commissions.</p>
        </footer>
      </main>
    </>
  );
}
