import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";
import { nextHour } from "./hyperliquid";

/**
 * Arcus (dYdX team × Robinhood Crypto, Robinhood Chain) — public REST API, no API key.
 * Docs: https://docs.arcus.xyz/api-reference/public/get-markets
 * - GET /v1/markets → { markets: [{ marketDisplayName: "BTC-USD", status: "ONLINE", fundingRate,
 *   nextFundingRate, nextFundingAt, volume24hNotional, openInterest, isOutsideRth, ... }] }
 * Unit (verified 2026-10-01): rates are HOURLY decimals; funding is paid every hour
 * (docs.arcus.xyz/concepts/perpetuals/funding: crypto base rate "0.01% per 8h" → 0.0000125 / h on BTC-USD).
 * `fundingRate` = last settled hour; `nextFundingRate` = predicted rate paid at `nextFundingAt`
 * (epoch SECONDS, top of the next hour). Like Hyperliquid's live `funding`, we show the predicted rate,
 * falling back to the last settled one.
 * Equity / ETF markets: outside regular hours (20:00–04:00 ET) funding is locked to SOFR + 0.5 %/yr.
 * TradFi markets are ETFs (GLD, SLV, USO, SPY, QQQ) → shown with an "ETF" badge.
 */
const BASE = () => process.env.ARCUS_API_BASE || "https://api.arcus.xyz";

type Market = {
  marketDisplayName: string;
  status?: string;
  fundingRate?: string | number | null;
  nextFundingRate?: string | number | null;
  nextFundingAt?: string | number | null;
};
type Resp = { markets: Market[] };

/** Accepts ISO strings or epoch seconds / ms / µs. Returns ms, or null. */
export function toMs(v: unknown): number | null {
  if (typeof v === "string" && v.trim() !== "" && Number.isNaN(Number(v))) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  const n = parseNum(v);
  if (n === null || n <= 0) return null;
  if (n >= 1e14) return Math.floor(n / 1000); // µs
  if (n >= 1e11) return n; // ms
  return n * 1000; // s
}

export const arcus: ExchangeAdapter = {
  id: "arcus",
  async fetchFunding(assets, signal) {
    const data = await fetchJson<Resp>("arcus", `${BASE()}/v1/markets`, { signal });
    if (!data || !Array.isArray(data.markets)) throw new ExchangeError("arcus", "bad_response", "markets missing");
    const bySymbol = new Map(data.markets.map((m) => [m.marketDisplayName, m]));
    const now = Date.now();

    const out: FundingRate[] = [];
    for (const cfg of assets) {
      const symbol = symbolFor("arcus", cfg);
      const m = bySymbol.get(symbol);
      if (!m || (m.status && m.status !== "ONLINE")) continue;
      const predicted = parseNum(m.nextFundingRate);
      const value = predicted !== null ? m.nextFundingRate : m.fundingRate;
      const rate = predicted ?? parseNum(m.fundingRate);
      if (rate === null) continue;
      const next = toMs(m.nextFundingAt);
      out.push(
        makeFundingRate({
          exchange: "arcus",
          asset: cfg.asset,
          symbol,
          rawRate: rate,
          apiValue: value as string | number,
          rateBasisHours: 1,
          intervalHours: 1,
          nextFundingTime: next !== null && next > now ? next : nextHour(now),
          timestamp: now,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
