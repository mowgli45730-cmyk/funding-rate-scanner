import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * Hyperliquid — public Info endpoint, no API key.
 * - POST /info {"type":"metaAndAssetCtxs"}
 *   → [ { universe: [{ name, isDelisted? }] }, [ { funding, ... } ] ]  (same index = same asset)
 * `funding` is the current HOURLY rate (decimal). Funding is paid every hour, on the hour.
 * The payload has no timestamp and no next-funding field: we use fetch time and the next full hour.
 */
const BASE = () => process.env.HYPERLIQUID_API_BASE || "https://api.hyperliquid.xyz";
const INTERVAL_H = 1;

type Meta = { universe: Array<{ name: string; isDelisted?: boolean }> };
type Ctx = { funding: string };

export function nextHour(now: number): number {
  const h = 3_600_000;
  return Math.floor(now / h) * h + h;
}

export const hyperliquid: ExchangeAdapter = {
  id: "hyperliquid",
  async fetchFunding(assets, signal) {
    const data = await fetchJson<[Meta, Ctx[]]>("hyperliquid", `${BASE()}/info`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs" }),
      signal,
    });
    if (!Array.isArray(data) || !Array.isArray(data[0]?.universe) || !Array.isArray(data[1])) {
      throw new ExchangeError("hyperliquid", "bad_response", "unexpected metaAndAssetCtxs payload");
    }
    const [meta, ctxs] = data;
    const now = Date.now();
    const index = new Map<string, number>();
    meta.universe.forEach((u, i) => {
      if (!u.isDelisted) index.set(u.name, i);
    });

    const out: FundingRate[] = [];
    for (const cfg of assets) {
      const symbol = symbolFor("hyperliquid", cfg);
      const i = index.get(symbol);
      if (i === undefined) continue;
      const rate = parseNum(ctxs[i]?.funding);
      if (rate === null) continue;
      out.push(
        makeFundingRate({
          exchange: "hyperliquid",
          asset: cfg.asset,
          symbol,
          rawRate: rate,
          apiValue: ctxs[i].funding,
          intervalHours: INTERVAL_H,
          nextFundingTime: nextHour(now),
          timestamp: now,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
