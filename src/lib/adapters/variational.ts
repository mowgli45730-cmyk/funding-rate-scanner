import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * Variational (Omni) — public read-only API, no API key. Docs: https://docs.variational.io/technical-documentation/api
 * - GET /metadata/stats → { listings: [{ ticker, funding_rate, funding_interval_s, quotes: { updated_at } }] }
 * Unit (verified 2026-09-27): `funding_rate` is an ANNUALIZED decimal. The baseline 0.01 % per 8h
 * appears as 0.1095 (= 0.0001 × 3 × 365). So the rate basis is 365 × 24 = 8760 hours.
 * No next-funding field → N/A. Rate limit: 10 requests / 10 s per IP → covered by the server cache.
 */
const BASE = () => process.env.VARIATIONAL_API_BASE || "https://omni-client-api.prod.ap-northeast-1.variational.io";
const HOURS_PER_YEAR = 365 * 24;

type Listing = { ticker: string; funding_rate: string; funding_interval_s: number | string; quotes?: { updated_at?: string } };

export const variational: ExchangeAdapter = {
  id: "variational",
  async fetchFunding(assets, signal) {
    const data = await fetchJson<{ listings: Listing[] }>("variational", `${BASE()}/metadata/stats`, { signal });
    if (!data || !Array.isArray(data.listings)) throw new ExchangeError("variational", "bad_response", "listings missing");
    const byTicker = new Map(data.listings.map((l) => [l.ticker, l]));
    const now = Date.now();

    const out: FundingRate[] = [];
    for (const cfg of assets) {
      const symbol = symbolFor("variational", cfg);
      const l = byTicker.get(symbol);
      const rate = parseNum(l?.funding_rate);
      const intervalS = parseNum(l?.funding_interval_s);
      if (!l || rate === null) continue;
      const updated = l.quotes?.updated_at ? Date.parse(l.quotes.updated_at) : NaN;
      out.push(
        makeFundingRate({
          exchange: "variational",
          asset: cfg.asset,
          symbol,
          rawRate: rate,
          apiValue: l.funding_rate,
          rateBasisHours: HOURS_PER_YEAR,
          intervalHours: intervalS && intervalS > 0 ? intervalS / 3600 : 8,
          intervalAssumed: !(intervalS && intervalS > 0),
          nextFundingTime: null,
          timestamp: Number.isFinite(updated) ? updated : now,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
