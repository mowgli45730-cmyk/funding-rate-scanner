import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, ExchangeId, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * Adapter factory for Binance-style futures APIs (Binance USDⓈ-M, and Aster which clones it).
 * - GET /fapi/v1/premiumIndex → lastFundingRate (decimal, per interval), nextFundingTime (ms), time (ms)
 * - GET /fapi/v1/fundingInfo  → fundingIntervalHours for symbols whose interval differs from the 8h default
 *   (on Aster it varies per symbol: 1h / 2h / 4h / 8h).
 */
export function binanceLike(id: ExchangeId, base: () => string): ExchangeAdapter {
  const DEFAULT_INTERVAL_H = 8;
  const INFO_TTL_MS = 60 * 60 * 1000;
  const INFO_RETRY_MS = 60_000;
  let infoCache: { at: number; map: Map<string, number> } | null = null;
  let infoFailedAt = 0;

  type PremiumIndex = { symbol: string; lastFundingRate: string; nextFundingTime: number; time: number };
  type FundingInfo = { symbol: string; fundingIntervalHours: number };

  async function getIntervals(signal?: AbortSignal): Promise<Map<string, number> | null> {
    if (infoCache && Date.now() - infoCache.at < INFO_TTL_MS) return infoCache.map;
    if (Date.now() - infoFailedAt < INFO_RETRY_MS) return infoCache?.map ?? null;
    try {
      const info = await fetchJson<FundingInfo[]>(id, `${base()}/fapi/v1/fundingInfo`, { signal });
      if (!Array.isArray(info)) throw new Error("bad fundingInfo");
      const map = new Map<string, number>();
      for (const i of info) {
        const h = parseNum(i.fundingIntervalHours);
        if (i.symbol && h && h > 0) map.set(i.symbol, h);
      }
      infoCache = { at: Date.now(), map };
      return map;
    } catch {
      infoFailedAt = Date.now();
      return infoCache?.map ?? null;
    }
  }

  return {
    id,
    async fetchFunding(assets, signal) {
      const [data, intervals] = await Promise.all([
        fetchJson<PremiumIndex[]>(id, `${base()}/fapi/v1/premiumIndex`, { signal }),
        getIntervals(signal),
      ]);
      if (!Array.isArray(data)) throw new ExchangeError(id, "bad_response", "premiumIndex is not an array");
      const bySymbol = new Map(data.map((d) => [d.symbol, d]));
      const now = Date.now();

      const out: FundingRate[] = [];
      for (const cfg of assets) {
        const symbol = symbolFor(id, cfg);
        const d = bySymbol.get(symbol);
        const rate = parseNum(d?.lastFundingRate);
        if (!d || rate === null) continue;
        const next = parseNum(d.nextFundingTime);
        out.push(
          makeFundingRate({
            exchange: id,
            asset: cfg.asset,
            symbol,
            rawRate: rate,
            apiValue: d.lastFundingRate,
            intervalHours: intervals?.get(symbol) ?? DEFAULT_INTERVAL_H,
            intervalAssumed: intervals === null,
            nextFundingTime: next && next > 0 ? next : null,
            timestamp: parseNum(d.time) ?? now,
          }),
        );
      }
      return { rates: out, unavailable: [] };
    },
  };
}
