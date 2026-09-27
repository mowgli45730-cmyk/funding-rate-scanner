import Scanner from "@/components/Scanner";
import { getSnapshot } from "@/lib/aggregator";
import { publicExchanges } from "@/config/exchanges";
import type { FundingSnapshot } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Home() {
  // Server-render the first snapshot: fast first paint, and real numbers in the HTML for SEO.
  let initial: FundingSnapshot | null = null;
  try {
    initial = await getSnapshot();
  } catch {
    initial = null;
  }
  const exchanges = publicExchanges();

  return (
    <main className="page">
      <header className="hero">
        <h1>Funding Rate Scanner</h1>
        <p className="subtitle">Compare perpetual funding rates across major crypto exchanges.</p>
      </header>

      <Scanner initial={initial} exchanges={exchanges} />

      <footer className="footer">
        <p>Some exchange links may be affiliate links. We may earn a commission if you trade through them. Rankings are based only on funding data, never on commissions.</p>
        <p>Top perp DEX by volume and open interest (DefiLlama). Data from each venue's official public API: Hyperliquid, Aster, Lighter, Variational, edgeX and GRVT. Funding rates change continuously and the current value is an estimate until settlement. Not financial advice.</p>
      </footer>
    </main>
  );
}
