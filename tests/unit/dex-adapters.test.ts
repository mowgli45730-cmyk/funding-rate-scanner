import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/**
 * DEX adapters tested against REAL API responses recorded on 2026-09-27
 * (tests/fixtures/dex, captured from the official endpoints).
 * Expected values are recomputed here independently from the raw payloads.
 */
const fx = (f: string) => JSON.parse(readFileSync(`tests/fixtures/dex/${f}`, "utf8"));
const ASSETS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ADA", "AVAX", "LINK", "SUI"].map((asset) => ({ asset }));

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let handler: Handler;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(String(url), init))));
});
afterEach(() => vi.unstubAllGlobals());

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe("lighter (real payload)", () => {
  it("keeps Lighter's own rates only; 8h-basis decimal; settles hourly", async () => {
    const raw = fx("lighter-funding-rates.json");
    handler = () => json(raw);
    const { lighter } = await import("@/lib/adapters/lighter");
    const { rates } = await lighter.fetchFunding(ASSETS);
    expect(rates).toHaveLength(10);
    for (const r of rates) {
      const src = raw.funding_rates.find((x: any) => x.exchange === "lighter" && x.symbol === r.asset);
      close(r.fundingRate8hPercent, Number(src.rate) * 100); // already 8h basis
      expect(r).toMatchObject({ rateBasisHours: 8, fundingIntervalHours: 1 });
    }
    // Sanity check of the unit: Lighter's copy of Hyperliquid BTC equals HL's hourly rate × 8.
    const hlCopy = raw.funding_rates.find((x: any) => x.exchange === "hyperliquid" && x.symbol === "BTC").rate;
    const [meta, ctxs] = fx("hyperliquid-metaAndAssetCtxs.json");
    const hlHourly = Number(ctxs[meta.universe.findIndex((u: any) => u.name === "BTC")].funding);
    close(Number(hlCopy), hlHourly * 8);
  });
});

describe("variational (real payload)", () => {
  it("annualized decimal → 8h: rate × 100 × 8 / 8760", async () => {
    const raw = fx("variational-stats.json");
    handler = () => json(raw);
    const { variational } = await import("@/lib/adapters/variational");
    const { rates } = await variational.fetchFunding(ASSETS);
    expect(rates).toHaveLength(10);
    for (const r of rates) {
      const l = raw.listings.find((x: any) => x.ticker === r.asset);
      close(r.fundingRate8hPercent, (Number(l.funding_rate) * 100 * 8) / 8760);
      expect(r.fundingIntervalHours).toBe(l.funding_interval_s / 3600);
      expect(r.nextFundingTime).toBeNull();
      expect(r.timestamp).toBe(Date.parse(l.quotes.updated_at));
    }
    // The baseline 0.1095 annualized must equal the 0.0100 % / 8h baseline of other venues.
    const eth = rates.find((r) => r.asset === "ETH")!;
    if (raw.listings.find((x: any) => x.ticker === "ETH").funding_rate === "0.1095") close(eth.fundingRate8hPercent, 0.01);
  });
});

describe("edgex (real payload)", () => {
  it("maps contracts by name, per-4h decimal, next = fundingTime + interval; AVAX not listed", async () => {
    const meta = fx("edgex-meta.json");
    const fund = fx("edgex-funding.json");
    let fundingUrl = "";
    handler = (url) => {
      if (url.includes("getMetaData")) return json(meta);
      fundingUrl = url;
      return json(fund);
    };
    const { edgex } = await import("@/lib/adapters/edgex");
    const { rates } = await edgex.fetchFunding(ASSETS);
    expect(fundingUrl.match(/contractId=/g)?.length).toBe(9); // one call for all contracts
    expect(rates.map((r) => r.asset).sort()).toEqual(["ADA", "BNB", "BTC", "DOGE", "ETH", "LINK", "SOL", "SUI", "XRP"]);
    for (const r of rates) {
      const c = meta.data.contractList.find((x: any) => x.contractName === `${r.asset}USDC`);
      const f = fund.data.find((x: any) => x.contractId === c.contractId);
      const h = Number(f.fundingRateIntervalMin) / 60;
      expect(r.fundingIntervalHours).toBe(h);
      close(r.fundingRate8hPercent, (Number(f.fundingRate) * 100 * 8) / h);
      expect(r.nextFundingTime).toBe(Number(f.fundingTime) + Number(f.fundingRateIntervalMin) * 60_000);
    }
  });
  it("non-SUCCESS code → error", async () => {
    handler = () => json({ code: "FAILED", data: null, msg: "boom" });
    const { edgex } = await import("@/lib/adapters/edgex");
    await expect(edgex.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "http_error" });
  });
});

