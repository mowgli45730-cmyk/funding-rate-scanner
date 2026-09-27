import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Adapter tests with a stubbed fetch. Payload SHAPES follow each exchange's official docs;
 * values are arbitrary test inputs (never shown on the site).
 * Real-response checks are done by `npm run verify:live` and the e2e suite (recorded real responses).
 */
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let handler: Handler;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(String(url), init))));
});
afterEach(() => vi.unstubAllGlobals());

const ASSETS = [{ asset: "BTC" }, { asset: "SUI" }, { asset: "NOPE" }];

describe("binance", () => {
  it("parses premiumIndex + fundingInfo, default 8h, skips unknown symbols", async () => {
    handler = (url) => {
      if (url.endsWith("/fapi/v1/fundingInfo")) return json([{ symbol: "SUIUSDT", fundingIntervalHours: 4 }]);
      return json([
        { symbol: "BTCUSDT", lastFundingRate: "0.00010000", nextFundingTime: 1700000000000, time: 1699999999000 },
        { symbol: "SUIUSDT", lastFundingRate: "-0.00005000", nextFundingTime: 1700000000000, time: 1699999999000 },
      ]);
    };
    const { binance } = await import("@/lib/adapters/binance");
    const { rates: out, unavailable } = await binance.fetchFunding(ASSETS);
    expect(out).toHaveLength(2);
    const btc = out.find((r) => r.asset === "BTC")!;
    expect(btc).toMatchObject({ symbol: "BTCUSDT", fundingRate: 0.0001, fundingRatePercent: 0.01, fundingIntervalHours: 8, fundingRate8hPercent: 0.01, intervalAssumed: false, nextFundingTime: 1700000000000, timestamp: 1699999999000 });
    const sui = out.find((r) => r.asset === "SUI")!;
    expect(sui).toMatchObject({ fundingIntervalHours: 4, fundingRatePercent: -0.005, fundingRate8hPercent: -0.01 });
  });
  it("maps HTTP 429 to rate_limited and 5xx to http_error", async () => {
    handler = () => new Response("", { status: 429 });
    let { binance } = await import("@/lib/adapters/binance");
    await expect(binance.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "rate_limited" });
    vi.resetModules();
    handler = () => new Response("", { status: 503 });
    ({ binance } = await import("@/lib/adapters/binance"));
    await expect(binance.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "http_error" });
  });
  it("marks interval as assumed if fundingInfo is unreachable", async () => {
    handler = (url) =>
      url.endsWith("/fundingInfo") ? new Response("", { status: 500 }) : json([{ symbol: "BTCUSDT", lastFundingRate: "0.0001", nextFundingTime: 0, time: 1 }]);
    const { binance } = await import("@/lib/adapters/binance");
    const { rates: [btc] } = await binance.fetchFunding(ASSETS);
    expect(btc.intervalAssumed).toBe(true);
    expect(btc.nextFundingTime).toBeNull(); // 0 → not available
  });
});

describe("bybit", () => {
  it("parses tickers, interval in minutes, skips empty rates", async () => {
    handler = (url) => {
      if (url.includes("instruments-info"))
        return json({ retCode: 0, retMsg: "OK", result: { list: [{ symbol: "BTCUSDT", fundingInterval: 480 }, { symbol: "SUIUSDT", fundingInterval: 240 }], nextPageCursor: "" } });
      return json({ retCode: 0, retMsg: "OK", time: 1699999999123, result: { list: [
        { symbol: "BTCUSDT", fundingRate: "0.00007", nextFundingTime: "1700000000000" },
        { symbol: "SUIUSDT", fundingRate: "", nextFundingTime: "1700000000000" },
      ] } });
    };
    const { bybit } = await import("@/lib/adapters/bybit");
    const { rates: out, unavailable } = await bybit.fetchFunding(ASSETS);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ asset: "BTC", fundingRatePercent: 0.007, fundingIntervalHours: 8, fundingRate8hPercent: 0.007, timestamp: 1699999999123 });
  });
  it("retCode 10006 → rate_limited", async () => {
    handler = () => json({ retCode: 10006, retMsg: "Too many visits!", result: {} });
    const { bybit } = await import("@/lib/adapters/bybit");
    await expect(bybit.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "rate_limited" });
  });
});

