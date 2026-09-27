/** Raw official endpoints of the MVP venues, used by verify-live and record-fixtures. */
import { ASSETS } from "../src/config/assets";

export const A = ASSETS.map((a) => a.asset);

export const RAW = {
  hyperliquid: "https://api.hyperliquid.xyz/info",
  lighter: "https://mainnet.zklighter.elliot.ai/api/v1/funding-rates",
  variational: "https://omni-client-api.prod.ap-northeast-1.variational.io/metadata/stats",
  asterPremium: "https://fapi.asterdex.com/fapi/v1/premiumIndex",
  asterInfo: "https://fapi.asterdex.com/fapi/v1/fundingInfo",
  edgexMeta: "https://edgex-prod-v2.edgex.exchange/api/v2/public/meta/getMetaData",
  edgexFunding: (ids: string[]) => `https://edgex-prod-v2.edgex.exchange/api/v2/public/funding/getLatestFundingRate?${ids.map((i) => `contractId=${i}`).join("&")}`,
  grvtInstruments: "https://market-data.grvt.io/full/v1/instruments",
  grvtTicker: "https://market-data.grvt.io/full/v1/ticker",
};

export async function getJson(url: string, init?: RequestInit): Promise<{ status: number; body: any; ms: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch {}
    return { status: res.status, body, ms: Date.now() - t0 };
  } catch (e) {
    return { status: 0, body: String(e), ms: Date.now() - t0 };
  }
}

export const postJson = (url: string, body: unknown) =>
  getJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Fetch every venue's raw data and return, per venue, the expected 8h-% value per asset (independent formulas). */
export async function rawExpected() {
  const out: Record<string, { status: number; ms: number; values: Map<string, number> }> = {};

  const hl = await postJson(RAW.hyperliquid, { type: "metaAndAssetCtxs" });
  out.hyperliquid = { status: hl.status, ms: hl.ms, values: new Map() };
  if (hl.status === 200) hl.body[0].universe.forEach((u: any, i: number) => A.includes(u.name) && !u.isDelisted && out.hyperliquid.values.set(u.name, Number(hl.body[1][i].funding) * 800));

  const li = await getJson(RAW.lighter);
  out.lighter = { status: li.status, ms: li.ms, values: new Map() };
  if (li.status === 200) for (const r of li.body.funding_rates) if (r.exchange === "lighter" && A.includes(r.symbol)) out.lighter.values.set(r.symbol, Number(r.rate) * 100);

  const va = await getJson(RAW.variational);
  out.variational = { status: va.status, ms: va.ms, values: new Map() };
  if (va.status === 200) for (const l of va.body.listings) if (A.includes(l.ticker)) out.variational.values.set(l.ticker, (Number(l.funding_rate) * 800) / 8760);

  const [ap, ai] = await Promise.all([getJson(RAW.asterPremium), getJson(RAW.asterInfo)]);
  out.aster = { status: ap.status, ms: ap.ms, values: new Map() };
  if (ap.status === 200 && ai.status === 200) {
    const iv = new Map<string, number>(ai.body.map((i: any) => [i.symbol, Number(i.fundingIntervalHours)]));
    for (const d of ap.body) { const a = d.symbol.replace(/USDT$/, ""); if (A.includes(a) && d.symbol === `${a}USDT`) out.aster.values.set(a, (Number(d.lastFundingRate) * 800) / (iv.get(d.symbol) ?? 8)); }
  }

  const em = await getJson(RAW.edgexMeta);
  out.edgex = { status: em.status, ms: em.ms, values: new Map() };
  if (em.status === 200) {
    const cs = em.body.data.contractList.filter((c: any) => A.some((a) => c.contractName === `${a}USDC`));
    const ef = await getJson(RAW.edgexFunding(cs.map((c: any) => c.contractId)));
    for (const f of ef.body?.data ?? []) {
      const a = cs.find((c: any) => c.contractId === f.contractId).contractName.replace(/USDC$/, "");
      out.edgex.values.set(a, (Number(f.fundingRate) * 800) / (Number(f.fundingRateIntervalMin) / 60));
    }
  }

  const gi = await postJson(RAW.grvtInstruments, { kind: ["PERPETUAL"], is_active: true, limit: 1000 });
  out.grvt = { status: gi.status, ms: gi.ms, values: new Map() };
  if (gi.status === 200) {
    const iv = new Map<string, number>(gi.body.result.map((i: any) => [i.instrument, Number(i.funding_interval_hours)]));
    for (const a of A) {
      const t = await postJson(RAW.grvtTicker, { instrument: `${a}_USDT_Perp` });
      if (t.status === 200 && t.body.result) out.grvt.values.set(a, (Number(t.body.result.funding_rate) * 8) / (iv.get(`${a}_USDT_Perp`) ?? 8));
    }
  }
  return out;
}
