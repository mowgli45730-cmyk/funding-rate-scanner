import { ExchangeError, fetchJson } from "../http";
import { makeFundingRate, parseNum } from "../normalize";
import type { ExchangeAdapter, FundingRate } from "../types";
import { symbolFor } from "./symbols";

/**
 * edgeX (V2) — public API, no API key. Docs: https://edgex-1.gitbook.io/edgeX-documentation/api-v2/public-api/funding-api
 * Base URL from the official docs: https://edgex-prod-v2.edgex.exchange (the older pro.edgex.exchange V1 now returns empty data).
 * - GET /api/v2/public/meta/getMetaData → contractList [{ contractId, contractName ("BTCUSDC"), fundingRateIntervalMin }]
 * - GET /api/v2/public/funding/getLatestFundingRate?contractId=…&contractId=… → [{ contractId, fundingRate (decimal per interval),
 *   fundingTime (start of the current period, ms), fundingTimestamp (data time, ms), fundingRateIntervalMin }]
 * Next funding = fundingTime + interval (derived; verified: fundingTime 08:00 UTC, interval 240 min → 12:00 UTC).
 */
const BASE = () => process.env.EDGEX_API_BASE || "https://edgex-prod-v2.edgex.exchange";
const META_TTL_MS = 60 * 60 * 1000;

type Envelope<T> = { code: string; data: T; msg: string | null };
type Contract = { contractId: string; contractName: string; fundingRateIntervalMin?: string; enableTrade?: boolean };
type Funding = { contractId: string; fundingRate: string; fundingTime: string; fundingTimestamp: string; fundingRateIntervalMin: string };

let metaCache: { at: number; byName: Map<string, Contract> } | null = null;

function unwrap<T>(env: Envelope<T>): T {
  if (!env || env.code !== "SUCCESS") throw new ExchangeError("edgex", "http_error", `code ${env?.code}: ${env?.msg ?? ""}`);
  return env.data;
}

async function contracts(signal?: AbortSignal): Promise<Map<string, Contract>> {
  if (metaCache && Date.now() - metaCache.at < META_TTL_MS) return metaCache.byName;
  try {
    const data = unwrap(await fetchJson<Envelope<{ contractList: Contract[] }>>("edgex", `${BASE()}/api/v2/public/meta/getMetaData`, { signal }));
    if (!Array.isArray(data?.contractList)) throw new ExchangeError("edgex", "bad_response", "contractList missing");
    metaCache = { at: Date.now(), byName: new Map(data.contractList.map((c) => [c.contractName, c])) };
    return metaCache.byName;
  } catch (err) {
    if (metaCache) return metaCache.byName; // keep the last known mapping
    throw err;
  }
}

export const edgex: ExchangeAdapter = {
  id: "edgex",
  async fetchFunding(assets, signal) {
    const byName = await contracts(signal);
    const wanted = assets
      .map((cfg) => ({ cfg, symbol: symbolFor("edgex", cfg) }))
      .map((w) => ({ ...w, contract: byName.get(w.symbol) }))
      .filter((w) => w.contract && w.contract.enableTrade !== false);
    if (wanted.length === 0) return { rates: [], unavailable: [] };

    const qs = wanted.map((w) => `contractId=${encodeURIComponent(w.contract!.contractId)}`).join("&");
    const list = unwrap(await fetchJson<Envelope<Funding[]>>("edgex", `${BASE()}/api/v2/public/funding/getLatestFundingRate?${qs}`, { signal }));
    if (!Array.isArray(list)) throw new ExchangeError("edgex", "bad_response", "funding data is not an array");
    const byId = new Map(list.map((f) => [f.contractId, f]));
    const now = Date.now();

    const out: FundingRate[] = [];
    for (const w of wanted) {
      const f = byId.get(w.contract!.contractId);
      const rate = parseNum(f?.fundingRate);
      if (!f || rate === null) continue;
      const min = parseNum(f.fundingRateIntervalMin) ?? parseNum(w.contract!.fundingRateIntervalMin);
      const start = parseNum(f.fundingTime);
      out.push(
        makeFundingRate({
          exchange: "edgex",
          asset: w.cfg.asset,
          symbol: w.symbol,
          rawRate: rate,
          apiValue: f.fundingRate,
          intervalHours: min && min > 0 ? min / 60 : 4,
          intervalAssumed: !(min && min > 0),
          nextFundingTime: start && min ? start + min * 60_000 : null,
          timestamp: parseNum(f.fundingTimestamp) ?? now,
        }),
      );
    }
    return { rates: out, unavailable: [] };
  },
};
