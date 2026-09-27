import Link from "next/link";
import Scanner from "@/components/Scanner";
import { getSnapshot } from "@/lib/aggregator";
import { publicExchanges } from "@/config/exchanges";
import type { FundingSnapshot, Market } from "@/lib/types";

const COPY: Record<Market, { h1: string; subtitle: string; sources: string }> = {
  crypto: {
    h1: "Funding Rate Scanner",
    subtitle: "Compare perpetual funding rates across major crypto exchanges.",
    sources: "Top perp DEX by volume and open interest (DefiLlama). Data from each venue's official public API: Hyperliquid, Aster, Lighter, Variational, edgeX and GRVT.",
  },
  tradfi: {
    h1: "TradFi Funding Rate Scanner",
    subtitle: "Compare perpetual funding rates on gold, silver, oil and US indices across on-chain venues.",
    sources: "Data from each venue's official public API: TradeXYZ (HIP-3 on Hyperliquid), Lighter, Variational, edgeX and GRVT.",
  },
};

/** Shared page shell: title, Crypto / TradFi tabs, server-rendered first snapshot, disclosures. */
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
    <main className="page">
      <header className="hero">
        <nav className="tabs" aria-label="Markets">
          <Link href="/" className={market === "crypto" ? "tab active" : "tab"} aria-current={market === "crypto" ? "page" : undefined} data-testid="tab-crypto">
            Crypto
          </Link>
          <Link href="/tradfi" className={market === "tradfi" ? "tab active" : "tab"} aria-current={market === "tradfi" ? "page" : undefined} data-testid="tab-tradfi">
            TradFi
          </Link>
        </nav>
        <h1>{copy.h1}</h1>
        <p className="subtitle">{copy.subtitle}</p>
      </header>

      <Scanner key={market} initial={initial} exchanges={publicExchanges(market)} market={market} />

      <footer className="footer">
        <p>Some exchange links may be affiliate links. We may earn a commission if you trade through them. Rankings are based only on funding data, never on commissions.</p>
        <p>{copy.sources} Funding rates change continuously and the current value is an estimate until settlement. Not financial advice.</p>
      </footer>
    </main>
  );
}