describe("okx", () => {
  it("parses per-instrument calls, derives interval, handles 51001 (unknown instrument)", async () => {
    handler = (url) => {
      const inst = new URL(url).searchParams.get("instId");
      if (inst === "NOPE-USDT-SWAP") return json({ code: "51001", msg: "Instrument ID does not exist", data: [] }, 400);
      return json({ code: "0", msg: "", data: [{ instId: inst, fundingRate: inst === "BTC-USDT-SWAP" ? "-0.00002" : "0.0001", fundingTime: "1700000000000", nextFundingTime: inst === "SUI-USDT-SWAP" ? "1700014400000" : "1700028800000", ts: "1699999999500" }] });
    };
    const { okx } = await import("@/lib/adapters/okx");
    const { rates: out, unavailable } = await okx.fetchFunding(ASSETS);
    expect(out.map((r) => r.asset).sort()).toEqual(["BTC", "SUI"]);
    expect(out.find((r) => r.asset === "BTC")).toMatchObject({ fundingRatePercent: -0.002, fundingIntervalHours: 8, nextFundingTime: 1700000000000, timestamp: 1699999999500 });
    expect(out.find((r) => r.asset === "SUI")).toMatchObject({ fundingIntervalHours: 4, fundingRate8hPercent: 0.02 });
  });
  it("partial failure (429 on some instruments) → those assets are 'unavailable'", async () => {
    handler = (url) => {
      const inst = new URL(url).searchParams.get("instId");
      if (inst === "SUI-USDT-SWAP") return new Response("", { status: 429 });
      if (inst === "NOPE-USDT-SWAP") return json({ code: "51001", msg: "Instrument ID does not exist", data: [] }, 400);
      return json({ code: "0", msg: "", data: [{ instId: inst, fundingRate: "0.0001", fundingTime: "1700000000000", nextFundingTime: "1700028800000", ts: "1" }] });
    };
    const { okx } = await import("@/lib/adapters/okx");
    const { rates, unavailable } = await okx.fetchFunding(ASSETS);
    expect(rates.map((r) => r.asset)).toEqual(["BTC"]);
    expect(unavailable).toEqual(["SUI"]);
  });
  it("throws when every instrument call fails (exchange down)", async () => {
    handler = () => new Response("", { status: 502 });
    const { okx } = await import("@/lib/adapters/okx");
    await expect(okx.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "http_error" });
  });
});

describe("hyperliquid", () => {
  it("parses metaAndAssetCtxs (hourly), scales ×8, skips delisted/unknown", async () => {
    handler = (_url, init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ type: "metaAndAssetCtxs" });
      return json([{ universe: [{ name: "BTC" }, { name: "SUI", isDelisted: true }] }, [{ funding: "0.0000125" }, { funding: "0.0001" }]]);
    };
    const { hyperliquid, nextHour } = await import("@/lib/adapters/hyperliquid");
    const { rates: out, unavailable } = await hyperliquid.fetchFunding(ASSETS);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ asset: "BTC", symbol: "BTC", fundingRatePercent: 0.00125, fundingIntervalHours: 1, fundingRate8hPercent: 0.01 });
    expect(nextHour(Date.UTC(2026, 0, 1, 10, 42))).toBe(Date.UTC(2026, 0, 1, 11, 0));
  });
  it("bad payload → bad_response", async () => {
    handler = () => json({ oops: true });
    const { hyperliquid } = await import("@/lib/adapters/hyperliquid");
    await expect(hyperliquid.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "bad_response" });
  });
});

describe("bybit intervals", () => {
  it("ticker fundingIntervalHour wins over instruments-info; follows pagination cursor", async () => {
    let pages = 0;
    handler = (url) => {
      if (url.includes("instruments-info")) {
        pages++;
        return url.includes("cursor=")
          ? json({ retCode: 0, retMsg: "OK", result: { list: [{ symbol: "SUIUSDT", fundingInterval: 240 }], nextPageCursor: "" } })
          : json({ retCode: 0, retMsg: "OK", result: { list: [{ symbol: "BTCUSDT", fundingInterval: 480 }], nextPageCursor: "abc" } });
      }
      return json({ retCode: 0, retMsg: "OK", time: 1, result: { list: [
        { symbol: "BTCUSDT", fundingRate: "0.0001", nextFundingTime: "1", fundingIntervalHour: "1" },
        { symbol: "SUIUSDT", fundingRate: "0.0001", nextFundingTime: "1" },
      ] } });
    };
    const { bybit } = await import("@/lib/adapters/bybit");
    const { rates } = await bybit.fetchFunding(ASSETS);
    expect(pages).toBe(2);
    expect(rates.find((r) => r.asset === "BTC")).toMatchObject({ fundingIntervalHours: 1, fundingRate8hPercent: 0.08 });
    expect(rates.find((r) => r.asset === "SUI")).toMatchObject({ fundingIntervalHours: 4, fundingRate8hPercent: 0.02 });
  });
});

describe("affiliate URL validation", () => {
  it("accepts https on the exchange domain only", async () => {
    const { safeAffiliateUrl } = await import("@/config/exchanges");
    const d = ["binance.com"];
    expect(safeAffiliateUrl("https://accounts.binance.com/register?ref=ABC", d)).toBe("https://accounts.binance.com/register?ref=ABC");
    expect(safeAffiliateUrl("https://binance.com/x", d)).toBe("https://binance.com/x");
    for (const bad of ["", "  ", "javascript:alert(1)", "http://binance.com/x", "https://binance.com.evil.io/x", "https://evilbinance.com/x", "not a url"])
      expect(safeAffiliateUrl(bad, d)).toBeNull();
  });
});

describe("timeouts", () => {
  it("a hanging exchange becomes a timeout error", async () => {
    process.env.EXCHANGE_TIMEOUT_MS = "50";
    handler = (_u, init) => new Promise((_, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))) as never;
    const { hyperliquid } = await import("@/lib/adapters/hyperliquid");
    await expect(hyperliquid.fetchFunding(ASSETS)).rejects.toMatchObject({ kind: "timeout" });
    delete process.env.EXCHANGE_TIMEOUT_MS;
  });
});
