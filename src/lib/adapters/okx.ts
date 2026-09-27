import { ExchangeError, fetchJson, mapLimit } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * OKX V5 — public endpoint, no API key. One call per instrument.
 * - GET /api/v5/public/funding-rate?instId=BTC-USDT-SWAP
 *   → fundingRate (decimal, current period), fundingTime (ms, upcoming settlement),
 *     nextFundingTime (ms, the settlement after that), ts (ms)
 * Rate limit: 20 requests / 2 s per IP. OKX returns code != "0" on errors
 * (50011 = rate limit, 51001 = instrument does not exist).
 */
const BASE = () => process.env.OKX_API_BASE || "https://www.okx.com";
const DEFAULT_INTERVAL_H = 8;
const CONCURRENCY = 5;

type Envelope = { code: string; msg: string; data: Array<{ instId: string; fundingRate: string; fundingTime: string; nextFundingTime?: string; ts: string }> };

export const okx: ExchangeAdapter = {
  id: "okx",
  async fetchFunding(assets, signal) {
    const results = await mapLimit(assets, CONCURRENCY, async (cfg) => {
      const symbol = symbolFor("okx", cfg);
      try {
        const env = await fetchJson<Envelope>("okx", `${BASE()}/api/v5/public/funding-rate?instId=${encodeURIComponent(symbol)}`, { signal, parse4xxBody: true });
        if (env?.code === "51001") return { cfg, symbol, missing: true as const };
        if (env?.code === "50011") throw new ExchangeError("okx", "rate_limited", env.msg || "rate limited");
        if (env?.code !== "0") throw new ExchangeError("okx", "http_error", `code ${env?.code}: ${env?.msg}`);
        return { cfg, symbol, row: env.data?.[0] };
      } catch (err) {
        return { cfg, symbol, error: err as ExchangeError };
      }
    });

    // If every request failed, the exchange is down: surface the error.
    const errors = results.filter((r) => "error" in r && r.error);
    if (errors.length === results.length && errors.length > 0) {
      const e = (errors[0] as { error: ExchangeError }).error;
      throw e instanceof ExchangeError ? e : new ExchangeError("okx", "network", String(e));
    }

    const out: FundingRate[] = [];
    for (const r of results) {
      if (!("row" in r) || !r.row) continue;
      const rate = parseNum(r.row.fundingRate);
      if (rate === null) continue;
      const fundingTime = parseNum(r.row.fundingTime);
      const nextAfter = parseNum(r.row.nextFundingTime);
      const derived = fundingTime && nextAfter && nextAfter > fundingTime ? (nextAfter - fundingTime) / 3_600_000 : null;
      out.push(
        makeFundingRate({
          exchange: "okx",
          asset: r.cfg.asset,
          symbol: r.symbol,
          rawRate: rate,
          intervalHours: derived ?? DEFAULT_INTERVAL_H,
          intervalAssumed: derived === null,
          nextFundingTime: fundingTime && fundingTime > 0 ? fundingTime : null,
          timestamp: parseNum(r.row.ts) ?? Date.now(),
        }),
      );
    }
    const unavailable = results.filter((r) => "error" in r && r.error).map((r) => r.cfg.asset);
    return { rates: out, unavailable };
  },
};