describe("grvt (real payload)", () => {
  it("percent unit → decimal; ns timestamps → ms; unknown instrument (400) = not listed", async () => {
    const ins = fx("grvt-instruments.json").body;
    const tickers = fx("grvt-tickers.json");
    handler = (url, init) => {
      if (url.endsWith("/full/v1/instruments")) return json(ins);
      const inst = JSON.parse(String(init?.body)).instrument;
      const t = tickers[inst] ?? tickers.__unknown__;
      return json(t.body, t.status);
    };
    const { grvt } = await import("@/lib/adapters/grvt");
    const { rates, unavailable } = await grvt.fetchFunding([...ASSETS, { asset: "NOTAREALCOIN" }]);
    expect(unavailable).toEqual([]);
    expect(rates).toHaveLength(10);
    for (const r of rates) {
      const t = tickers[`${r.asset}_USDT_Perp`].body.result;
      close(r.fundingRatePercent, Number(t.funding_rate)); // API already in %
      close(r.fundingRate8hPercent, (Number(t.funding_rate) * 8) / r.fundingIntervalHours);
      expect(r.nextFundingTime).toBe(Math.round(Number(t.next_funding_time) / 1e6));
      expect(String(r.nextFundingTime)).toHaveLength(13);
    }
  });
});

describe("aster (Binance-compatible, doc-shaped payload)", () => {
  // Aster's API refused requests from our test location (CloudFront 403), so this uses the documented shape.
  it("per-symbol interval from fundingInfo (BTC at 2h)", async () => {
    handler = (url) =>
      url.endsWith("/fundingInfo")
        ? json([{ symbol: "BTCUSDT", fundingIntervalHours: 2 }, { symbol: "ETHUSDT", fundingIntervalHours: 8 }])
        : json([
            { symbol: "BTCUSDT", lastFundingRate: "-0.00014609", nextFundingTime: 1790510400000, time: 1790508000000 },
            { symbol: "ETHUSDT", lastFundingRate: "0.00010000", nextFundingTime: 1790524800000, time: 1790508000000 },
          ]);
    const { aster } = await import("@/lib/adapters/aster");
    const { rates } = await aster.fetchFunding(ASSETS);
    expect(rates.find((r) => r.asset === "BTC")).toMatchObject({ exchange: "aster", symbol: "BTCUSDT", fundingIntervalHours: 2 });
    close(rates.find((r) => r.asset === "BTC")!.fundingRate8hPercent, -0.014609 * 4);
    close(rates.find((r) => r.asset === "ETH")!.fundingRate8hPercent, 0.01);
  });
});

describe("hyperliquid (real payload)", () => {
  it("hourly decimal × 8", async () => {
    const raw = fx("hyperliquid-metaAndAssetCtxs.json");
    handler = () => json(raw);
    const { hyperliquid } = await import("@/lib/adapters/hyperliquid");
    const { rates } = await hyperliquid.fetchFunding(ASSETS);
    expect(rates).toHaveLength(10);
    const [meta, ctxs] = raw;
    for (const r of rates) close(r.fundingRate8hPercent, Number(ctxs[meta.universe.findIndex((u: any) => u.name === r.asset)].funding) * 800);
  });
});

