import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * Bybit V5 — public market endpoints, no API key.
 * - GET /v5/market/tickers?category=linear          → fundingRate (decimal, per interval), nextFundingTime (ms string)
 * - GET /v5/market/instruments-info?category=linear → fundingInterval (MINUTES)
 * Bybit returns HTTP 200 with retCode != 0 on errors (10006 = rate limit).
 */
const BASE = () => process.env.BYBIT_API_BASE || "https://api.bybit.com";
const DEFAULT_INTERVAL_H = 8;
const INFO_TTL_MS = 60 * 60 * 1000;

type Envelope<T> = { retCode: number; retMsg: string; result: T; time?: number };
type Ticker = { symbol: string; fundingRate: string; nextFundingTime: string; fundingIntervalHour?: string };
type Instrument = { symbol: string; fundingInterval?: number | string };

function unwrap<T>(env: Envelope<T>): T {
  if (!env || typeof env.retCode !== "number") throw new ExchangeError("bybit", "bad_response", "unexpected payload");
  if (env.retCode === 10006 || env.retCode === 10018) throw new ExchangeError("bybit", "rate_limited", env.retMsg);
  if (env.retCode !== 0) throw new ExchangeError("bybit", "http_error", `retCode ${env.retCode}: ${env.retMsg}`);
  return env.result;
}

let infoCache: { at: number; map: Map<string, number> } | null = null;
/** After a failure, don't retry the interval endpoint for a minute (avoids adding a timeout to every cycle). */
let infoFailedAt = 0;
const INFO_RETRY_MS = 60_000;

async function getIntervals(signal?: AbortSignal): Promise<Map<string, number> | null> {
  if (infoCache && Date.now() - infoCache.at < INFO_TTL_MS) return infoCache.map;
  if (Date.now() - infoFailedAt < INFO_RETRY_MS) return infoCache?.map ?? null;
  try {
    const map = new Map<string, number>();
    let cursor = "";
    for (let page = 0; page < 5; page++) {
      const url = `${BASE()}/v5/market/instruments-info?category=linear&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = unwrap(await fetchJson<Envelope<{ list: Instrument[]; nextPageCursor?: string }>>("bybit", url, { signal }));
      for (const i of res.list ?? []) {
        const min = parseNum(i.fundingInterval);
        if (i.symbol && min && min > 0) map.set(i.symbol, min / 60);
      }
      cursor = res.nextPageCursor ?? "";
      if (!cursor) break;
    }
    infoCache = { at: Date.now(), map };
    return map;
  } catch {
    infoFailedAt = Date.now();
    return infoCache?.map ?? null;
  }
}

export const bybit: ExchangeAdapter = {
  id: "bybit",
  async fetchFunding(assets, signal) {
    const [env, intervals] = await Promise.all([
      fetchJson<Envelope<{ list: Ticker[] }>>("bybit", `${BASE()}/v5/market/tickers?category=linear`, { signal }),
      getIntervals(signal),
    ]);
    const result = unwrap(env);
    if (!Array.isArray(result?.list)) throw new ExchangeError("bybit", "bad_response", "tickers list missing");
    const bySymbol = new Map(result.list.map((t) => [t.symbol, t]));
    const ts = parseNum(env.time) ?? Date.now();

    const out: FundingRate[] = [];
    for (const cfg of assets) {
      const symbol = symbolFor("bybit", cfg);
      const t = bySymbol.get(symbol);
      const rate = parseNum(t?.fundingRate);
      if (!t || rate === null) continue;
      const fromTicker = parseNum(t.fundingIntervalHour);
      const fromInfo = intervals?.get(symbol);
      const interval = fromTicker && fromTicker > 0 ? fromTicker : fromInfo;
      const next = parseNum(t.nextFundingTime);
      out.push(
        makeFundingRate({
          exchange: "bybit",
          asset: cfg.asset,
          symbol,
          rawRate: rate,
          intervalHours: interval ?? DEFAULT_INTERVAL_H,
          intervalAssumed: interval === undefined,
          nextFundingTime: next && next > 0 ? next : null,
          timestamp: ts,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
