import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";
import { nextHour } from "./hyperliquid";

/**
 * Lighter — public REST API, no API key. Docs: https://apidocs.lighter.xyz/reference/funding-rates
 * - GET /api/v1/funding-rates → { code, funding_rates: [{ market_id, exchange, symbol, rate }] }
 *   The list also contains Binance / Bybit / Hyperliquid rates: we keep exchange === "lighter" only.
 * Unit (verified 2026-09-27 against Hyperliquid's own API): `rate` is a decimal on an **8-hour basis**
 * (HL hourly 0.0000125 appears as 0.0001). Lighter settles funding every hour (docs.lighter.xyz/trading/funding).
 * Rate limit: 60 requests/min per IP for standard accounts → covered by the server cache.
 */
const BASE = () => process.env.LIGHTER_API_BASE || "https://mainnet.zklighter.elliot.ai";

type Resp = { code: number; funding_rates: Array<{ market_id: number; exchange: string; symbol: string; rate: number | string }> };

export const lighter: ExchangeAdapter = {
  id: "lighter",
  async fetchFunding(assets, signal) {
    const data = await fetchJson<Resp>("lighter", `${BASE()}/api/v1/funding-rates`, { signal });
    if (!data || !Array.isArray(data.funding_rates)) throw new ExchangeError("lighter", "bad_response", "funding_rates missing");
    if (data.code !== 200 && data.code !== undefined) throw new ExchangeError("lighter", "http_error", `code ${data.code}`);
    const own = new Map(data.funding_rates.filter((r) => r.exchange === "lighter").map((r) => [r.symbol, r]));
    const now = Date.now();

    const out: FundingRate[] = [];
    for (const cfg of assets) {
      const symbol = symbolFor("lighter", cfg);
      const r = own.get(symbol);
      const rate = parseNum(r?.rate);
      if (!r || rate === null) continue;
      out.push(
        makeFundingRate({
          exchange: "lighter",
          asset: cfg.asset,
          symbol,
          rawRate: rate,
          apiValue: r.rate,
          rateBasisHours: 8,
          intervalHours: 1,
          nextFundingTime: nextHour(now),
          timestamp: now,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
