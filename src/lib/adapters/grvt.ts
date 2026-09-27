import { ExchangeError, fetchJson, mapLimit } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * GRVT — public market-data API, no API key. Docs: https://api-docs.grvt.io/market_data_api/
 * - POST /full/v1/instruments {kind:["PERPETUAL"], is_active:true} → funding_interval_hours per instrument
 * - POST /full/v1/ticker {instrument:"BTC_USDT_Perp"} → funding_rate, next_funding_time (ns), event_time (ns)
 * Unit (verified 2026-09-27): `funding_rate` is in **PERCENT** per interval ("0.01" = 0.01 % per 8h).
 * Unknown instruments return HTTP 400 (code 1003) → treated as "not listed".
 */
const BASE = () => process.env.GRVT_API_BASE || "https://market-data.grvt.io";
const INFO_TTL_MS = 60 * 60 * 1000;
const CONCURRENCY = 5;

type Instrument = { instrument: string; funding_interval_hours?: number };
type Ticker = { instrument: string; funding_rate: string; next_funding_time?: string; event_time?: string };

let infoCache: { at: number; map: Map<string, number> } | null = null;

const post = <T>(path: string, body: unknown, signal?: AbortSignal, parse4xxBody = false) =>
  fetchJson<T>("grvt", `${BASE()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
    parse4xxBody,
  });

const nsToMs = (v: unknown) => {
  const n = parseNum(v);
  return n && n > 0 ? Math.round(n / 1e6) : null;
};

async function intervals(signal?: AbortSignal): Promise<Map<string, number> | null> {
  if (infoCache && Date.now() - infoCache.at < INFO_TTL_MS) return infoCache.map;
  try {
    const res = await post<{ result: Instrument[] }>("/full/v1/instruments", { kind: ["PERPETUAL"], is_active: true, limit: 1000 }, signal);
    const map = new Map<string, number>();
    for (const i of res?.result ?? []) {
      const h = parseNum(i.funding_interval_hours);
      if (i.instrument && h && h > 0) map.set(i.instrument, h);
    }
    infoCache = { at: Date.now(), map };
    return map;
  } catch {
    return infoCache?.map ?? null;
  }
}

export const grvt: ExchangeAdapter = {
  id: "grvt",
  async fetchFunding(assets, signal) {
    const map = await intervals(signal);
    const results = await mapLimit(assets, CONCURRENCY, async (cfg) => {
      const symbol = symbolFor("grvt", cfg);
      try {
        const res = await post<{ result?: Ticker; code?: number }>("/full/v1/ticker", { instrument: symbol }, signal, true);
        if (!res?.result) return { cfg, symbol, missing: true as const };
        return { cfg, symbol, t: res.result };
      } catch (err) {
        return { cfg, symbol, error: err as ExchangeError };
      }
    });

    const errors = results.filter((r) => "error" in r);
    if (errors.length === results.length && errors.length > 0) throw (errors[0] as { error: ExchangeError }).error;

    const now = Date.now();
    const out: FundingRate[] = [];
    for (const r of results) {
      if (!("t" in r) || !r.t) continue;
      const pct = parseNum(r.t.funding_rate);
      if (pct === null) continue;
      const iv = map?.get(r.symbol);
      out.push(
        makeFundingRate({
          exchange: "grvt",
          asset: r.cfg.asset,
          symbol: r.symbol,
          rawRate: pct / 100, // API value is already a percentage
          apiValue: `${r.t.funding_rate}%`,
          intervalHours: iv ?? 8,
          intervalAssumed: iv === undefined,
          nextFundingTime: nsToMs(r.t.next_funding_time),
          timestamp: nsToMs(r.t.event_time) ?? now,
        }),
      );
    }
    return { rates: out, unavailable: results.filter((r) => "error" in r).map((r) => r.cfg.asset) };
  },
};