describe("affiliate config", () => {
  it("every enabled venue has a valid link on its own domain", async () => {
    const { EXCHANGES, affiliateFor, missingAffiliateLinks } = await import("@/config/exchanges");
    expect(EXCHANGES.map((e) => e.id)).toEqual(["hyperliquid", "aster", "lighter", "variational", "edgex", "grvt", "arcus"]);
    for (const e of EXCHANGES) expect(affiliateFor(e), e.id).toMatch(/^https:\/\//);
    expect(missingAffiliateLinks()).toEqual(["TradeXYZ"]); // link not provided yet (official site used)
  });
  it("every enabled venue carries its selection metrics (volume 24h / 7d, open interest)", async () => {
    const { EXCHANGES, publicExchanges } = await import("@/config/exchanges");
    for (const e of EXCHANGES) {
      expect(e.selection, e.id).toBeDefined();
      for (const k of ["volume24h", "volume7d", "volume30d", "openInterest"] as const) expect(e.selection![k], `${e.id}.${k}`).toBeGreaterThan(0);
    }
    const hl = publicExchanges().find((p) => p.id === "hyperliquid")!;
    expect(hl.volume24h).toBe(2951e6);
    expect(hl.selectionNote).toContain("Open interest $8.46B");
  });
  it("env var overrides the config; empty env disables the link", async () => {
    const { EXCHANGES, affiliateFor } = await import("@/config/exchanges");
    const hl = EXCHANGES[0];
    process.env.HYPERLIQUID_AFFILIATE_URL = "https://app.hyperliquid.xyz/join/OTHER";
    expect(affiliateFor(hl)).toBe("https://app.hyperliquid.xyz/join/OTHER");
    process.env.HYPERLIQUID_AFFILIATE_URL = "";
    expect(affiliateFor(hl)).toBeNull();
    process.env.HYPERLIQUID_AFFILIATE_URL = "https://evil.example.com/x";
    expect(affiliateFor(hl)).toBeNull();
    delete process.env.HYPERLIQUID_AFFILIATE_URL;
  });
});

describe("arcus", () => {
  it("hourly decimal → ×8; predicted rate; 8 of 10 majors listed (real payload)", async () => {
    const raw = fx("arcus-markets.json").body;
    handler = (url) => {
      expect(url).toContain("/v1/markets");
      return json(raw);
    };
    const { arcus } = await import("@/lib/adapters/arcus");
    const { rates } = await arcus.fetchFunding(ASSETS);
    expect(rates.map((r) => r.asset).sort()).toEqual(["BNB", "BTC", "DOGE", "ETH", "LINK", "SOL", "SUI", "XRP"]);
    const btc = rates.find((r) => r.asset === "BTC")!;
    expect(btc).toMatchObject({ symbol: "BTC-USD", rateBasisHours: 1, fundingIntervalHours: 1, apiValue: "0.0000125" });
    close(btc.fundingRate8hPercent, 0.01); // base rate 0.01 % per 8h (docs)
    for (const r of rates) {
      const src = raw.markets.find((m: any) => m.marketDisplayName === r.symbol);
      expect(r.apiValue).toBe(src.nextFundingRate); // predicted rate, verbatim
      close(r.fundingRate8hPercent, Number(src.nextFundingRate) * 100 * 8);
    }
    expect(btc.nextFundingTime! % 3_600_000).toBe(0); // recorded nextFundingAt is in the past now → next full hour
  });

  it("skips offline markets and uses nextFundingAt when present", async () => {
    const future = Date.now() + 20 * 60_000;
    handler = () =>
      json({ markets: [
        { marketDisplayName: "BTC-USD", status: "ONLINE", fundingRate: "-0.00002", nextFundingAt: future * 1000 },
        { marketDisplayName: "ETH-USD", status: "OFFLINE", fundingRate: "0.0000125" },
      ] });
    const { arcus } = await import("@/lib/adapters/arcus");
    const { rates } = await arcus.fetchFunding([{ asset: "BTC" }, { asset: "ETH" }]);
    expect(rates).toHaveLength(1);
    close(rates[0].fundingRate8hPercent, -0.016);
    expect(rates[0].nextFundingTime).toBe(future);
  });

  it("toMs accepts ISO, s, ms, µs", async () => {
    const { toMs } = await import("@/lib/adapters/arcus");
    const t = Date.UTC(2026, 9, 1, 12);
    expect(toMs(new Date(t).toISOString())).toBe(t);
    expect(toMs(t / 1000)).toBe(t);
    expect(toMs(t)).toBe(t);
    expect(toMs(t * 1000)).toBe(t);
    expect(toMs(null)).toBeNull();
  });

  it("bad payload → error", async () => {
    handler = () => json({ nope: 1 });
    const { arcus } = await import("@/lib/adapters/arcus");
    await expect(arcus.fetchFunding(ASSETS)).rejects.toThrow();
  });
});

describe("arcus tradfi (real payload)", () => {
  it("GLD/SLV/USO/SPY/QQQ map to the 5 TradFi assets", async () => {
    const raw = fx("arcus-markets.json").body;
    handler = () => json(raw);
    const { arcus } = await import("@/lib/adapters/arcus");
    const { TRADFI_ASSETS } = await import("@/config/assets");
    const { rates } = await arcus.fetchFunding(TRADFI_ASSETS);
    expect(Object.fromEntries(rates.map((r) => [r.asset, r.symbol]))).toEqual({ GOLD: "GLD-USD", SILVER: "SLV-USD", WTI: "USO-USD", US100: "QQQ-USD", US500: "SPY-USD" });
    close(rates.find((r) => r.asset === "WTI")!.fundingRate8hPercent, -0.00016478626677937471 * 800);
  });
});
