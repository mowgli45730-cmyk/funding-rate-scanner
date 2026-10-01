import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { TRADFI_ASSETS } from "@/config/assets";

/** TradFi page: adapters tested on REAL responses recorded 2026-09-27 (tests/fixtures/tradfi). */
const fx = (f: string) => JSON.parse(readFileSync(`tests/fixtures/tradfi/${f}`, "utf8"));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let handler: (url: string, init?: RequestInit) => Response;
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(String(url), init))));
});
afterEach(() => vi.unstubAllGlobals());
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe("tradexyz (HIP-3 dex 'xyz' on Hyperliquid)", () => {
  it("queries dex xyz and maps GOLD/SILVER/WTI/US100/US500, hourly × 8", async () => {
    const raw = fx("tradexyz-metaAndAssetCtxs.json");
    let body: any;
    handler = (_u, init) => { body = JSON.parse(String(init?.body)); return json(raw); };
    const { tradexyz } = await import("@/lib/adapters/hyperliquid");
    const { rates } = await tradexyz.fetchFunding(TRADFI_ASSETS);
    expect(body).toEqual({ type: "metaAndAssetCtxs", dex: "xyz" });
    expect(rates.map((r) => r.symbol).sort()).toEqual(["xyz:CL", "xyz:GOLD", "xyz:SILVER", "xyz:SP500", "xyz:XYZ100"]);
    const [meta, ctxs] = raw;
    for (const r of rates) close(r.fundingRate8hPercent, Number(ctxs[meta.universe.findIndex((u: any) => u.name === r.symbol)].funding) * 800);
    // Cross-check: Lighter's /funding-rates carries Hyperliquid(xyz) XAU on an 8h basis = TradeXYZ GOLD hourly × 8
    const lighterCopy = fx("lighter-funding-rates.json").funding_rates.find((x: any) => x.exchange === "hyperliquid" && x.symbol === "XAU").rate;
    close(Number(lighterCopy), Number(ctxs[meta.universe.findIndex((u: any) => u.name === "xyz:GOLD")].funding) * 8);
  });
});

describe("TradFi symbols on the other venues (real payloads)", () => {
  it("lighter: XAU/XAG/WTI/US100/US500", async () => {
    handler = () => json(fx("lighter-funding-rates.json"));
    const { lighter } = await import("@/lib/adapters/lighter");
    const { rates } = await lighter.fetchFunding(TRADFI_ASSETS);
    expect(rates.map((r) => r.asset).sort()).toEqual(["GOLD", "SILVER", "US100", "US500", "WTI"]);
  });
  it("variational: XAU/XAG/CL + QQQ/US500 ETFs", async () => {
    handler = () => json(fx("variational-stats.json"));
    const { variational } = await import("@/lib/adapters/variational");
    const { rates } = await variational.fetchFunding(TRADFI_ASSETS);
    expect(rates.map((r) => r.symbol).sort()).toEqual(["CL", "QQQ", "US500", "XAG", "XAU"]);
  });
  it("edgex: XAU/XAG/CL/QQQ/SPY (USDC contracts, 4h)", async () => {
    const meta = fx("edgex-meta.json");
    const fund = fx("edgex-funding.json");
    handler = (url) => (url.includes("getMetaData") ? json(meta) : json(fund));
    const { edgex } = await import("@/lib/adapters/edgex");
    const { rates } = await edgex.fetchFunding(TRADFI_ASSETS);
    expect(rates.map((r) => r.symbol).sort()).toEqual(["CLUSDC", "QQQUSDC", "SPYUSDC", "XAGUSDC", "XAUUSDC"]);
    for (const r of rates) expect(r.fundingIntervalHours).toBe(4);
  });
  it("grvt: 4h metals & oil, 8h ETFs", async () => {
    const ins = fx("grvt-instruments.json").body;
    const t = fx("grvt-tickers.json");
    handler = (url, init) => (url.endsWith("/instruments") ? json(ins) : json(t[JSON.parse(String(init?.body)).instrument].body));
    const { grvt } = await import("@/lib/adapters/grvt");
    const { rates } = await grvt.fetchFunding(TRADFI_ASSETS);
    expect(Object.fromEntries(rates.map((r) => [r.asset, r.fundingIntervalHours]))).toEqual({ GOLD: 4, SILVER: 4, WTI: 4, US100: 8, US500: 8 });
  });
});

describe("tradfi aggregation", () => {
  it("tags ETF / index proxies, keeps labels, market = tradfi", async () => {
    const { collect } = await import("@/lib/aggregator");
    const { makeFundingRate } = await import("@/lib/normalize");
    const mk = (exchange: any, asset: string) => makeFundingRate({ exchange, asset, symbol: "x", rawRate: 0.0001, intervalHours: 8, nextFundingTime: null, timestamp: 1 });
    const snap = await collect(
      [
        { id: "grvt", fetchFunding: async () => ({ rates: [mk("grvt", "US500"), mk("grvt", "GOLD")], unavailable: [] }) },
        { id: "lighter", fetchFunding: async () => ({ rates: [mk("lighter", "US500")], unavailable: [] }) },
      ],
      TRADFI_ASSETS,
      1000,
      "tradfi",
    );
    expect(snap.market).toBe("tradfi");
    const us500 = snap.rows.find((r) => r.asset === "US500")!;
    expect(us500.label).toBe("US 500");
    expect(us500.rates.grvt!.proxy).toBe("ETF · SPY");
    expect(us500.rates.lighter!.proxy).toBeUndefined();
    expect(snap.rows.find((r) => r.asset === "GOLD")!.rates.grvt!.proxy).toBeUndefined();
  });
  it("venues per page: TradeXYZ only on TradFi, Hyperliquid & Aster only on Crypto", async () => {
    const { venuesFor, publicExchanges } = await import("@/config/exchanges");
    expect(venuesFor("tradfi").map((v) => v.id)).toEqual(["tradexyz", "lighter", "variational", "edgex", "grvt", "arcus"]);
    expect(venuesFor("crypto").map((v) => v.id)).toEqual(["hyperliquid", "aster", "lighter", "variational", "edgex", "grvt", "arcus"]);
    const xyz = publicExchanges("tradfi").find((p) => p.id === "tradexyz")!;
    expect(xyz).toMatchObject({ tradeUrl: "https://trade.xyz", isAffiliate: false });
    expect(xyz.selectionNote).toContain("7d n/a");
  });
});
