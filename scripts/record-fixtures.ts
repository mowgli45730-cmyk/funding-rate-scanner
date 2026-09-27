/**
 * Records REAL responses from the MVP venues into tests/fixtures/dex/ (trimmed to the configured assets).
 * Run where the APIs are reachable:  npm run record:fixtures
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { A, RAW, getJson, postJson } from "./endpoints";

const dir = path.join(process.cwd(), "tests/fixtures/dex");
mkdirSync(dir, { recursive: true });
const save = (f: string, d: unknown) => writeFileSync(path.join(dir, f), JSON.stringify(d, null, 1));

async function main() {
  save("hyperliquid-metaAndAssetCtxs.json", (await postJson(RAW.hyperliquid, { type: "metaAndAssetCtxs" })).body);
  const li = (await getJson(RAW.lighter)).body;
  li.funding_rates = li.funding_rates.filter((r: any) => A.includes(r.symbol));
  save("lighter-funding-rates.json", li);
  const va = (await getJson(RAW.variational)).body;
  va.listings = va.listings.filter((l: any) => A.includes(l.ticker));
  save("variational-stats.json", va);
  const em = (await getJson(RAW.edgexMeta)).body;
  em.data.contractList = em.data.contractList.filter((c: any) => A.some((a) => c.contractName === `${a}USDC`));
  em.data.coinList = []; em.data.multiChain = null; em.data.campaign = null;
  save("edgex-meta.json", em);
  save("edgex-funding.json", (await getJson(RAW.edgexFunding(em.data.contractList.map((c: any) => c.contractId)))).body);
  const gi = await postJson(RAW.grvtInstruments, { kind: ["PERPETUAL"], is_active: true, limit: 1000 });
  gi.body.result = gi.body.result.filter((i: any) => A.some((a) => i.instrument === `${a}_USDT_Perp`));
  save("grvt-instruments.json", { status: gi.status, body: gi.body });
  const tickers: Record<string, unknown> = {};
  for (const a of A) { const t = await postJson(RAW.grvtTicker, { instrument: `${a}_USDT_Perp` }); tickers[`${a}_USDT_Perp`] = { status: t.status, body: t.body }; }
  const u = await postJson(RAW.grvtTicker, { instrument: "NOTAREALCOIN_USDT_Perp" });
  tickers.__unknown__ = { status: u.status, body: u.body };
  save("grvt-tickers.json", tickers);
  const ap = await getJson(RAW.asterPremium);
  if (ap.status === 200) {
    save("aster-premiumIndex.json", ap.body.filter((d: any) => A.some((a) => d.symbol === `${a}USDT`)));
    save("aster-fundingInfo.json", (await getJson(RAW.asterInfo)).body);
  } else console.warn(`Aster not reachable from here (HTTP ${ap.status}) — skipped`);
  save("_meta.json", { recordedAt: new Date().toISOString() });
  console.log(`Recorded real responses into ${dir}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
