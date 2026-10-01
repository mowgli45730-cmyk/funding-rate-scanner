// Mock upstream for e2e tests: replays REAL responses recorded from the official APIs on 2026-09-27
// (tests/fixtures/dex). Aster has no recording (its API refused our test location) → answers 503.
// Failure injection: GET /__control?down=lighter&mode=500|timeout|429  ·  GET /__control?reset=1
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

const PORT = Number(process.env.MOCK_PORT || 4010);
const dir = path.resolve(process.cwd(), "tests/fixtures/dex");
const load = (f) => JSON.parse(readFileSync(path.join(dir, f), "utf8"));
const fx = {
  hl: load("hyperliquid-metaAndAssetCtxs.json"),
  lighter: load("lighter-funding-rates.json"),
  variational: load("variational-stats.json"),
  edgexMeta: load("edgex-meta.json"),
  edgexFunding: load("edgex-funding.json"),
  grvtInstruments: load("grvt-instruments.json"),
  grvtTickers: load("grvt-tickers.json"),
  arcus: load("arcus-markets.json"),
};
// TradFi page fixtures (same venues, other symbols) merged into the same responses.
const tdir = path.resolve(process.cwd(), "tests/fixtures/tradfi");
const tload = (f) => JSON.parse(readFileSync(path.join(tdir, f), "utf8"));
fx.xyz = tload("tradexyz-metaAndAssetCtxs.json");
fx.lighter = { ...fx.lighter, funding_rates: [...fx.lighter.funding_rates, ...tload("lighter-funding-rates.json").funding_rates] };
fx.variational = { ...fx.variational, listings: [...fx.variational.listings, ...tload("variational-stats.json").listings] };
{
  const m = tload("edgex-meta.json"), f = tload("edgex-funding.json");
  fx.edgexMeta = { ...fx.edgexMeta, data: { ...fx.edgexMeta.data, contractList: [...fx.edgexMeta.data.contractList, ...m.data.contractList] } };
  fx.edgexFunding = { ...fx.edgexFunding, data: [...fx.edgexFunding.data, ...f.data] };
  const gi = tload("grvt-instruments.json"), gt = tload("grvt-tickers.json");
  fx.grvtInstruments = { ...fx.grvtInstruments, body: { ...fx.grvtInstruments.body, result: [...fx.grvtInstruments.body.result, ...gi.body.result] } };
  fx.grvtTickers = { ...fx.grvtTickers, ...gt };
}
const down = new Map([["aster", "503-no-recording"]]);

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => ok(b)); });

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname === "/__control") {
      if (url.searchParams.get("reset")) { down.clear(); down.set("aster", "503-no-recording"); }
      const ex = url.searchParams.get("down");
      if (ex) down.set(ex, url.searchParams.get("mode") || "500");
      return send(res, 200, { down: Object.fromEntries(down) });
    }
    const ex = url.pathname.split("/")[1];
    const mode = down.get(ex);
    if (mode === "timeout") return; // never answer
    if (mode === "429") return send(res, 429, "");
    if (mode) return send(res, 503, "Service Unavailable");

    const p = url.pathname.slice(ex.length + 1);
    if (ex === "hyperliquid" && p === "/info") {
      const body = JSON.parse((await readBody(req)) || "{}");
      return send(res, 200, body.dex === "xyz" ? fx.xyz : fx.hl);
    }
    if (ex === "lighter" && p === "/api/v1/funding-rates") return send(res, 200, fx.lighter);
    if (ex === "variational" && p === "/metadata/stats") return send(res, 200, fx.variational);
    if (ex === "edgex" && p === "/api/v2/public/meta/getMetaData") return send(res, 200, fx.edgexMeta);
    if (ex === "edgex" && p === "/api/v2/public/funding/getLatestFundingRate") {
      const ids = url.searchParams.getAll("contractId");
      return send(res, 200, { ...fx.edgexFunding, data: fx.edgexFunding.data.filter((d) => ids.includes(d.contractId)) });
    }
    if (ex === "grvt" && p === "/full/v1/instruments") return send(res, fx.grvtInstruments.status, fx.grvtInstruments.body);
    if (ex === "grvt" && p === "/full/v1/ticker") {
      const { instrument } = JSON.parse((await readBody(req)) || "{}");
      const t = fx.grvtTickers[instrument] ?? fx.grvtTickers.__unknown__;
      return send(res, t.status, t.body);
    }
    if (ex === "arcus" && p === "/v1/markets") return send(res, fx.arcus.status, fx.arcus.body);
    send(res, 404, { error: "not mocked" });
  })
  .listen(PORT, () => console.log(`mock upstream on :${PORT}`));
