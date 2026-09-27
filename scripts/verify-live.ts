/**
 * LIVE verification against the real venue APIs (run where the APIs are reachable:
 * your PC or the production server — not from a network that blocks them).
 *   1. Each official API responds
 *   2. The app's /api/v1/funding reports every venue OK
 *   3. Unit conversion is consistent on every served value
 *   4. Served values match the raw API values (live rates move → small tolerance)
 * Usage: npm run build && npm start   then   npm run verify:live [baseUrl]
 */
import { getJson, rawExpected } from "./endpoints";
import type { FundingSnapshot } from "../src/lib/types";

const APP = process.argv[2] || "http://localhost:3000";
const TOL = 0.002; // percentage points on the 8h basis
let failures = 0;
const ok = (m: string) => console.log(`  ✔ ${m}`);
const ko = (m: string) => { failures++; console.log(`  ✘ ${m}`); };

async function main() {
  const [app, raw] = await Promise.all([getJson(`${APP}/api/v1/funding`), rawExpected()]);

  console.log("1) Official APIs");
  for (const [v, r] of Object.entries(raw)) (r.status === 200 ? ok : ko)(`${v}: HTTP ${r.status} in ${r.ms}ms (${r.values.size} assets)`);

  console.log("\n2) App aggregation");
  if (app.status !== 200) { ko(`app /api/v1/funding HTTP ${app.status}`); process.exitCode = 1; return; }
  const snap = app.body as FundingSnapshot;
  for (const e of snap.exchanges) (e.ok ? ok : ko)(`${e.exchange}: ${e.ok ? "OK" : e.error?.kind} (${e.latencyMs}ms)${e.missingAssets.length ? ` — not listed: ${e.missingAssets.join(",")}` : ""}`);

  console.log("\n3) Unit conversion on every served value");
  let n = 0;
  for (const row of snap.rows) for (const r of Object.values(row.rates)) {
    const good = Math.abs(r!.fundingRatePercent - r!.fundingRate * 100) < 1e-9 && Math.abs(r!.fundingRate8hPercent - (r!.fundingRatePercent * 8) / r!.rateBasisHours) < 1e-9;
    good ? n++ : ko(`${row.asset}/${r!.exchange}: inconsistent conversion`);
  }
  ok(`${n} values consistent (percent = decimal × 100; 8h = percent × 8 / basis)`);

  console.log(`\n4) App vs raw API (8h basis, ±${TOL} pp)`);
  for (const row of snap.rows) for (const e of snap.exchanges) {
    const served = row.rates[e.exchange];
    const expected = raw[e.exchange]?.values.get(row.asset);
    if (served === undefined && expected === undefined) { ok(`${row.asset}/${e.exchange}: N/A on both sides`); continue; }
    if (served === undefined || expected === undefined) { ko(`${row.asset}/${e.exchange}: app=${served ? "value" : "N/A"} api=${expected !== undefined ? "value" : "missing"}`); continue; }
    const d = Math.abs(served.fundingRate8hPercent - expected);
    (d <= TOL ? ok : ko)(`${row.asset}/${e.exchange}: app ${served.fundingRate8hPercent.toFixed(5)}% vs API ${expected.toFixed(5)}%`);
  }
  console.log(failures ? `\n✘ ${failures} check(s) failed` : "\n✔ All live checks passed");
  process.exitCode = failures ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exit(1); });
